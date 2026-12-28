import { time32TypeOf } from "../int64-time/time32-type.ts";
import type { TypeDetail, TypeTable } from "../shared/type-table.ts";

/** How a tree leaf's values read, write and display. */
export const LeafFamily = {
  boolean: "boolean",
  /** A `number` with an integer range. */
  integer: "integer",
  /** A `bigint` with an integer range. */
  bigInteger: "bigInteger",
  float: "float",
  text: "text",
  enumeration: "enumeration",
  /** A `POINTER TO`, shown as its address. */
  address: "address",
  /** A `REFERENCE TO`, shown as the value it refers to. */
  reference: "reference",
  /** A type the rules cannot name, shown by its JavaScript value. */
  other: "other",
} as const;

/** One of the `LeafFamily` values. */
export type LeafFamily = (typeof LeafFamily)[keyof typeof LeafFamily];

/** An inclusive integer range. */
export interface LeafRange {
  readonly min: bigint;
  readonly max: bigint;
}

/** The ranges of the 32-bit-or-narrower integer types, which arrive as `number`. */
const integerRanges: Readonly<Record<string, LeafRange>> = {
  SINT: range(-128n, 127n),
  USINT: range(0n, 255n),
  BYTE: range(0n, 255n),
  INT: range(-32768n, 32767n),
  UINT: range(0n, 65535n),
  WORD: range(0n, 65535n),
  DINT: range(-2147483648n, 2147483647n),
  UDINT: range(0n, 4294967295n),
  DWORD: range(0n, 4294967295n),
};

/** The ranges of the 64-bit integer types, which arrive as `bigint`. */
const bigIntegerRanges: Readonly<Record<string, LeafRange>> = {
  LINT: range(-(2n ** 63n), 2n ** 63n - 1n),
  ULINT: range(0n, 2n ** 64n - 1n),
  LWORD: range(0n, 2n ** 64n - 1n),
  LTIME: range(0n, 2n ** 64n - 1n),
  LDATE: range(0n, 2n ** 64n - 1n),
  LDT: range(0n, 2n ** 64n - 1n),
  LTOD: range(0n, 2n ** 64n - 1n),
};

/** The largest integer a `number` holds exactly. */
const maxSafe = BigInt(Number.MAX_SAFE_INTEGER);

/** The length a bare `STRING` holds. */
const defaultStringLength = 80;

const pointerPrefix = "POINTER TO ";
const referencePrefix = "REFERENCE TO ";
const stringPattern = /^W?STRING(?:\((\d+)\))?$/;

/** A leaf's PLC type as the tree needs it: its family, range or length, and enum members, from its type name. */
export class LeafType {
  /** The declared type name, such as `T_Speed` or `POINTER TO UDINT`. */
  readonly name: string;
  readonly family: LeafFamily;
  /** The values an integer, 64-bit or enum leaf takes. */
  readonly range: LeafRange | undefined;
  /** The characters a `STRING(n)` holds. */
  readonly maxLength: number | undefined;
  /** Enum member values by member name, from the generated enum object. */
  readonly members: ReadonlyMap<string, number | bigint>;
  /** The type a `REFERENCE TO` refers to. */
  readonly referenced: LeafType | undefined;

  constructor(name: string, family: LeafFamily, extra: Partial<LeafExtra> = {}) {
    this.name = name;
    this.family = family;
    this.range = extra.range;
    this.maxLength = extra.maxLength;
    this.members = extra.members ?? new Map();
    this.referenced = extra.referenced;
  }

  /** The type `name` stands for, resolving aliases, subranges and enums through `types`. */
  static of(name: string, types: TypeTable): LeafType {
    if (name.startsWith(pointerPrefix)) {
      return new LeafType(name, LeafFamily.address);
    }

    if (name.startsWith(referencePrefix)) {
      const referenced = LeafType.of(name.slice(referencePrefix.length), types);
      return new LeafType(name, LeafFamily.reference, { referenced });
    }

    const detail = types.detail(name);
    if (detail === undefined) {
      return elementary(name);
    }

    const base = LeafType.of(detail.base, types);
    const members = types.enumMembers(name);
    if (members !== undefined) {
      return new LeafType(name, LeafFamily.enumeration, { range: base.range, members });
    }

    const bounded = detail.min === undefined || detail.max === undefined ? base.range : boundsOf(detail);
    return new LeafType(name, base.family, { range: bounded, maxLength: base.maxLength });
  }

  /** Whether a row offers writes of this type; addresses and references are read-only. */
  get writable(): boolean {
    const readOnly: readonly LeafFamily[] = [LeafFamily.address, LeafFamily.reference, LeafFamily.other];
    return !readOnly.includes(this.family);
  }

  /** Whether values of this type arrive as `bigint`, as 64-bit integers and enums on a 64-bit base do. */
  get holdsBigint(): boolean {
    if (this.family === LeafFamily.bigInteger) {
      return true;
    }

    const bounds = this.range;
    return bounds !== undefined && (bounds.max > maxSafe || bounds.min < -maxSafe);
  }
}

/** The optional details of a `LeafType`. */
interface LeafExtra {
  readonly range: LeafRange | undefined;
  readonly maxLength: number | undefined;
  readonly members: ReadonlyMap<string, number | bigint>;
  readonly referenced: LeafType | undefined;
}

/** The type of an IEC elementary type name, or `other` for a name the rules do not know. */
function elementary(name: string): LeafType {
  if (name === "BOOL" || name === "BIT") {
    return new LeafType(name, LeafFamily.boolean);
  }

  if (name === "REAL" || name === "LREAL") {
    return new LeafType(name, LeafFamily.float);
  }

  const integer = integerRanges[name] ?? time32TypeOf(name)?.range;
  if (integer !== undefined) {
    return new LeafType(name, LeafFamily.integer, { range: integer });
  }

  const bigInteger = bigIntegerRanges[name];
  if (bigInteger !== undefined) {
    return new LeafType(name, LeafFamily.bigInteger, { range: bigInteger });
  }

  const text = stringPattern.exec(name);
  if (text !== null) {
    const maxLength = text[1] === undefined ? defaultStringLength : Number(text[1]);
    return new LeafType(name, LeafFamily.text, { maxLength });
  }

  return new LeafType(name, LeafFamily.other);
}

function boundsOf(detail: TypeDetail): LeafRange {
  return range(BigInt(detail.min ?? 0), BigInt(detail.max ?? 0));
}

function range(min: bigint, max: bigint): LeafRange {
  return { min, max };
}
