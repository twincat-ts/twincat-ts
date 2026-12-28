import { describe, expect, it } from "vitest";

import { ArrayDim } from "./array-dim.ts";
import { DataType } from "./data-type.ts";
import { EnumInfo } from "./enum-info.ts";
import { Member } from "./member.ts";
import { TypeRef } from "./type-ref.ts";

const word = ref("WORD");

function ref(name: string): TypeRef {
  return new TypeRef({ name, guid: undefined, namespace: undefined, pointerDepth: 0, isReference: false });
}

function dataType(arrayDims: ArrayDim[], enumValues: EnumInfo[], members: Member[] = [], extendsType?: TypeRef): DataType {
  return new DataType({
    name: "T_Test",
    guid: undefined,
    namespace: undefined,
    bitSize: 16,
    baseType: undefined,
    extendsType,
    arrayDims,
    members,
    enumValues,
    comment: undefined,
    properties: new Map(),
  });
}

function member(name: string, bitOffset: number | undefined, isStatic = false): Member {
  return new Member({
    name,
    type: word,
    bitSize: 16,
    x64BitSize: undefined,
    bitOffset,
    isStatic,
    arrayDims: [],
    comment: undefined,
    properties: new Map(),
  });
}

function struct(members: Member[], extendsType?: TypeRef): DataType {
  return dataType([], [], members, extendsType);
}

describe("DataType", () => {
  it("is an enum when it has enumerators", () => {
    const enumType = dataType([], [new EnumInfo("Base", 0n, undefined)]);

    expect(enumType.isEnum).toBe(true);
    expect(enumType.isArray).toBe(false);
  });

  it("is an array type when it has dimensions", () => {
    const arrayType = dataType([new ArrayDim(0, 8)], []);

    expect(arrayType.isArray).toBe(true);
    expect(arrayType.isEnum).toBe(false);
  });
});

describe("DataType.isUnion", () => {
  it("is a union when every own member starts at bit 0", () => {
    expect(struct([member("raw", 0), member("low", 0), member("count", undefined, true)]).isUnion).toBe(true);
  });

  it("is no union when a member starts later, even if members overlap", () => {
    expect(struct([member("a", 0), member("b", 8)]).isUnion).toBe(false);
  });

  it("is no union with a single member or a base type", () => {
    expect(struct([member("only", 0)]).isUnion).toBe(false);
    expect(struct([member("a", 0), member("b", 0)], ref("ST_Base")).isUnion).toBe(false);
  });
});
