import type { DataType } from "../../ir/data-type.ts";
import type { CodeWriter } from "../code-writer.ts";
import type { TypeExpressions } from "./type-expr.ts";

/** Appends `dataType` as a `type` alias: of its base or array type, or of `Opaque` when the emitter cannot represent it. */
export function emitAlias(writer: CodeWriter, dataType: DataType, expressions: TypeExpressions): void {
  const name = expressions.declaredName(dataType);
  const target = expressions.aliasTarget(dataType);
  writer.docComment(dataType.comment);
  writer.line(`export type ${name} = ${target};`);
}
