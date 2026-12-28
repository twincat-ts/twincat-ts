import type { PointerBits } from "../../ir/program.ts";

/** TypeScript types that PLC primitives map to. */
export const TsPrimitive = {
  boolean: "boolean",
  number: "number",
  bigint: "bigint",
  string: "string",
  /** A pointer-sized integer on a target the `.tmc` does not state. */
  pointerSized: "number | bigint",
} as const;

/** One TypeScript type a PLC primitive maps to. */
export type TsPrimitive = (typeof TsPrimitive)[keyof typeof TsPrimitive];

/** PLC primitive names, in upper case, by the TypeScript type that carries their value. */
const primitives = new Map<string, TsPrimitive>([
  ...names(TsPrimitive.boolean, "BOOL", "BIT"),
  ...names(TsPrimitive.number, "SINT", "INT", "DINT", "USINT", "UINT", "UDINT", "BYTE", "WORD", "DWORD"),
  ...names(TsPrimitive.number, "REAL", "LREAL", "TIME", "TOD", "TIME_OF_DAY", "DATE", "DT", "DATE_AND_TIME", "OTCID"),
  ...names(TsPrimitive.bigint, "LINT", "ULINT", "LWORD", "LTIME", "LDATE", "LDT", "LTOD"),
  ...names(TsPrimitive.bigint, "LTIME_OF_DAY", "LDATE_AND_TIME"),
  ...names(TsPrimitive.string, "STRING"),
]);

/** PLC primitives as wide as a pointer on the target. */
const pointerSized = new Set(["XINT", "UXINT", "XWORD", "PVOID", "__XINT", "__UXINT", "__XWORD"]);

/** PLC primitives the emitter knows but cannot represent. */
const unsupported = new Set(["WSTRING"]);

const lengthSuffix = /^(\w+)\s*\(\s*\d+\s*\)$/;
const subrangeSuffix = /^(\w+)\s*\(\s*(-?\d+)\s*\.\.\s*(-?\d+)\s*\)$/;

/** A subrange type such as `INT (0..100)`. */
export interface Subrange {
  /** Base type as spelled, such as `INT`. */
  readonly base: string;
  /** Inclusive lower bound. */
  readonly min: bigint;
  /** Inclusive upper bound. */
  readonly max: bigint;
}

/**
 * The TypeScript type of the PLC primitive `plcName`, such as `number` for `UDINT`, or undefined when it is not a primitive.
 * `pointerBits` sizes `XINT`, `PVOID` and the like; without it they may be either width.
 */
export function primitiveType(plcName: string, pointerBits?: PointerBits): TsPrimitive | undefined {
  const name = baseName(plcName);
  if (pointerSized.has(name)) {
    return pointerSizedType(pointerBits);
  }

  return primitives.get(name);
}

/** Whether `plcName` is a primitive the emitter cannot represent, such as `WSTRING(80)`. */
export function isUnsupportedPrimitive(plcName: string): boolean {
  return unsupported.has(baseName(plcName));
}

/** The subrange `plcName` spells, such as `INT (0..100)`, or undefined when it spells none. */
export function parseSubrange(plcName: string): Subrange | undefined {
  const [, base, min, max] = subrangeSuffix.exec(plcName.trim()) ?? [];
  if (base === undefined || min === undefined || max === undefined) {
    return undefined;
  }

  return { base, min: BigInt(min), max: BigInt(max) };
}

/** `plcName` in upper case without a string length or subrange, so `STRING(80)` and `INT (0..100)` read as `STRING` and `INT`. */
function baseName(plcName: string): string {
  const name = plcName.trim().toUpperCase();
  const length = lengthSuffix.exec(name)?.[1];
  return length ?? parseSubrange(name)?.base ?? name;
}

function pointerSizedType(pointerBits: PointerBits | undefined): TsPrimitive {
  switch (pointerBits) {
    case 32: {
      return TsPrimitive.number;
    }
    case 64: {
      return TsPrimitive.bigint;
    }
    default: {
      return TsPrimitive.pointerSized;
    }
  }
}

function names(type: TsPrimitive, ...plcNames: string[]): [string, TsPrimitive][] {
  return plcNames.map((plcName) => [plcName, type]);
}
