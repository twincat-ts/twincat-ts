import { describe, expect, it } from "vitest";

import { FakeLiveNode } from "../testing/fake-live-node.ts";
import { DraftWriteNode } from "./draft-write-node.ts";
import { StructDraft } from "./struct-draft.ts";

const path = "TestGlobals.TestComponentB";
const live = { bActive: true, stSub: { TestBOOL: false, TestREAL: 1.5 }, fActualSpeed: 0 };
const draft = new StructDraft([{ memberPath: ["stSub", "TestREAL"], value: 2.25 }]);

/** A struct root and the node that writes drafts to it. */
function setUp() {
  const root = new FakeLiveNode<unknown>(path, "ST_ComponentB");
  return { root, target: new DraftWriteNode(root) };
}

describe("DraftWriteNode", () => {
  it("writes the whole struct to the root in one set", async () => {
    const { root, target } = setUp();
    root.deliver(live, 1000);

    await target.set(draft);

    expect(target.path).toBe(path);
    expect(root.writes).toEqual([{ bActive: true, stSub: { TestBOOL: false, TestREAL: 2.25 }, fActualSpeed: 0 }]);
  });

  it("sends the other members as the PLC holds them when it writes", async () => {
    const { root, target } = setUp();
    root.deliver(live, 1000);
    root.deliver({ ...live, fActualSpeed: 42 }, 2000);

    await target.set(draft);

    expect(root.writes).toEqual([{ bActive: true, stSub: { TestBOOL: false, TestREAL: 2.25 }, fActualSpeed: 42 }]);
  });

  it("sends nothing before the struct has a value", async () => {
    const { root, target } = setUp();

    await expect(target.set(draft)).rejects.toThrow("nothing was sent");
    expect(root.writes).toEqual([]);
  });

  it("knows when the PLC already holds every change", () => {
    const { root, target } = setUp();
    root.deliver(live, 1000);
    expect(target.holds(draft)).toBe(false);

    root.deliver({ ...live, stSub: { TestBOOL: false, TestREAL: 2.25 } }, 2000);
    expect(target.holds(draft)).toBe(true);
  });

  it("follows the root's updates, so the meter times the write on the root", () => {
    const { root, target } = setUp();

    root.deliver(live, 1000);

    expect(target.lastUpdate).toEqual({ at: 1000, current: true });
  });
});
