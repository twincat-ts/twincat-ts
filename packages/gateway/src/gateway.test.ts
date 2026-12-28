import { afterEach, describe, expect, it, vi } from "vitest";

import { FakeAds } from "./ads/fake-ads.ts";
import { PlcState } from "./ads/plc-state.ts";
import type { GatewayConfig } from "./config.ts";
import { Gateway } from "./gateway.ts";
import type { AccessPolicy } from "./policy/access-policy.ts";
import { AccessDeniedError } from "./server/client-session.ts";
import { TestClient } from "./server/test-client.ts";
import { subscribeFailedReason } from "./subscriptions/path-subscription.ts";

const speed = "MAIN.fSpeed";
const counter = "GVL.nCounter";
const config: GatewayConfig = {
  target: { name: "PLC", amsNetId: "localhost", adsPort: 851 },
  cycleTimeMs: 10,
};
const goingAway = 1001;

const running: Gateway[] = [];
const clients: TestClient[] = [];

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  await Promise.all(running.splice(0).map((gateway) => gateway.stop()));
});

/** Denies reading and writing `counter`. */
class CounterLockedPolicy implements AccessPolicy {
  allowRead(path: string): boolean {
    return path !== counter;
  }

  allowWrite(path: string): Promise<boolean> {
    return Promise.resolve(path !== counter);
  }
}

/** A started gateway on a free port over a fake at symbol version 7 holding `speed` at 1.5 and `counter` at 0. */
async function startedGateway(
  fake = new FakeAds({ symbolVersion: 7 }),
  policy?: AccessPolicy,
  reopenIntervalMs?: number,
) {
  fake.define(speed, { typeName: "LREAL", byteSize: 8, value: 1.5 });
  fake.define(counter, { typeName: "DINT", byteSize: 4, value: 0 });
  const errors: unknown[] = [];
  const gateway = new Gateway({
    ads: fake,
    config,
    policy,
    listen: { host: "127.0.0.1", port: 0 },
    retryDelayMs: 20,
    reopenIntervalMs,
    onError: (error) => errors.push(error),
  });
  running.push(gateway);
  await gateway.start();
  await gateway.settled();
  return { fake, gateway, errors };
}

/** A client of `gateway` that has already taken its `hello` and first `status`. */
async function greetedClient(gateway: Gateway): Promise<TestClient> {
  const client = await TestClient.connect(gateway.port);
  clients.push(client);
  await client.next("hello");
  await client.next("status");
  return client;
}

describe("Gateway greeting", () => {
  it("sends hello and then the current status to each client", async () => {
    const { gateway } = await startedGateway();
    const client = await TestClient.connect(gateway.port);
    clients.push(client);

    expect(await client.take()).toEqual({ op: "hello", target: "PLC", symbolVersion: 7, typesHash: "" });
    expect(await client.take()).toEqual({ op: "status", plc: "run", mismatched: [] });
  });

  it("reports the symbol version of the latest connection in hello", async () => {
    const { fake, gateway } = await startedGateway();

    fake.setSymbolVersion(9);
    fake.setPlcState(PlcState.offline);
    fake.setPlcState(PlcState.run);
    await vi.waitFor(() => {
      expect(fake.connected).toBe(true);
    });
    await gateway.settled();
    const client = await TestClient.connect(gateway.port);
    clients.push(client);

    expect(await client.next("hello")).toEqual(expect.objectContaining({ symbolVersion: 9 }));
  });

  it("reports offline while the PLC cannot be reached", async () => {
    const { gateway } = await startedGateway(new FakeAds({ plcState: PlcState.offline }));
    const client = await TestClient.connect(gateway.port);
    clients.push(client);

    expect(await client.next("hello")).toEqual(expect.objectContaining({ symbolVersion: 0 }));
    expect(await client.next("status")).toEqual({ op: "status", plc: "offline", mismatched: [] });
  });
});

