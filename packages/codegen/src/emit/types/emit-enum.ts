import type { DataType } from "../../ir/data-type.ts";
import type { CodeWriter } from "../code-writer.ts";
import { propertyKey } from "../identifiers.ts";
import { primitiveType, TsPrimitive } from "./primitive-map.ts";
import type { TypeExpressions } from "./type-expr.ts";

/** Base type of an enum that states none. */
export const defaultEnumBase = "INT";

/** Appends `dataType` as an `as const` object of its enumerators plus a type of the same name for the union of their values. */
export function emitEnum(writer: CodeWriter, dataType: DataType, expressions: TypeExpressions): void {
  const name = expressions.declaredName(dataType);
  const baseName = dataType.baseType?.name ?? defaultEnumBase;
  const isBigint = primitiveType(baseName, expressions.pointerBits) === TsPrimitive.bigint;
  writer.docComment(dataType.comment);
  writer.block(
    `export const ${name} = {`,
    () => {
      for (const enumerator of dataType.enumValues) {
        const value = isBigint ? `${String(enumerator.value)}n` : String(enumerator.value);
        writer.docComment(enumerator.comment);
        writer.line(`${propertyKey(enumerator.name)}: ${value},`);
      }
    },
    "} as const;",
  );
  writer.docComment(dataType.comment);
  writer.line(`export type ${name} = (typeof ${name})[keyof typeof ${name}];`);
}
