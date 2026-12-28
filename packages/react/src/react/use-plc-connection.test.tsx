// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { descriptor, type FixtureTree } from "../../test/fixtures/descriptor.ts";
import { createRoot } from "../nodes/create-root.ts";
import { ConnectionState } from "../transport/connection-state.ts";
import { FakeTransport } from "../transport/fake-transport.ts";
import { connect, PlcConnection } from "./connect.ts";
import { usePlcConnection } from "./use-plc-connection.ts";

function Banner() {
  const { state } = usePlcConnection();
  return <output>{state}</output>;
}

function PlcReadout() {
  const { plc, mismatched } = usePlcConnection();
  return <output>{`${plc ?? "none"}|${mismatched.join(",")}`}</output>;
}

describe("usePlcConnection", () => {
  afterEach(() => {
    cleanup();
    PlcConnection.current?.close();
  });

  it("reports disconnected while no connection is open", () => {
    const view = render(<Banner />);

    expect(view.container.textContent).toBe(ConnectionState.disconnected);
  });

  it("follows the transport through connecting, live and disconnected", () => {
    const transport = new FakeTransport();
    connect(createRoot<FixtureTree>(descriptor), { transport });
    const view = render(<Banner />);
    expect(view.container.textContent).toBe(ConnectionState.connecting);

    act(() => {
      transport.setState(ConnectionState.live);
    });
    expect(view.container.textContent).toBe(ConnectionState.live);

    act(() => {
      transport.setState(ConnectionState.disconnected);
    });
    expect(view.container.textContent).toBe(ConnectionState.disconnected);
  });

  it("follows a connection opened after mount and its close", () => {
    const view = render(<Banner />);
    const transport = new FakeTransport();

    act(() => {
      connect(createRoot<FixtureTree>(descriptor), { transport });
    });
    expect(view.container.textContent).toBe(ConnectionState.connecting);

    act(() => {
      PlcConnection.current?.close();
    });
    expect(view.container.textContent).toBe(ConnectionState.disconnected);
  });

  it("follows the newest connection when connect is called again", () => {
    const first = new FakeTransport();
    const second = new FakeTransport();
    const plc = createRoot<FixtureTree>(descriptor);
    connect(plc, { transport: first });
    const view = render(<Banner />);

    act(() => {
      connect(plc, { transport: second });
      second.setState(ConnectionState.live);
    });
    expect(view.container.textContent).toBe(ConnectionState.live);

    act(() => {
      first.setState(ConnectionState.disconnected);
    });
    expect(view.container.textContent).toBe(ConnectionState.live);
  });

  it("reports no PLC state and no mismatched paths while no connection is open", () => {
    const view = render(<PlcReadout />);

    expect(view.container.textContent).toBe("none|");
  });

  it("follows the PLC run state through run, stop, run and offline", () => {
    const transport = new FakeTransport();
    connect(createRoot<FixtureTree>(descriptor), { transport });
    const view = render(<PlcReadout />);
    expect(view.container.textContent).toBe("none|");

    for (const plc of ["run", "stop", "run", "offline"] as const) {
      act(() => {
        transport.emit({ op: "status", plc, mismatched: [] });
      });
      expect(view.container.textContent).toBe(`${plc}|`);
    }

    act(() => {
      PlcConnection.current?.close();
    });
    expect(view.container.textContent).toBe("none|");
  });

  it("lists the mismatched paths of the latest status", () => {
    const transport = new FakeTransport();
    connect(createRoot<FixtureTree>(descriptor), { transport });
    const view = render(<PlcReadout />);

    act(() => {
      transport.emit({ op: "status", plc: "run", mismatched: ["MAIN.motor", "MAIN.speed"] });
    });
    expect(view.container.textContent).toBe("run|MAIN.motor,MAIN.speed");

    act(() => {
      transport.emit({ op: "status", plc: "run", mismatched: [] });
    });
    expect(view.container.textContent).toBe("run|");
  });
});
