import { describe, expect, expectTypeOf, it } from "vitest";

import type { NodeMeta } from "./meta.ts";

describe("NodeMeta", () => {
  it("holds member and type metadata side by side", () => {
    const meta = {
      comment: "Conveyor speed setpoint",
      attributes: { unit: "mm/s", hmiEditable: true },
      type: { name: "LREAL", comment: undefined, attributes: {} },
    } as const satisfies NodeMeta;

    expectTypeOf(meta.attributes.hmiEditable).toEqualTypeOf<true>();
    expect(meta.type.comment).toBeUndefined();
  });

  it("allows only strings and true as attribute values", () => {
    expectTypeOf<NodeMeta["attributes"][string]>().toEqualTypeOf<string | true>();
    expectTypeOf<{ flag: false }>().not.toExtend<NodeMeta["attributes"]>();
  });
});
