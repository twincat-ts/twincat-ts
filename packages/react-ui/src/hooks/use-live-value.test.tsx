// @vitest-environment jsdom
import { ConnectionState, type LeafNode, PlcConnection } from "@twincat-ts/react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { connectFakeGateway } from "./testing/fake-gateway.ts";
import { useLiveValue } from "./use-live-value.ts";

function Readout({ node }: { readonly node: LeafNode<number> }) {
  const reading = useLiveValue(node);
  return <output>{`${reading.state} ${String(reading.shown)}`}</output>;
}

/** A row on a running PLC showing `MAIN.speed` as 3, and the moves a test plays on it. */
function liveRow() {
  const { plc, gateway } = connectFakeGateway();
  const view = render(<Readout node={plc.MAIN.speed} />);

  act(() => {
    gateway.startSession();
    gateway.deliver("MAIN.speed", 3);
  });

  return { plc, gateway, view };
}

describe("useLiveValue", () => {
  afterEach(() => {
    cleanup();
    PlcConnection.current?.close();
  });

  it("reads Waiting with no value until the first one arrives, then Live", () => {
    const { plc, gateway } = connectFakeGateway();
    const view = render(<Readout node={plc.MAIN.speed} />);
    expect(view.container.textContent).toBe("waiting undefined");

    act(() => {
      gateway.startSession();
      gateway.deliver("MAIN.speed", 3);
    });
    expect(view.container.textContent).toBe("live 3");
  });

  it("keeps the value as Stale while the gateway is down", () => {
    const { gateway, view } = liveRow();

    act(() => {
      gateway.moveTo(ConnectionState.disconnected);
    });

    expect(view.container.textContent).toBe("stale 3");
  });

  it("stays Stale after a reconnect until the catch-up value lands, and leaves Stale when it comes back equal", () => {
    const { gateway, view } = liveRow();

    act(() => {
      gateway.moveTo(ConnectionState.disconnected);
    });
    act(() => {
      gateway.startSession();
    });
    expect(view.container.textContent).toBe("stale 3");

    act(() => {
      gateway.deliver("MAIN.speed", 3);
    });
    expect(view.container.textContent).toBe("live 3");
  });
});
