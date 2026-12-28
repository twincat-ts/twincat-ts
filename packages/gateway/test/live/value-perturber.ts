import { LayoutKind, type ArrayLayout, type ProgramLayout, type UnionLayout } from "@twincat-ts/protocol";

import { LayoutTable, type PlacedType } from "../../src/codec/layout-table.ts";

/** [ms] One day, the resolution of a `DATE`. */
const DAY_MS = 86_400_000;

/** Nanoseconds in one day, the resolution of an `LDATE`. */
const dayNanoseconds = 86_400_000_000_000n;

/** The values one integer type holds, and the step a changed value moves by. */
class IntegerRange {
  readonly min: bigint;
  readonly max: bigint;
  readonly step: bigint;

  constructor(min: bigint, max: bigint, step = 1n) {
    this.min = min;
    this.max = max;
    this.step = step;
  }

  /** The range of a signed or unsigned integer `bits` wide. */
  static of(bits: bigint, signed: boolean, step = 1n): IntegerRange {
    if (signed) {
      return new IntegerRange(-(1n << (bits - 1n)), (1n << (bits - 1n)) - 1n, step);
    }

    return new IntegerRange(0n, (1n << bits) - 1n, step);
  }

  /** This range narrowed to the subrange `typeName` declares, such as `USINT (1..6)`; itself when it declares none. */
  narrowedBy(typeName: string): IntegerRange {
    const bounds = /\((-?\d+)\.\.(-?\d+)\)$/.exec(typeName);
    if (bounds?.[1] === undefined || bounds[2] === undefined) {
      return this;
    }

    return new IntegerRange(BigInt(bounds[1]), BigInt(bounds[2]), this.step);
  }

  /** A value of the range other than `value`, one step up or, at the top, one step down. */
  changed(value: number | bigint): number | bigint {
    const current = BigInt(value);
    const next = current + this.step <= this.max ? current + this.step : current - this.step;
    return typeof value === "number" ? Number(next) : next;
  }
}

/** The range of each integer base type, as the codec reads it. */
const integerRanges: ReadonlyMap<string, IntegerRange> = new Map([
  ["SINT", IntegerRange.of(8n, true)],
  ["USINT", IntegerRange.of(8n, false)],
  ["BYTE", IntegerRange.of(8n, false)],
  ["INT", IntegerRange.of(16n, true)],
  ["UINT", IntegerRange.of(16n, false)],
  ["WORD", IntegerRange.of(16n, false)],
  ["DINT", IntegerRange.of(32n, true)],
  ["UDINT", IntegerRange.of(32n, false)],
  ["DWORD", IntegerRange.of(32n, false)],
  ["TIME", IntegerRange.of(32n, false)],
  ["TOD", new IntegerRange(0n, BigInt(DAY_MS - 1))],
  ["DATE", IntegerRange.of(32n, false, BigInt(DAY_MS / 1000))],
  ["DT", IntegerRange.of(32n, false)],
  ["LINT", IntegerRange.of(64n, true)],
  ["ULINT", IntegerRange.of(64n, false)],
  ["LWORD", IntegerRange.of(64n, false)],
  ["LTIME", IntegerRange.of(64n, false)],
  ["LTOD", new IntegerRange(0n, dayNanoseconds - 1n)],
  ["LDATE", IntegerRange.of(64n, false, dayNanoseconds)],
  ["LDT", IntegerRange.of(64n, false)],
]);

/**
 * Changes every leaf of a decoded value into another value its PLC type holds, so a write of it shows up as a change.
 * Pointers and opaque bytes stay as they are; a union changes only the member a write encodes.
 */
export class ValuePerturber {
  readonly #table: LayoutTable;

  constructor(layout: ProgramLayout) {
    this.#table = new LayoutTable(layout);
  }

  /** A value of the type at `path` that differs from `value` in every leaf it can change. */
  changed(path: string, value: unknown): unknown {
    return this.#change(this.#table.resolve(path).type, value, path);
  }

  #change(placed: PlacedType, value: unknown, path: string): unknown {
    const names = [placed.name];
    let type = placed;
    while (type.layout?.kind === LayoutKind.alias) {
      type = this.#table.type(type.layout.baseType, type.bitSize, path);
      names.push(type.name);
    }

    if (type.layout === undefined) {
      return this.#changeBase(type.name, names, value);
    }

    const layout = type.layout;
    switch (layout.kind) {
      case LayoutKind.struct: {
        const members = layout.members.map((member) => {
          const memberType = this.#table.type(member.type, member.bitSize, path);
          return [member.name, this.#change(memberType, field(value, member.name), path)] as const;
        });
        return Object.fromEntries(members);
      }
      case LayoutKind.union: {
        return this.#changeUnion(layout, value, path);
      }
      case LayoutKind.array: {
        return this.#changeArray(layout, value, layout.dimensions.length, path);
      }
      case LayoutKind.string: {
        return changedString(String(value), layout.length);
      }
      default: {
        return value;
      }
    }
  }

  #changeBase(baseName: string, names: readonly string[], value: unknown): unknown {
    if (typeof value === "boolean") {
      return !value;
    }

    if (baseName === "REAL") {
      return Math.fround(Number(value) + 1);
    }

    if (baseName === "LREAL") {
      return Number(value) + 1;
    }

    const baseRange = integerRanges.get(baseName);
    if (baseRange === undefined || (typeof value !== "number" && typeof value !== "bigint")) {
      return value;
    }

    const range = names.reduce((narrowed, name) => narrowed.narrowedBy(name), baseRange);
    return range.changed(value);
  }

  /** `value` with only the member a union write encodes changed: the largest, the first declared on a tie. */
  #changeUnion(layout: UnionLayout, value: unknown, path: string): unknown {
    const written = layout.members.reduce((largest, member) => (member.bitSize > largest.bitSize ? member : largest));
    const writtenType = this.#table.type(written.type, written.bitSize, path);
    const changed = this.#change(writtenType, field(value, written.name), path);
    return { ...(value as object), [written.name]: changed };
  }

  /** `value`, `depth` levels of nested arrays, with every element changed. */
  #changeArray(layout: ArrayLayout, value: unknown, depth: number, path: string): unknown {
    const elements = Array.isArray(value) ? (value as unknown[]) : [];
    if (depth > 1) {
      return elements.map((inner) => this.#changeArray(layout, inner, depth - 1, path));
    }

    const elementType = this.#table.type(layout.elementType, layout.elementBitSize, path);
    return elements.map((element) => this.#change(elementType, element, path));
  }
}

function field(value: unknown, name: string): unknown {
  return typeof value === "object" && value !== null ? Reflect.get(value, name) : undefined;
}

/** `text` with one more character, or with its first one replaced when it is already `length` long. */
function changedString(text: string, length: number): string {
  if (text.length < length) {
    return `${text}x`;
  }

  const first = text.startsWith("x") ? "y" : "x";
  return `${first}${text.slice(1)}`;
}
