import { once } from "node:events";
import { createServer, type AddressInfo, type Server, type Socket } from "node:net";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { AdsTransportHandlers } from "./ads-transport.ts";
import { defaultRouterAddress, defaultRouterTcpPort, TcpTransport } from "./tcp-transport.ts";

/** A local TCP server standing in for an AMS router, with the sockets it accepted. */
class FakeRouter {
  readonly server: Server;
  readonly sockets: Socket[] = [];

  constructor() {
    this.server = createServer((socket) => {
      this.sockets.push(socket);
    });
  }

  /** Listens on a free loopback port and resolves to it. */
  async listen(): Promise<number> {
    this.server.listen(0, "127.0.0.1");
    await once(this.server, "listening");
    return (this.server.address() as AddressInfo).port;
  }

  /** The first accepted socket, once it exists. */
  async accepted(): Promise<Socket> {
    await vi.waitFor(() => {
      expect(this.sockets).toHaveLength(1);
    });
    return this.sockets[0] as Socket;
  }

  close(): void {
    for (const socket of this.sockets) {
      socket.destroy();
    }

    this.server.close();
  }
}

/** Handlers whose calls are mock functions. */
function mockHandlers() {
  return {
    data: vi.fn<AdsTransportHandlers["data"]>(),
    close: vi.fn<AdsTransportHandlers["close"]>(),
    error: vi.fn<AdsTransportHandlers["error"]>(),
  };
}

let router: FakeRouter | undefined;

afterEach(() => {
  router?.close();
  router = undefined;
});

describe("TcpTransport", () => {
  it("dials the local AMS router by default", () => {
    const transport = new TcpTransport();

    expect(transport.options).toEqual({ host: defaultRouterAddress, port: defaultRouterTcpPort });
  });

  it("carries bytes both ways", async () => {
    router = new FakeRouter();
    const port = await router.listen();
    const transport = new TcpTransport({ host: "127.0.0.1", port });
    const handlers = mockHandlers();
    await transport.connect(handlers);
    const peer = await router.accepted();

    transport.write(Buffer.from([1, 2, 3]));
    const [request] = (await once(peer, "data")) as [Buffer];
    peer.write(Buffer.from([4, 5]));

    expect(request).toEqual(Buffer.from([1, 2, 3]));
    await vi.waitFor(() => {
      expect(handlers.data).toHaveBeenCalledWith(Buffer.from([4, 5]));
    });
    await transport.close();
  });

  it("reports a close by the router", async () => {
    router = new FakeRouter();
    const port = await router.listen();
    const transport = new TcpTransport({ host: "127.0.0.1", port });
    const handlers = mockHandlers();
    await transport.connect(handlers);

    (await router.accepted()).destroy();

    await vi.waitFor(() => {
      expect(handlers.close).toHaveBeenCalledWith(false);
    });
    expect(() => {
      transport.write(Buffer.from([1]));
    }).toThrow("not connected");
  });

  it("reports nothing after its own close", async () => {
    router = new FakeRouter();
    const port = await router.listen();
    const transport = new TcpTransport({ host: "127.0.0.1", port });
    const handlers = mockHandlers();
    await transport.connect(handlers);
    const peer = await router.accepted();

    await transport.close();
    await once(peer, "close");

    expect(handlers.close).not.toHaveBeenCalled();
  });

  it("rejects when nothing listens", async () => {
    const closed = new FakeRouter();
    const port = await closed.listen();
    closed.close();
    const transport = new TcpTransport({ host: "127.0.0.1", port });

    await expect(transport.connect(mockHandlers())).rejects.toThrow("ECONNREFUSED");
    await expect(transport.connect(mockHandlers())).rejects.toThrow("ECONNREFUSED");
  });
});
