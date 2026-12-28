// @vitest-environment jsdom
import type { GatewayMessage } from "@twincat-ts/protocol";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { nextTick } from "../../test/fixtures/bound-tree.ts";
import { descriptor, type FixtureTree } from "../../test/fixtures/descriptor.ts";
import { createRoot } from "../nodes/create-root.ts";
import type { LeafNode } from "../nodes/leaf-node.ts";
import { Backoff } from "../transport/backoff.ts";
import { ConnectionState } from "../transport/connection-state.ts";
import { FakeTransport } from "../transport/fake-transport.ts";
import { GatewaySocket } from "../transport/gateway-socket.ts";
import { connect, PlcConnection } from "./connect.ts";
import { FakeSocketFactory } from "./fake-web-socket.ts";
import { usePlcConnection } from "./use-plc-connection.ts";

const hello: GatewayMessage = { op: "hello", target: "127.0.0.1.1.1:851", symbolVersion: 1, typesHash: "" };

function SpeedPanel({ speed }: { readonly speed: LeafNode<number> }) {
  const { state } = usePlcConnection();
  const value = speed.use();
  return <output>{`${state} ${value === undefined ? "no value" : String(value)}`}</output>;
}

/** A tree connected through a gateway socket that `connect` opened over fake sockets. */
interface FakeConnection {
  readonly plc: FixtureTree;
  readonly sockets: FakeSocketFactory;
  readonly connection: PlcConnection;
}

function connectFake(): FakeConnection {
  const plc = createRoot<FixtureTree>(descriptor);
  const sockets = new FakeSocketFactory();
  const connection = connect(plc, {
    url: "ws://gateway.test",
    createSocket: sockets.create,
    backoff: new Backoff({ initialMs: 100 }),
  });
  return { plc, sockets, connection };
}

describe("connect", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  });

  afterEach(() => {
    cleanup();
    PlcConnection.current?.close();
    vi.useRealTimers();
  });

  it("opens a gateway socket and binds the tree to it", async () => {
    const { plc, sockets } = connectFake();
    const view = render(<SpeedPanel speed={plc.MAIN.speed} />);
    await act(nextTick);
    expect(view.container.textContent).toBe("connecting no value");

    act(() => {
      sockets.latest.open();
      sockets.latest.receive(hello);
    });
    expect(sockets.latest.sent).toContainEqual({ op: "subscribe", paths: ["MAIN.speed"] });
    expect(view.container.textContent).toBe("live no value");

    act(() => {
      sockets.latest.receive({ op: "values", updates: [{ path: "MAIN.speed", seq: 3, value: 1.5 }] });
    });
    expect(view.container.textContent).toBe("live 1.5");
  });

  it("recovers after a drop with a resubscribe and a catch-up value seen through the hooks", async () => {
    const { plc, sockets } = connectFake();
    const view = render(<SpeedPanel speed={plc.MAIN.speed} />);
    await act(nextTick);
    act(() => {
      sockets.latest.open();
      sockets.latest.receive(hello);
      sockets.latest.receive({ op: "values", updates: [{ path: "MAIN.speed", seq: 8, value: 2 }] });
    });

    act(() => {
      sockets.latest.drop();
    });
    expect(view.container.textContent).toBe("disconnected 2");

    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(sockets.sockets).toHaveLength(2);
    expect(view.container.textContent).toBe("connecting 2");

    act(() => {
      sockets.latest.open();
      sockets.latest.receive(hello);
    });
    expect(sockets.latest.sent).toContainEqual({ op: "subscribe", paths: ["MAIN.speed"] });
    expect(view.container.textContent).toBe("live 2");

    await act(async () => {
      sockets.latest.answerRead("MAIN.speed", 7);
      await nextTick();
    });
    expect(view.container.textContent).toBe("live 7");
  });

  it("closes the socket it opened and leaves a passed transport to its owner", () => {
    const { sockets, connection } = connectFake();
    connection.close();
    expect(sockets.latest.closed).toBe(true);
    expect(PlcConnection.current).toBeUndefined();

    const owned = new FakeSocketFactory();
    const transport = new GatewaySocket({ url: "ws://gateway.test", createSocket: owned.create });
    const passed = connect(createRoot<FixtureTree>(descriptor), { transport });
    passed.close();
    expect(owned.latest.closed).toBe(false);
    expect(PlcConnection.current).toBeUndefined();
    expect(PlcConnection.currentState).toBe(ConnectionState.disconnected);

    transport.close();
  });

  it("closes the earlier connection when connect runs again", () => {
    const { sockets } = connectFake();

    const later = connect(createRoot<FixtureTree>(descriptor), { transport: new FakeTransport() });

    expect(sockets.latest.closed).toBe(true);
    expect(PlcConnection.current).toBe(later);
  });
});
