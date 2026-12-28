import { describe, expect, it } from "vitest";

import { ArrayDim } from "./array-dim.ts";
import { SymbolInstance } from "./symbol-instance.ts";
import { TypeRef } from "./type-ref.ts";

const udint = new TypeRef({ name: "UDINT", guid: undefined, namespace: undefined, pointerDepth: 0, isReference: false });

function symbol(arrayDims: ArrayDim[]): SymbolInstance {
  return new SymbolInstance({
    name: "MAIN.i",
    type: udint,
    bitSize: 32,
    bitOffset: 3118496,
    arrayDims,
    comment: undefined,
    properties: new Map(),
  });
}

describe("SymbolInstance", () => {
  it("is an array when it has dimensions", () => {
    expect(symbol([new ArrayDim(1, 1)]).isArray).toBe(true);
    expect(symbol([]).isArray).toBe(false);
  });
});
