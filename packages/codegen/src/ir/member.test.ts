import { describe, expect, it } from "vitest";

import { ArrayDim } from "./array-dim.ts";
import { Member } from "./member.ts";
import { TypeRef } from "./type-ref.ts";

const dint = new TypeRef({ name: "DINT", guid: undefined, namespace: undefined, pointerDepth: 0, isReference: false });

function member(arrayDims: ArrayDim[]): Member {
  return new Member({
    name: "TestArrayDINT",
    type: dint,
    bitSize: 224,
    x64BitSize: undefined,
    bitOffset: 128,
    isStatic: false,
    arrayDims,
    comment: undefined,
    properties: new Map(),
  });
}

describe("Member", () => {
  it("is an array when it has dimensions", () => {
    expect(member([new ArrayDim(0, 7)]).isArray).toBe(true);
    expect(member([]).isArray).toBe(false);
  });
});
