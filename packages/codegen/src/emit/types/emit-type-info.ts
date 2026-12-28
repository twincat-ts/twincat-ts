import type { DataType } from "../../ir/data-type.ts";
import type { PointerBits } from "../../ir/program.ts";
import type { CodeWriter } from "../code-writer.ts";
import { propertyKey, stringLiteral } from "../identifiers.ts";
import { defaultEnumBase } from "./emit-enum.ts";
import { parseSubrange, primitiveType, type Subrange, TsPrimitive } from "./primitive-map.ts";
import { DeclarationKind, type TypeExpressions, typeInfoExportName } from "./type-expr.ts";

/** Inclusive bounds of a subrange. */
type Bounds = Omit<Subrange, "base">;

/** The base type of one enum, alias or subrange type, and the bounds of a subrange. */
export class TypeInfo {
  /** Base type as the `.tmc` spells it without bounds, such as `BYTE`, `STRING(32)` or `INT`. */
  readonly base: string;
  /** Inclusive bounds of a subrange; undefined for any other type. */
  readonly bounds: Bounds | undefined;
  /** Whether the bounds are 64-bit, so they are written as `bigint`. */
  readonly isBigint: boolean;

  constructor(base: string, bounds?: Bounds, isBigint = false) {
    this.base = base;
    this.bounds = bounds;
    this.isBigint = isBigint;
  }

  /** The info of `dataType`, or undefined when it is not an enum, a scalar alias or an inline subrange. */
  static of(dataType: DataType, expressions: TypeExpressions): TypeInfo | undefined {
    if (dataType.isArray) {
      return undefined;
    }

    switch (expressions.kindOf(dataType)) {
      case DeclarationKind.enum: {
        return new TypeInfo(dataType.baseType?.name ?? defaultEnumBase);
      }
      case DeclarationKind.alias: {
        return aliasInfo(dataType, expressions.pointerBits);
      }
      case DeclarationKind.inline: {
        const isSubrange = parseSubrange(dataType.name) !== undefined;
        return isSubrange ? TypeInfo.spelled(dataType.name, expressions.pointerBits) : undefined;
      }
      default: {
        return undefined;
      }
    }
  }

  /** The info of the type `spelling` names: a subrange's base and bounds, such as `INT (0..100)`, or any other type as its own base. */
  static spelled(spelling: string, pointerBits: PointerBits | undefined): TypeInfo {
    const subrange = parseSubrange(spelling);
    if (subrange === undefined) {
      return new TypeInfo(spelling);
    }

    const isBigint = primitiveType(subrange.base, pointerBits) === TsPrimitive.bigint;
    return new TypeInfo(subrange.base, { min: subrange.min, max: subrange.max }, isBigint);
  }

  /** The info as an object literal, such as `{ base: "INT", min: 0, max: 100 }`. */
  toLiteral(): string {
    const fields = [`base: ${stringLiteral(this.base)}`];
    if (this.bounds !== undefined) {
      fields.push(`min: ${this.#number(this.bounds.min)}`, `max: ${this.#number(this.bounds.max)}`);
    }

    return `{ ${fields.join(", ")} }`;
  }

  #number(value: bigint): string {
    return this.isBigint ? `${String(value)}n` : String(value);
  }
}

/** The info of the alias `dataType`, or undefined when it aliases a pointer or reference. */
function aliasInfo(dataType: DataType, pointerBits: PointerBits | undefined): TypeInfo | undefined {
  const { baseType } = dataType;
  if (baseType === undefined || baseType.isPointer || baseType.isReference) {
    return undefined;
  }

  return TypeInfo.spelled(baseType.name, pointerBits);
}

/**
 * Appends the `typeInfo` export: base type and bounds of every enum, alias and subrange in `dataTypes`, keyed by the PLC type name as `meta.type.name` spells it.
 * A name shared by types whose info differs, or by a type without info, is left out, since `meta.type.name` cannot tell them apart.
 */
export function emitTypeInfo(writer: CodeWriter, dataTypes: readonly DataType[], expressions: TypeExpressions): void {
  const entries = typeInfoEntries(dataTypes, expressions);
  writer.docComment("Base type of every enum and alias, and bounds of every subrange, keyed by the PLC type name in `meta.type.name`.");
  if (entries.length === 0) {
    writer.line(`export const ${typeInfoExportName} = {} as const;`);
    return;
  }

  writer.block(
    `export const ${typeInfoExportName} = {`,
    () => {
      for (const [name, literal] of entries) {
        writer.line(`${propertyKey(name)}: ${literal},`);
      }
    },
    "} as const;",
  );
}

/** Each type name whose types all share one info, with that info as a literal, in order of the names. */
function typeInfoEntries(dataTypes: readonly DataType[], expressions: TypeExpressions): [string, string][] {
  const entries: [string, string][] = [];
  for (const [name, group] of Map.groupBy(dataTypes, (dataType) => dataType.name)) {
    const literalsOfGroup = group.map((dataType) => TypeInfo.of(dataType, expressions)?.toLiteral());
    const literals = new Set(literalsOfGroup);
    const [literal] = literals;
    if (literals.size === 1 && literal !== undefined) {
      entries.push([name, literal]);
    }
  }

  return entries.toSorted(([left], [right]) => compareText(left, right));
}

function compareText(left: string, right: string): number {
  if (left === right) {
    return 0;
  }

  return left < right ? -1 : 1;
}
