import type { Attributes, NodeMeta, TypeMeta } from "@twincat-ts/protocol";

import type { DataType } from "../../ir/data-type.ts";
import type { Member } from "../../ir/member.ts";
import { propertyKey, stringLiteral } from "../identifiers.ts";

/** The comment and pragmas a member or symbol declares on itself. */
export type Declaration = Pick<Member, "comment" | "properties">;

/** `properties` as runtime attributes; a flag-only pragma stays `true`. */
export function attributesOf(properties: ReadonlyMap<string, string | true>): Attributes {
  return Object.fromEntries(properties);
}

/** The metadata of the PLC type `name`, with the comment and pragmas of `dataType` when the `.tmc` defines it. */
export function typeMeta(name: string, dataType: DataType | undefined): TypeMeta {
  return {
    name,
    comment: dataType?.comment,
    attributes: attributesOf(dataType?.properties ?? new Map()),
  };
}

/** Node metadata: the declaring member's comment and pragmas, kept apart from its type's. */
export function nodeMeta(declaration: Declaration | undefined, type: TypeMeta): NodeMeta {
  return {
    comment: declaration?.comment,
    attributes: attributesOf(declaration?.properties ?? new Map()),
    type,
  };
}

/** `meta` as a one-line TypeScript object literal. */
export function metaLiteral(meta: NodeMeta): string {
  const { type } = meta;
  const typeFields = [
    `name: ${stringLiteral(type.name)}`,
    `comment: ${commentLiteral(type.comment)}`,
    `attributes: ${attributesLiteral(type.attributes)}`,
  ];
  const fields = [
    `comment: ${commentLiteral(meta.comment)}`,
    `attributes: ${attributesLiteral(meta.attributes)}`,
    `type: { ${typeFields.join(", ")} }`,
  ];
  return `{ ${fields.join(", ")} }`;
}

function commentLiteral(comment: string | undefined): string {
  return comment === undefined ? "undefined" : stringLiteral(comment);
}

function attributesLiteral(attributes: Attributes): string {
  const entries = Object.entries(attributes).map(([name, value]) => {
    const literal = value === true ? "true" : stringLiteral(value);
    return `${propertyKey(name)}: ${literal}`;
  });
  if (entries.length === 0) {
    return "{}";
  }

  return `{ ${entries.join(", ")} }`;
}
