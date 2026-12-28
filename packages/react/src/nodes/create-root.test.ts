import { describe, expect, it } from "vitest";

import { nextTick, observeValue } from "../../test/fixtures/bound-tree.ts";
import { descriptor, type FixtureTree } from "../../test/fixtures/descriptor.ts";
import { PlcStore } from "../store/plc-store.ts";
import { FakeTransport } from "../transport/fake-transport.ts";
import { bindStore, createRoot } from "./create-root.ts";
import { StructNode } from "./struct-node.ts";

describe("createRoot", () => {
  it("exposes each namespace as a struct node named by its segment", () => {
    const plc = createRoot<FixtureTree>(descriptor);

    expect(Object.keys(plc)).toEqual(["MAIN", "GVL"]);
    expect(plc.MAIN).toBeInstanceOf(StructNode);
    expect(plc.MAIN.path).toBe("MAIN");
    expect(plc.GVL.cycles.path).toBe("GVL.cycles");
    expect(plc.MAIN).toBe(plc.MAIN);
  });

  it("sends nothing while the tree is walked", async () => {
    const plc = createRoot<FixtureTree>(descriptor);
    const transport = new FakeTransport();
    bindStore(plc, new PlcStore(transport));

    expect(plc.MAIN.grid.at(2, 2).count.meta.type.name).toBe("DINT");
    expect(plc.GVL.members).toHaveLength(1);
    await nextTick();

    expect(transport.takeSent()).toEqual([]);
  });
});

describe("bindStore", () => {
  it("moves every node to the newly bound store", async () => {
    const plc = createRoot<FixtureTree>(descriptor);
    const first = new FakeTransport();
    const second = new FakeTransport();
    bindStore(plc, new PlcStore(first));
    const stop = observeValue(plc.GVL.cycles);
    await nextTick();
    expect(first.takeSent()).toEqual([{ op: "subscribe", paths: ["GVL.cycles"] }]);

    bindStore(plc, new PlcStore(second));
    await nextTick();

    expect(first.takeSent()).toEqual([{ op: "unsubscribe", paths: ["GVL.cycles"] }]);
    expect(second.takeSent()).toEqual([{ op: "subscribe", paths: ["GVL.cycles"] }]);
    stop();
  });

  it("throws TypeError for an object createRoot did not return", () => {
    const store = new PlcStore(new FakeTransport());

    expect(() => {
      // @ts-expect-error: a plain object is not a tree `createRoot` returned.
      bindStore({}, store);
    }).toThrow(TypeError);
  });
});