describe("Gateway operations", () => {
  it("sends values of a subscribed path with increasing seq", async () => {
    const { fake, gateway } = await startedGateway();
    const client = await greetedClient(gateway);

    client.send({ op: "subscribe", paths: [speed] });
    const first = await client.next("values");
    fake.setValue(speed, 2.5);
    const second = await client.next("values");

    expect(first.updates).toEqual([{ path: speed, seq: 1, value: 1.5 }]);
    expect(second.updates).toEqual([{ path: speed, seq: 2, value: 2.5 }]);
  });

  it("shares one notification between clients and closes it after the last leaves", async () => {
    const { fake, gateway } = await startedGateway();
    const first = await greetedClient(gateway);
    const second = await greetedClient(gateway);
    first.send({ op: "subscribe", paths: [speed] });
    second.send({ op: "subscribe", paths: [speed] });
    await Promise.all([first.next("values"), second.next("values")]);

    await first.close();
    await vi.waitFor(() => {
      expect(gateway.clientCount).toBe(1);
    });

    expect(fake.activeSubscriptions(speed)).toHaveLength(1);

    await second.close();

    await vi.waitFor(() => {
      expect(fake.activeSubscriptions(speed)).toEqual([]);
    });
  });

  it("answers reads and writes by id", async () => {
    const { fake, gateway } = await startedGateway();
    const client = await greetedClient(gateway);

    client.send({ op: "write", id: 1, path: counter, value: 42 });
    client.send({ op: "read", id: 2, path: counter });

    expect(await client.next("result")).toEqual({ op: "result", id: 1 });
    expect(await client.next("result")).toEqual({ op: "result", id: 2, value: 42 });
    expect(fake.writes).toEqual([{ path: counter, value: 42 }]);
  });

  it("answers the heartbeat", async () => {
    const { gateway } = await startedGateway();
    const client = await greetedClient(gateway);

    client.send({ op: "ping", t: 1_761_900_000_000 });

    expect(await client.next("pong")).toEqual({ op: "pong", t: 1_761_900_000_000 });
  });

  it("checks the access policy before each operation", async () => {
    const { fake, gateway, errors } = await startedGateway(undefined, new CounterLockedPolicy());
    const client = await greetedClient(gateway);

    client.send({ op: "subscribe", paths: [counter, speed] });
    client.send({ op: "read", id: 1, path: counter });
    client.send({ op: "write", id: 2, path: counter, value: 1 });

    expect(await client.next("values")).toEqual({ op: "values", updates: [{ path: speed, seq: 1, value: 1.5 }] });
    expect(await client.next("result")).toEqual({ op: "result", id: 1, error: `Reading "${counter}" is not allowed.` });
    expect(await client.next("result")).toEqual({ op: "result", id: 2, error: `Writing "${counter}" is not allowed.` });
    expect(fake.activeSubscriptions(counter)).toEqual([]);
    expect(fake.writes).toEqual([]);
    expect(errors).toEqual([new AccessDeniedError(`Subscribing to "${counter}" is not allowed.`)]);
  });

  it("reports a malformed frame and keeps serving the client", async () => {
    const { gateway, errors } = await startedGateway();
    const client = await greetedClient(gateway);

    client.sendRaw(new Uint8Array([0xc1]));
    client.send({ op: "ping", t: 1 });

    expect(await client.next("pong")).toEqual({ op: "pong", t: 1 });
    expect(errors).toHaveLength(1);
  });
});

describe("Gateway PLC status", () => {
  it("broadcasts each PLC state change to every client", async () => {
    const { fake, gateway } = await startedGateway();
    const first = await greetedClient(gateway);
    const second = await greetedClient(gateway);

    fake.setPlcState(PlcState.stop);

    const stopped = { op: "status", plc: "stop", mismatched: [] };
    expect(await first.next("status")).toEqual(stopped);
    expect(await second.next("status")).toEqual(stopped);
  });

  it("re-registers subscriptions when the PLC returns to Run", async () => {
    const { fake, gateway } = await startedGateway();
    const client = await greetedClient(gateway);
    client.send({ op: "subscribe", paths: [speed] });
    await client.next("values");

    fake.setPlcState(PlcState.stop);
    fake.dropSubscriptions();
    fake.setPlcState(PlcState.run);
    await gateway.settled();
    fake.setValue(speed, 3);

    expect(fake.activeSubscriptions(speed)).toHaveLength(1);
    expect(await client.next("values")).toEqual({ op: "values", updates: [{ path: speed, seq: 3, value: 3 }] });
  });

  it("reports a path whose type changes in an online change right after it was subscribed", async () => {
    const { fake, gateway } = await startedGateway();
    const client = await greetedClient(gateway);
    client.send({ op: "subscribe", paths: [speed] });
    await client.next("values");

    fake.define(speed, { typeName: "REAL", byteSize: 4, value: 1.5 });
    fake.onlineChange();

    expect(await client.next("status")).toEqual({ op: "status", plc: "run", mismatched: [speed] });
  });
});

