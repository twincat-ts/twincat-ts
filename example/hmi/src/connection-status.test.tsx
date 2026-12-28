// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { connect, ConnectionState, createRoot as createTree, type LeafNode, PlcConnection } from "@twincat-ts/react";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BannerState } from "./banner-state.ts";
import { ConnectionStatus } from "./connection-status.tsx";
import { HandGateway } from "./shared/hand-gateway.ts";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const dropped = "○ Gateway disconnected. Reconnecting automatically. Values are stale.";

let banner: BannerState | undefined;

afterEach(() => {
  cleanup();
  banner?.dispose();
  PlcConnection.current?.close();
});

describe("ConnectionStatus", () => {
  it("keeps saying disconnected through each reconnect attempt", () => {
    const plc = createTree<{ readonly Value: LeafNode<number> }>({
      members: [{ kind: "leaf", segment: "Value", meta: { comment: undefined, attributes: {}, type: { name: "INT", comment: undefined, attributes: {} } } }],
    });
    const gateway = new HandGateway();
    connect(plc, { transport: gateway });
    banner = new BannerState("ws://127.0.0.1:8851");
    render(<ConnectionStatus banner={banner} />);

    act(() => {
      gateway.startSession();
    });
    expect(screen.getByRole("status").textContent).toBe("● Live · PLC running · ws://127.0.0.1:8851");

    act(() => {
      gateway.moveTo(ConnectionState.disconnected);
    });
    expect(screen.getByRole("alert").textContent).toBe(dropped);

    act(() => {
      gateway.moveTo(ConnectionState.connecting);
    });
    expect(screen.getByRole("alert").textContent).toBe(dropped);
  });
});
