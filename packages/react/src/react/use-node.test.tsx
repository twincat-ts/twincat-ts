// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { boundTree, nextTick } from "../../test/fixtures/bound-tree.ts";
import { descriptor, type FixtureTree } from "../../test/fixtures/descriptor.ts";
import { bindStore, createRoot } from "../nodes/create-root.ts";
import type { NodeBase } from "../nodes/node-base.ts";
import { PlcStore } from "../store/plc-store.ts";
import { FakeTransport } from "../transport/fake-transport.ts";

function Readout({ node }: { readonly node: NodeBase<unknown> }) {
  const value = node.use();
  return <output>{value === undefined ? "no value" : JSON.stringify(value)}</output>;
}

describe("useNode", () => {
  afterEach(() => {
    cleanup();
  });

  it("subscribes the path on mount and unsubscribes it on unmount", async () => {
    const { plc, transport } = boundTree();

    const view = render(<Readout node={plc.MAIN.speed} />);
    await act(nextTick);
    expect(transport.takeSent()).toEqual([{ op: "subscribe", paths: ["MAIN.speed"] }]);

    view.unmount();
    await nextTick();
    expect(transport.takeSent()).toEqual([{ op: "unsubscribe", paths: ["MAIN.speed"] }]);
  });

  it("shows no value until one arrives, then re-renders on each new value", async () => {
    const { plc, transport } = boundTree();
    const view = render(<Readout node={plc.MAIN.speed} />);
    await act(nextTick);

    expect(view.container.textContent).toBe("no value");

    act(() => {
      transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: 1, value: 2.5 }] });
    });
    expect(view.container.textContent).toBe("2.5");

    act(() => {
      transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: 2, value: 3 }] });
    });
    expect(view.container.textContent).toBe("3");
  });

  it("delivers struct values in their generated shape", async () => {
    const { plc, transport } = boundTree();
    const view = render(<Readout node={plc.MAIN.motor.drive} />);
    await act(nextTick);

    act(() => {
      transport.emit({ op: "values", updates: [{ path: "MAIN.motor.drive", seq: 1, value: { velocity: 4 } }] });
    });

    expect(view.container.textContent).toBe('{"velocity":4}');
  });

  it("waits for a store bound after mount, sending nothing before", async () => {
    const plc = createRoot<FixtureTree>(descriptor);
    const transport = new FakeTransport();
    const view = render(<Readout node={plc.GVL.cycles} />);
    await act(nextTick);
    expect(view.container.textContent).toBe("no value");

    act(() => {
      bindStore(plc, new PlcStore(transport));
    });
    await act(nextTick);
    expect(transport.takeSent()).toEqual([{ op: "subscribe", paths: ["GVL.cycles"] }]);

    act(() => {
      transport.emit({ op: "values", updates: [{ path: "GVL.cycles", seq: 1, value: 9 }] });
    });
    expect(view.container.textContent).toBe("9");
  });
});