describe("Gateway mismatched paths", () => {
  /** A client whose only path, `speed`, an online change has made mismatched. */
  async function mismatchedClient(fake: FakeAds, gateway: Gateway): Promise<TestClient> {
    const client = await greetedClient(gateway);
    client.send({ op: "subscribe", paths: [speed] });
    await client.next("values");
    fake.changeType("LREAL");
    fake.onlineChange();
    expect(await client.next("status")).toEqual({ op: "status", plc: "run", mismatched: [speed] });
    return client;
  }

  it("shows a new client no path that only a departed client subscribed", async () => {
    const { fake, gateway } = await startedGateway();
    const leaving = await mismatchedClient(fake, gateway);

    await leaving.close();
    await vi.waitFor(() => {
      expect(gateway.clientCount).toBe(0);
    });
    const late = await TestClient.connect(gateway.port);
    clients.push(late);

    expect(await late.next("status")).toEqual({ op: "status", plc: "run", mismatched: [] });
  });

  it("tells the clients that stay when the last subscriber of a mismatched path leaves", async () => {
    const { fake, gateway } = await startedGateway();
    const staying = await greetedClient(gateway);
    const leaving = await mismatchedClient(fake, gateway);
    await staying.next("status");

    leaving.send({ op: "unsubscribe", paths: [speed] });

    expect(await staying.next("status")).toEqual({ op: "status", plc: "run", mismatched: [] });
  });

  it("keeps the path while another client still subscribes to it", async () => {
    const { fake, gateway } = await startedGateway();
    const staying = await greetedClient(gateway);
    staying.send({ op: "subscribe", paths: [speed] });
    await staying.next("values");
    const leaving = await mismatchedClient(fake, gateway);

    await leaving.close();
    await vi.waitFor(() => {
      expect(gateway.clientCount).toBe(1);
    });

    expect(gateway.status.mismatched).toEqual([speed]);
  });

  it("reports the path again when a client subscribes to it later", async () => {
    const { fake, gateway } = await startedGateway();
    const client = await mismatchedClient(fake, gateway);
    client.send({ op: "unsubscribe", paths: [speed] });
    await client.next("status");

    client.send({ op: "subscribe", paths: [speed] });

    expect(await client.next("status")).toEqual({ op: "status", plc: "run", mismatched: [speed] });
  });
});

