import { ArrayDim } from "../ir/array-dim.ts";
import { DataType } from "../ir/data-type.ts";
import { EnumInfo } from "../ir/enum-info.ts";
import { Member } from "../ir/member.ts";
import { TypeRef } from "../ir/type-ref.ts";
import { parseProperties } from "./parse-properties.ts";
import { parseInteger, type XmlElement } from "./read-xml.ts";

/** Every `DataTypes/DataType` under the `.tmc` root, in document order. */
export function parseDataTypes(root: XmlElement): DataType[] {
  return root.descendants("DataTypes/DataType").map(parseDataType);
}

/** The type that a `Type`, `BaseType` or `ExtendsType` element names. */
export function readTypeRef(element: XmlElement): TypeRef {
  const pointerTo = element.attribute("PointerTo");
  const pointerDepth = pointerTo === undefined ? 0 : readPointerDepth(pointerTo);
  return new TypeRef({
    name: element.text,
    guid: element.attribute("GUID"),
    namespace: element.attribute("Namespace"),
    pointerDepth,
    isReference: element.attribute("ReferenceTo") === "true",
  });
}

/** The dimensions of `owner`'s `ArrayInfo` children, outermost first; `Level` tells an array of arrays from a multi-dimensional one. */
export function readArrayDims(owner: XmlElement): ArrayDim[] {
  return owner.children("ArrayInfo").map((info) => {
    const level = info.attribute("Level");
    const depth = level === undefined ? 0 : parseInteger(level, "<ArrayInfo Level>");
    return new ArrayDim(info.requireInteger("LBound"), info.requireInteger("Elements"), depth);
  });
}

/** `owner`'s `Comment` with surrounding whitespace trimmed, or undefined when it has none. */
export function readComment(owner: XmlElement): string | undefined {
  const comment = owner.childText("Comment");
  return comment === "" ? undefined : comment;
}

function parseDataType(element: XmlElement): DataType {
  const name = element.requireChild("Name");
  const baseType = element.child("BaseType");
  const extendsType = element.child("ExtendsType");
  return new DataType({
    name: name.text,
    guid: name.attribute("GUID"),
    namespace: name.attribute("Namespace"),
    bitSize: element.childInteger("BitSize"),
    baseType: baseType === undefined ? undefined : readTypeRef(baseType),
    extendsType: extendsType === undefined ? undefined : readTypeRef(extendsType),
    arrayDims: readArrayDims(element),
    members: element.children("SubItem").map(parseMember),
    enumValues: element.children("EnumInfo").map(parseEnumInfo),
    comment: readComment(element),
    properties: parseProperties(element),
  });
}

function parseMember(element: XmlElement): Member {
  const name = element.requireChild("Name");
  const x64BitSize = element.requireChild("BitSize").attribute("X64");
  return new Member({
    name: name.text,
    type: readTypeRef(element.requireChild("Type")),
    bitSize: element.requireInteger("BitSize"),
    x64BitSize: x64BitSize === undefined ? undefined : parseInteger(x64BitSize, "<BitSize X64>"),
    bitOffset: element.childInteger("BitOffs"),
    isStatic: name.attribute("Static") === "true",
    arrayDims: readArrayDims(element),
    comment: readComment(element),
    properties: parseProperties(element),
  });
}

function parseEnumInfo(element: XmlElement): EnumInfo {
  const name = element.requireText("Text");
  const value = element.requireText("Enum");
  if (!/^-?\d+$/.test(value)) {
    throw new Error(`Enumerator ${name} has the value "${value}", which is not an integer.`);
  }

  return new EnumInfo(name, BigInt(value), readComment(element));
}

function readPointerDepth(pointerTo: string): number {
  return pointerTo === "true" ? 1 : parseInteger(pointerTo, "<Type PointerTo>");
}
