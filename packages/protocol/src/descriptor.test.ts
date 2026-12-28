import { describe, expect, expectTypeOf, it } from "vitest";

import type { ArrayDescriptor, ElementDescriptor, NodeDescriptor, StructDescriptor } from "./descriptor.ts";
import type { NodeMeta } from "./meta.ts";

function meta(typeName: string): NodeMeta {
  return { comment: undefined, attributes: {}, type: { name: typeName, comment: undefined, attributes: {} } };
}

const motor = {
  kind: "struct",
  segment: "stMotor",
  meta: meta("ST_Motor"),
  members: [
    { kind: "leaf", segment: "fSpeed", meta: meta("LREAL") },
    { kind: "leaf", segment: "bOn", meta: meta("BOOL") },
    {
      kind: "array",
      segment: "aTemps",
      meta: meta("ARRAY [5..10] OF REAL"),
      bounds: [{ lower: 5, upper: 10 }],
      element: { kind: "leaf", meta: meta("REAL") },
    },
  ],
} as const satisfies StructDescriptor;

/** The member names under `node`, depth first, in declaration order. */
function memberNames(node: NodeDescriptor | ElementDescriptor): string[] {
  switch (node.kind) {
    case "leaf":
      return [];
    case "struct":
      return node.members.flatMap((member) => [member.segment, ...memberNames(member)]);
    case "array":
      return memberNames(node.element);
  }
}

describe("descriptors", () => {
  it("lists struct members in declaration order", () => {
    expect(memberNames(motor)).toEqual(["fSpeed", "bOn", "aTemps"]);
  });

  it("gives array elements no segment of their own", () => {
    expectTypeOf<ElementDescriptor>().not.toHaveProperty("segment");
    expectTypeOf<Extract<ElementDescriptor, { kind: "array" }>["bounds"]>().toEqualTypeOf<ArrayDescriptor["bounds"]>();
  });

  it("rejects an unknown kind", () => {
    // @ts-expect-error: "union" is not a descriptor kind
    const node: NodeDescriptor = { kind: "union", segment: "u", meta: meta("U_Data") };

    expect(node.kind).toBe("union");
  });
});