describe("Gateway unreadable paths", () => {
  /** An ads-client style rejection for a handle on an unset `REFERENCE TO`. */
  function unsetReferenceError(): Error {
    return Object.assign(new Error("Symbol has no target."), { adsError: { errorCode: 1796 } });
  }

  const expected = { op: "unreadable", path: speed, reason: subscribeFailedReason, adsError: 1796 };

  it("tells the client a subscribe rejected with 1796, and logs it", async () => {
    const { fake, gateway, errors } = await startedGateway();
    const client = await greetedClient(gateway);
    const cause = unsetReferenceError();
    fake.rejectNext("subscribe", cause);

    client.send({ op: "subscribe", paths: [speed] });

    expect(await client.next("unreadable")).toEqual(expected);
    await vi.waitFor(() => {
      expect(errors).toEqual([new Error(`Subscribing to "${speed}" failed.`, { cause })]);
    });
  });

  it("opens the path again by itself, sends its value and logs the failure once", async () => {
    const { fake, gateway, errors } = await startedGateway(undefined, undefined, 20);
    const client = await greetedClient(gateway);
    fake.rejectNext("subscribe", unsetReferenceError());

    client.send({ op: "subscribe", paths: [speed] });

    expect(await client.next("unreadable")).toEqual(expected);
    expect(await client.next("readable")).toEqual({ op: "readable", path: speed });
    expect(await client.next("values")).toEqual({ op: "values", updates: [{ path: speed, seq: 1, value: 1.5 }] });
    expect(errors).toHaveLength(1);
    expect(client.pending).toEqual([]);
  });

  it("opens a path the client was told nothing about, because the reach check failed too", async () => {
    const { fake, gateway } = await startedGateway(undefined, undefined, 20);
    const client = await greetedClient(gateway);
    fake.rejectNext("subscribe", new Error("Timed out."));
    fake.rejectNext("watchOnlineChanges", new Error("Timed out."));

    client.send({ op: "subscribe", paths: [speed] });

    expect(await client.next("values")).toEqual({ op: "values", updates: [{ path: speed, seq: 1, value: 1.5 }] });
    expect(client.pending).toEqual([]);
  });

  it("tells a second client that subscribes later", async () => {
    const { fake, gateway } = await startedGateway();
    const first = await greetedClient(gateway);
    fake.rejectNext("subscribe", unsetReferenceError());
    first.send({ op: "subscribe", paths: [speed] });
    await first.next("unreadable");

    const second = await greetedClient(gateway);
    second.send({ op: "subscribe", paths: [speed] });

    expect(await second.next("unreadable")).toEqual(expected);
  });

  it("tells every client when a re-registration fails on the return to Run, and logs it", async () => {
    const { fake, gateway, errors } = await startedGateway();
    const client = await greetedClient(gateway);
    client.send({ op: "subscribe", paths: [speed] });
    await client.next("values");

    fake.setPlcState(PlcState.stop);
    await client.next("status");
    const cause = unsetReferenceError();
    fake.rejectNext("subscribe", cause);
    fake.setPlcState(PlcState.run);

    expect(await client.next("unreadable")).toEqual(expected);
    await gateway.settled();
    expect(errors).toEqual([new Error(`Re-registering "${speed}" failed.`, { cause })]);
  });

  it("stops telling later clients once the return to Run opens the path", async () => {
    const { fake, gateway } = await startedGateway();
    const first = await greetedClient(gateway);
    fake.rejectNext("subscribe", unsetReferenceError());
    first.send({ op: "subscribe", paths: [speed] });
    await first.next("unreadable");

    fake.setPlcState(PlcState.stop);
    fake.setPlcState(PlcState.run);
    await first.next("values");
    const second = await greetedClient(gateway);
    second.send({ op: "subscribe", paths: [speed] });
    await second.next("values");

    expect(second.pending).toEqual([]);
  });

  it("tells each client readable when the return to Run opens the path, behind its first value", async () => {
    const { fake, gateway } = await startedGateway();
    const first = await greetedClient(gateway);
    fake.rejectNext("subscribe", unsetReferenceError());
    first.send({ op: "subscribe", paths: [speed] });
    await first.next("unreadable");
    const second = await greetedClient(gateway);
    second.send({ op: "subscribe", paths: [speed] });
    await second.next("unreadable");

    fake.setPlcState(PlcState.stop);
    fake.setPlcState(PlcState.run);

    for (const client of [first, second]) {
      expect(await client.next("readable")).toEqual({ op: "readable", path: speed });
      expect(await client.next("values")).toEqual({ op: "values", updates: [{ path: speed, seq: 1, value: 1.5 }] });
    }
  });

  it("sends no readable for a re-registration with no failure before it", async () => {
    const { fake, gateway } = await startedGateway();
    const client = await greetedClient(gateway);
    client.send({ op: "subscribe", paths: [speed] });
    await client.next("values");

    fake.setPlcState(PlcState.stop);
    fake.setPlcState(PlcState.run);
    await client.next("values");
    await gateway.settled();

    expect(client.pending.filter((message) => message.op === "readable")).toEqual([]);
  });

  /** Resolves once `client`'s session has finished what it was sent, using a queued read as the marker. */
  async function sessionDone(client: TestClient): Promise<void> {
    client.send({ op: "read", id: 1, path: counter });
    await client.next("result");
  }

  it("sends no unreadable for a subscribe while ADS is down, and logs it", async () => {
    const { fake, gateway, errors } = await startedGateway();
    const client = await greetedClient(gateway);
    fake.setPlcState(PlcState.offline);
    await client.next("status");

    client.send({ op: "subscribe", paths: [speed] });
    await sessionDone(client);

    expect(client.pending).toEqual([]);
    expect(errors).toContainEqual(new Error(`Subscribing to "${speed}" failed.`, { cause: new Error("Not connected.") }));
  });

  it("delivers the value of a path whose open failed offline when ADS returns", async () => {
    const { fake, gateway } = await startedGateway();
    const client = await greetedClient(gateway);
    fake.setPlcState(PlcState.offline);
    await client.next("status");
    client.send({ op: "subscribe", paths: [speed] });
    await sessionDone(client);

    fake.setPlcState(PlcState.run);

    expect(await client.next("values")).toEqual({ op: "values", updates: [{ path: speed, seq: 1, value: 1.5 }] });
    expect(client.pending.filter((message) => message.op === "unreadable" || message.op === "readable")).toEqual([]);
  });

  it("sends unreadable when a path whose open failed offline really fails after ADS returns", async () => {
    const { fake, gateway, errors } = await startedGateway();
    const client = await greetedClient(gateway);
    fake.setPlcState(PlcState.offline);
    await client.next("status");
    client.send({ op: "subscribe", paths: [speed] });
    await sessionDone(client);

    const cause = unsetReferenceError();
    fake.rejectNext("subscribe", cause);
    fake.setPlcState(PlcState.run);

    expect(await client.next("unreadable")).toEqual(expected);
    await gateway.settled();
    expect(errors).toContainEqual(new Error(`Re-registering "${speed}" failed.`, { cause }));
  });

  it("sends no unreadable when a subscribe fails before the monitor reports the drop, and retries when ADS returns", async () => {
    const { fake, gateway, errors } = await startedGateway();
    const client = await greetedClient(gateway);
    const cause = new Error("Timed out.");
    fake.rejectNext("subscribe", cause);
    fake.rejectNext("watchOnlineChanges", new Error("Timed out."));

    client.send({ op: "subscribe", paths: [speed] });
    await sessionDone(client);

    expect(gateway.status.plc).toBe("run");
    expect(client.pending).toEqual([]);
    expect(errors).toContainEqual(new Error(`Subscribing to "${speed}" failed.`, { cause }));

    fake.setPlcState(PlcState.offline);
    fake.setPlcState(PlcState.run);

    expect(await client.next("values")).toEqual({ op: "values", updates: [{ path: speed, seq: 1, value: 1.5 }] });
  });

  it("sends nothing new for a path already unreadable when ADS drops, and still tells a later client", async () => {
    const { fake, gateway } = await startedGateway();
    const client = await greetedClient(gateway);
    fake.rejectNext("subscribe", unsetReferenceError());
    client.send({ op: "subscribe", paths: [speed] });
    await client.next("unreadable");

    fake.setPlcState(PlcState.offline);
    await client.next("status");
    await sessionDone(client);

    expect(client.pending).toEqual([]);

    const late = await greetedClient(gateway);
    late.send({ op: "subscribe", paths: [speed] });

    expect(await late.next("unreadable")).toEqual(expected);
  });

  it("tells the client a denied path with a reason and no code, and logs it", async () => {
    const { gateway, errors } = await startedGateway(new FakeAds(), new CounterLockedPolicy());
    const client = await greetedClient(gateway);

    client.send({ op: "subscribe", paths: [counter] });

    const reason = `Subscribing to "${counter}" is not allowed.`;
    expect(await client.next("unreadable")).toStrictEqual({ op: "unreadable", path: counter, reason });
    expect(errors).toEqual([new AccessDeniedError(reason)]);
  });
});

describe("Gateway stopping", () => {
  it("closes every client as going away and disconnects from the PLC", async () => {
    const { fake, gateway } = await startedGateway();
    const client = await greetedClient(gateway);

    await gateway.stop();
    await client.closedByGateway();

    expect(client.closeCode).toBe(goingAway);
    expect(fake.connected).toBe(false);
    expect(gateway.status).toEqual({ op: "status", plc: "offline", mismatched: [] });
  });
});
