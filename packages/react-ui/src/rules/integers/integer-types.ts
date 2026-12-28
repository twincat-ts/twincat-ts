import type { TypeTable } from "../shared/type-table.ts";
import { IntegerRange } from "./integer-range.ts";

/** How many alias hops a type name may take to reach an elementary type before it counts as unresolved. */
const maxAliasDepth = 8;

/** The IEC elementary integer types and bit strings, keyed by their PLC type names. */
export const IntegerTypes = {
  SINT: IntegerRange.signedOf("SINT", 8),
  INT: IntegerRange.signedOf("INT", 16),
  DINT: IntegerRange.signedOf("DINT", 32),
  LINT: IntegerRange.signedOf("LINT", 64),
  USINT: IntegerRange.unsignedOf("USINT", 8),
  UINT: IntegerRange.unsignedOf("UINT", 16),
  UDINT: IntegerRange.unsignedOf("UDINT", 32),
  ULINT: IntegerRange.unsignedOf("ULINT", 64),
  BYTE: IntegerRange.unsignedOf("BYTE", 8),
  WORD: IntegerRange.unsignedOf("WORD", 16),
  DWORD: IntegerRange.unsignedOf("DWORD", 32),
  LWORD: IntegerRange.unsignedOf("LWORD", 64),
} as const;

const elementary: Readonly<Partial<Record<string, IntegerRange>>> = IntegerTypes;

/** The range of the integer type `typeName` names, following aliases and subrange bounds; `undefined` for any other type. */
export function integerRangeOf(typeName: string, types: TypeTable): IntegerRange | undefined {
  return resolve(typeName, typeName, types, 0);
}

/** The range `typeName` resolves to, reported under the row's own type name `shownName`. */
function resolve(typeName: string, shownName: string, types: TypeTable, depth: number): IntegerRange | undefined {
  const own = elementary[typeName];
  if (own !== undefined) {
    return typeName === shownName ? own : own.renamed(shownName);
  }

  const detail = types.detail(typeName);
  if (detail === undefined || depth >= maxAliasDepth) {
    return undefined;
  }

  const base = resolve(detail.base, shownName, types, depth + 1);
  if (base === undefined || detail.min === undefined || detail.max === undefined) {
    return base;
  }

  return base.limited(shownName, BigInt(detail.min), BigInt(detail.max));
}
