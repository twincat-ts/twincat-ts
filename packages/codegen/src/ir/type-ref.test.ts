import { describe, expect, it } from "vitest";

import { TypeRef } from "./type-ref.ts";

function typeRef(pointerDepth: number, isReference: boolean): TypeRef {
  return new TypeRef({ name: "ST_Axis", guid: undefined, namespace: undefined, pointerDepth, isReference });
}

describe("TypeRef", () => {
  it("is a pointer only at a non-zero pointer depth", () => {
    expect(typeRef(0, false).isPointer).toBe(false);
    expect(typeRef(1, false).isPointer).toBe(true);
    expect(typeRef(2, false).isPointer).toBe(true);
  });

  it("keeps a reference apart from a pointer", () => {
    const reference = typeRef(0, true);

    expect(reference.isReference).toBe(true);
    expect(reference.isPointer).toBe(false);
  });
});
