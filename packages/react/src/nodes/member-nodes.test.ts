import type { NodeDescriptor } from "@twincat-ts/protocol";
import { describe, expect, it } from "vitest";

import { boundTree } from "../../test/fixtures/bound-tree.ts";
import { MemberNodes } from "./member-nodes.ts";
import type { NodeBase } from "./node-base.ts";

const meta = { comment: undefined, attributes: {}, type: { name: "INT", comment: undefined, attributes: {} } };

function leaves(...names: string[]): NodeDescriptor[] {
  return names.map((segment) => ({ kind: "leaf", segment, meta }));
}

describe("MemberNodes", () => {
  it("builds a member on first access and keeps it", () => {
    const { plc } = boundTree();
    const built: string[] = [];
    const members = new MemberNodes(leaves("a", "b"), (descriptor) => {
      built.push(descriptor.segment);
      return plc.GVL.cycles;
    });
    expect(built).toEqual([]);

    members.get("b");
    members.get("b");

    expect(built).toEqual(["b"]);
    expect(members.names).toEqual(["a", "b"]);
  });

  it("throws for a name it does not hold", () => {
    const { plc } = boundTree();
    const members = new MemberNodes(leaves("a"), () => plc.GVL.cycles);

    expect(() => members.get("z")).toThrow('No member named "z".');
  });

  it("defines enumerable getters without shadowing names the target already has", () => {
    const { plc } = boundTree();
    const members = new MemberNodes(leaves("value", "speed"), () => plc.GVL.cycles);
    const target: { value: string; speed?: NodeBase<unknown> } = { value: "api" };

    members.exposeOn(target);

    expect(target.value).toBe("api");
    expect(target.speed).toBe(plc.GVL.cycles);
    expect(Object.keys(target)).toEqual(["value", "speed"]);
  });
});
