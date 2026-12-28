import { afterEach, describe, expect, it, vi } from "vitest";

import { FakeAds } from "../ads/fake-ads.ts";
import { AllowAllPolicy } from "../policy/access-policy.ts";
import { SubscriptionRegistry } from "../subscriptions/subscription-registry.ts";
import { ClientSession } from "./client-session.ts";
import { GatewayServer, type ListenOptions } from "./gateway-server.ts";
import { TestClient } from "./test-client.ts";

const speed = "MAIN.fSpeed";
const cycleTimeMs = 10;
const goingAway = 1001;

const running: GatewayServer[] = [];
const clients: TestClient[] = [];

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  await Promise.all(running.splice(0).map((server) => server.stop()));
});

/** A server on a free loopback port whose sessions read from a connected fake holding `speed` at 2. */
async function serverOver(listen: ListenOptions = {}) {
  const fake = new FakeAds();
  fake.define(speed, { typeName: "LREAL", byteSize: 8, value: 2 });
  await fake.connect();
  const registry = new SubscriptionRegistry(fake, cycleTimeMs);
  const errors: unknown[] = [];
  const refused: string[] = [];
  const onError = (error: unknown) => errors.push(error);
  const server = new GatewayServer({
    listen: { host: "127.0.0.1", port: 0, ...listen },
    onError,
    onPageRefused: (origin) => refused.push(origin),
    openSession: (send) => {
      send({ op: "status", plc: "run", mismatched: [] });
      return new ClientSession({ send, ads: fake, subscriptions: registry, policy: new AllowAllPolicy(), cycleTimeMs, onError });
    },
  });
  running.push(server);
  return { fake, registry, server, errors, refused };
}

async function connect(server: GatewayServer, origin?: string): Promise<TestClient> {
  const client = await TestClient.connect(server.port, origin);
  clients.push(client);
  return client;
}

describe("GatewayServer listening", () => {
  it("listens on a free port when asked for port 0", async () => {
    const { server } = await serverOver();

    await server.start();

    expect(server.port).toBeGreaterThan(0);
  });

  it("has no port while stopped", async () => {
    const { server } = await serverOver();

    expect(() => server.port).toThrow("not listening");
  });

  it("rejects start when the port is taken", async () => {
    const { server: first } = await serverOver();
    await first.start();
    const second = new GatewayServer({
      listen: { host: "127.0.0.1", port: first.port },
      onError: () => undefined,
      openSession: () => {
        throw new Error("No client can reach this server.");
      },
    });

    await expect(second.start()).rejects.toThrow("EADDRINUSE");
  });
});

describe("GatewayServer sessions", () => {
  it("opens a session per client and routes its frames to it", async () => {
    const { server } = await serverOver();
    await server.start();
    const client = await connect(server);

    client.send({ op: "read", id: 3, path: speed });

    expect(await client.next("status")).toEqual({ op: "status", plc: "run", mismatched: [] });
    expect(await client.next("result")).toEqual({ op: "result", id: 3, value: 2 });
    expect(server.clientCount).toBe(1);
  });

  it("answers the heartbeat", async () => {
    const { server } = await serverOver();
    await server.start();
    const client = await connect(server);

    client.send({ op: "ping", t: 12.5 });

    expect(await client.next("pong")).toEqual({ op: "pong", t: 12.5 });
  });

  it("broadcasts to every connected client", async () => {
    const { server } = await serverOver();
    await server.start();
    const first = await connect(server);
    const second = await connect(server);
    await Promise.all([first.next("status"), second.next("status")]);

    server.broadcast({ op: "status", plc: "stop", mismatched: [] });

    const stopped = { op: "status", plc: "stop", mismatched: [] };
    expect(await first.next("status")).toEqual(stopped);
    expect(await second.next("status")).toEqual(stopped);
  });

  it("releases a client's subscriptions when it disconnects", async () => {
    const { fake, registry, server } = await serverOver();
    await server.start();
    const client = await connect(server);
    client.send({ op: "subscribe", paths: [speed] });
    await client.next("values");

    await client.close();

    await vi.waitFor(() => {
      expect(fake.activeSubscriptions(speed)).toEqual([]);
    });
    expect(registry.subscribedPaths()).toEqual([]);
    expect(server.clientCount).toBe(0);
  });
});

describe("GatewayServer and web pages", () => {
  it("refuses a page from another site before it opens a session", async () => {
    const { server, refused } = await serverOver();
    await server.start();

    await expect(connect(server, "https://evil.example")).rejects.toThrow("403");

    expect(refused).toEqual(["https://evil.example"]);
    expect(server.clientCount).toBe(0);
  });

  it.each(["http://localhost:5173", "http://192.168.1.50:8080"])("serves a page from %s", async (origin) => {
    const { server, refused } = await serverOver({ allowedOrigins: ["http://192.168.1.50:8080"] });
    await server.start();

    const client = await connect(server, origin);

    expect((await client.next("status")).plc).toBe("run");
    expect(refused).toEqual([]);
  });
});

describe("GatewayServer stopping", () => {
  it("closes every client as going away and releases their subscriptions", async () => {
    const { fake, server } = await serverOver();
    await server.start();
    const client = await connect(server);
    client.send({ op: "subscribe", paths: [speed] });
    await client.next("values");

    await server.stop();
    await client.closedByGateway();

    expect(client.closeCode).toBe(goingAway);
    expect(fake.activeSubscriptions()).toEqual([]);
    expect(() => server.port).toThrow("not listening");
  });
});
