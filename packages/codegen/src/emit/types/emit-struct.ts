import type { DataType } from "../../ir/data-type.ts";
import type { CodeWriter } from "../code-writer.ts";
import { propertyKey } from "../identifiers.ts";
import type { TypeExpressions } from "./type-expr.ts";

/** Appends `dataType` as an `interface` with one `readonly` member per PLC member, and `extends` for `EXTENDS`. */
export function emitStruct(writer: CodeWriter, dataType: DataType, expressions: TypeExpressions): void {
  const name = expressions.declaredName(dataType);
  const { extendsType } = dataType;
  const base = extendsType === undefined ? undefined : expressions.valueType(extendsType, [], dataType.name);
  const heritage = base === undefined ? "" : ` extends ${base}`;
  writer.docComment(dataType.comment);
  if (dataType.members.length === 0) {
    writer.line(`export interface ${name}${heritage} {}`);
    return;
  }

  writer.block(`export interface ${name}${heritage} {`, () => {
    for (const member of dataType.members) {
      const subject = `${dataType.name}.${member.name}`;
      const type = expressions.valueType(member.type, member.arrayDims, subject);
      writer.docComment(member.comment);
      writer.line(`readonly ${propertyKey(member.name)}: ${type};`);
    }
  });
}
