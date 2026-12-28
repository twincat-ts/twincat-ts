import { describe, expect, it } from "vitest";

import { DataType } from "../../ir/data-type.ts";
import { attributesOf, metaLiteral, nodeMeta, typeMeta } from "./emit-meta.ts";

const motor = new DataType({
  name: "ST_Motor",
  guid: undefined,
  namespace: undefined,
  bitSize: 64,
  baseType: undefined,
  extendsType: undefined,
  arrayDims: [],
  members: [],
  enumValues: [],
  comment: "A conveyor motor",
  properties: new Map<string, string | true>([["hide", true]]),
});

const speed = {
  comment: "Conveyor speed setpoint",
  properties: new Map<string, string | true>([
    ["unit", "mm/s"],
    ["hmiEditable", true],
  ]),
};

describe("attributesOf", () => {
  it("keeps string pragmas and makes a flag-only pragma true", () => {
    expect(attributesOf(speed.properties)).toEqual({ unit: "mm/s", hmiEditable: true });
  });
});

describe("typeMeta", () => {
  it("takes the comment and pragmas of the data type", () => {
    expect(typeMeta("ST_Motor", motor)).toEqual({
      name: "ST_Motor",
      comment: "A conveyor motor",
      attributes: { hide: true },
    });
  });

  it("has no comment or attributes for a type the .tmc does not define", () => {
    expect(typeMeta("LREAL", undefined)).toEqual({ name: "LREAL", comment: undefined, attributes: {} });
  });
});

describe("nodeMeta", () => {
  it("keeps the member's metadata apart from its type's", () => {
    const meta = nodeMeta(speed, typeMeta("ST_Motor", motor));

    expect(meta.comment).toBe("Conveyor speed setpoint");
    expect(meta.attributes).toEqual({ unit: "mm/s", hmiEditable: true });
    expect(meta.type.comment).toBe("A conveyor motor");
    expect(meta.type.attributes).toEqual({ hide: true });
  });

  it("is empty for a node without a declaration of its own", () => {
    expect(nodeMeta(undefined, typeMeta("BYTE", undefined))).toEqual({
      comment: undefined,
      attributes: {},
      type: { name: "BYTE", comment: undefined, attributes: {} },
    });
  });
});

describe("metaLiteral", () => {
  it("writes the metadata as a one-line object literal", () => {
    const literal = metaLiteral(nodeMeta(speed, typeMeta("LREAL", undefined)));

    expect(literal).toBe(
      '{ comment: "Conveyor speed setpoint", attributes: { unit: "mm/s", hmiEditable: true }, ' +
        'type: { name: "LREAL", comment: undefined, attributes: {} } }',
    );
  });

  it("quotes an attribute name that is not an identifier and escapes comment text", () => {
    const declaration = {
      comment: 'Say "hi"\nthen stop',
      properties: new Map<string, string | true>([["no-init", true]]),
    };
    const literal = metaLiteral(nodeMeta(declaration, typeMeta("BOOL", undefined)));

    expect(literal).toContain('comment: "Say \\"hi\\"\\nthen stop"');
    expect(literal).toContain('attributes: { "no-init": true }');
  });
});
