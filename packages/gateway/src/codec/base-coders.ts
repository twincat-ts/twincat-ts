/** A value one base type decodes to. */
export type BaseValue = boolean | number | bigint;

/** A value that does not fit its PLC type, or a path the layout table cannot resolve. */
export class CodecError extends Error {
  /** The symbol path the value was bound for. */
  readonly path: string;

  constructor(path: string, message: string) {
    super(`${path}: ${message}`);
    this.name = "CodecError";
    this.path = path;
  }
}

/** Reads and writes one base type at a bit offset in a little-endian view. */
export interface BaseCoder {
  /** [bit] Size of the type, or undefined when the target platform sets it. */
  readonly bitSize: number | undefined;

  /** The value stored at `bitOffset`, `bitSize` bits wide. */
  read(view: DataView, bitOffset: number, bitSize: number): BaseValue;

  /** Stores `value` at `bitOffset`; throws a `CodecError` naming `path` when it does not fit. */
  write(view: DataView, bitOffset: number, bitSize: number, value: unknown, path: string): void;
}

/** A `BOOL`: one byte, nonzero for true. */
class BoolCoder implements BaseCoder {
  readonly bitSize = 8;

  read(view: DataView, bitOffset: number): boolean {
    return view.getUint8(bitOffset / 8) !== 0;
  }

  write(view: DataView, bitOffset: number, _bitSize: number, value: unknown, path: string): void {
    if (typeof value !== "boolean") {
      throw new CodecError(path, `expected a boolean, got ${describe(value)}.`);
    }

    view.setUint8(bitOffset / 8, value ? 1 : 0);
  }
}

/** A `BIT`: one bit at its bit offset, sharing its byte with its neighbours. */
class BitCoder implements BaseCoder {
  readonly bitSize = 1;

  read(view: DataView, bitOffset: number): boolean {
    const byte = view.getUint8(Math.floor(bitOffset / 8));
    return ((byte >> bitOffset % 8) & 1) === 1;
  }

  write(view: DataView, bitOffset: number, _bitSize: number, value: unknown, path: string): void {
    if (typeof value !== "boolean") {
      throw new CodecError(path, `expected a boolean, got ${describe(value)}.`);
    }

    const byteOffset = Math.floor(bitOffset / 8);
    const mask = 1 << bitOffset % 8;
    const byte = view.getUint8(byteOffset);
    view.setUint8(byteOffset, value ? byte | mask : byte & ~mask);
  }
}

/** An integer of up to 32 bits, carried as a `number`. */
class IntegerCoder implements BaseCoder {
  readonly bitSize: number;
  readonly #signed: boolean;
  /** Smallest value the type holds. */
  readonly #min: number;
  /** Largest value the type holds. */
  readonly #max: number;

  constructor(bitSize: 8 | 16 | 32, signed: boolean) {
    this.bitSize = bitSize;
    this.#signed = signed;
    this.#min = signed ? -(2 ** (bitSize - 1)) : 0;
    this.#max = signed ? 2 ** (bitSize - 1) - 1 : 2 ** bitSize - 1;
  }

  read(view: DataView, bitOffset: number): number {
    const at = bitOffset / 8;
    switch (this.bitSize) {
      case 8:
        return this.#signed ? view.getInt8(at) : view.getUint8(at);
      case 16:
        return this.#signed ? view.getInt16(at, true) : view.getUint16(at, true);
      default:
        return this.#signed ? view.getInt32(at, true) : view.getUint32(at, true);
    }
  }

  write(view: DataView, bitOffset: number, _bitSize: number, value: unknown, path: string): void {
    if (typeof value !== "number" || !Number.isInteger(value)) {
      throw new CodecError(path, `expected an integer, got ${describe(value)}.`);
    }

    if (value < this.#min || value > this.#max) {
      throw new CodecError(path, `${String(value)} is outside ${String(this.#min)}..${String(this.#max)}.`);
    }

    const at = bitOffset / 8;
    switch (this.bitSize) {
      case 8:
        view.setUint8(at, value & 0xff);
        break;
      case 16:
        view.setUint16(at, value & 0xffff, true);
        break;
      default:
        view.setUint32(at, value >>> 0, true);
    }
  }
}

/** A 64-bit integer, carried as a `bigint`; a safe-integer `number` is accepted on write. */
class BigIntegerCoder implements BaseCoder {
  readonly bitSize = 64;
  readonly #signed: boolean;

  constructor(signed: boolean) {
    this.#signed = signed;
  }

  read(view: DataView, bitOffset: number): bigint {
    const at = bitOffset / 8;
    return this.#signed ? view.getBigInt64(at, true) : view.getBigUint64(at, true);
  }

  write(view: DataView, bitOffset: number, _bitSize: number, value: unknown, path: string): void {
    const integer = toBigInt(value, path);
    const wrapped = this.#signed ? BigInt.asIntN(64, integer) : BigInt.asUintN(64, integer);
    if (wrapped !== integer) {
      const range = this.#signed ? "the signed 64-bit range" : "the unsigned 64-bit range";
      throw new CodecError(path, `${String(integer)} is outside ${range}.`);
    }

    view.setBigUint64(bitOffset / 8, BigInt.asUintN(64, integer), true);
  }
}

/** A `REAL` or `LREAL`. */
class FloatCoder implements BaseCoder {
  readonly bitSize: number;

  constructor(bitSize: 32 | 64) {
    this.bitSize = bitSize;
  }

  read(view: DataView, bitOffset: number): number {
    const at = bitOffset / 8;
    return this.bitSize === 32 ? view.getFloat32(at, true) : view.getFloat64(at, true);
  }

  write(view: DataView, bitOffset: number, _bitSize: number, value: unknown, path: string): void {
    if (typeof value !== "number") {
      throw new CodecError(path, `expected a number, got ${describe(value)}.`);
    }

    const at = bitOffset / 8;
    if (this.bitSize === 64) {
      view.setFloat64(at, value, true);
      return;
    }

    if (Number.isFinite(value) && !Number.isFinite(Math.fround(value))) {
      throw new CodecError(path, `${String(value)} is outside the REAL range.`);
    }

    view.setFloat32(at, value, true);
  }
}

/** An integer whose width the target platform sets: a `number` at 32 bits, a `bigint` at 64. */
class PlatformIntegerCoder implements BaseCoder {
  readonly bitSize = undefined;
  readonly #narrow: IntegerCoder;
  readonly #wide: BigIntegerCoder;

  constructor(signed: boolean) {
    this.#narrow = new IntegerCoder(32, signed);
    this.#wide = new BigIntegerCoder(signed);
  }

  read(view: DataView, bitOffset: number, bitSize: number): BaseValue {
    return this.#coder(bitSize).read(view, bitOffset);
  }

  write(view: DataView, bitOffset: number, bitSize: number, value: unknown, path: string): void {
    this.#coder(bitSize).write(view, bitOffset, bitSize, value, path);
  }

  #coder(bitSize: number): IntegerCoder | BigIntegerCoder {
    if (bitSize === 32) {
      return this.#narrow;
    }

    if (bitSize === 64) {
      return this.#wide;
    }

    throw new Error(`A platform integer is 32 or 64 bits wide, not ${String(bitSize)}.`);
  }
}

const sint = new IntegerCoder(8, true);
const usint = new IntegerCoder(8, false);
const int = new IntegerCoder(16, true);
const uint = new IntegerCoder(16, false);
const dint = new IntegerCoder(32, true);
const udint = new IntegerCoder(32, false);
const lint = new BigIntegerCoder(true);
const ulint = new BigIntegerCoder(false);
const signedPlatform = new PlatformIntegerCoder(true);
const unsignedPlatform = new PlatformIntegerCoder(false);

/** The coder for an unsigned address, as a `POINTER TO` stores it. */
export const addressCoder: BaseCoder = unsignedPlatform;

/** One coder per PLC base type, keyed by every spelling the `.tmc` uses. */
export const baseCoders: ReadonlyMap<string, BaseCoder> = new Map<string, BaseCoder>([
  ["BOOL", new BoolCoder()],
  ["BIT", new BitCoder()],
  ["SINT", sint],
  ["USINT", usint],
  ["BYTE", usint],
  ["INT", int],
  ["UINT", uint],
  ["WORD", uint],
  ["DINT", dint],
  ["UDINT", udint],
  ["DWORD", udint],
  ["LINT", lint],
  ["ULINT", ulint],
  ["LWORD", ulint],
  ["REAL", new FloatCoder(32)],
  ["LREAL", new FloatCoder(64)],
  ["TIME", udint],
  ["TOD", udint],
  ["TIME_OF_DAY", udint],
  ["DATE", udint],
  ["DT", udint],
  ["DATE_AND_TIME", udint],
  ["LTIME", ulint],
  ["LDATE", ulint],
  ["LDT", ulint],
  ["LDATE_AND_TIME", ulint],
  ["LTOD", ulint],
  ["LTIME_OF_DAY", ulint],
  ["OTCID", udint],
  ["XINT", signedPlatform],
  ["UXINT", unsignedPlatform],
  ["XWORD", unsignedPlatform],
  ["PVOID", unsignedPlatform],
]);

/** A short description of `value` for an error message. */
export function describe(value: unknown): string {
  if (typeof value === "string") {
    return `the string "${value}"`;
  }

  if (typeof value === "number" || typeof value === "bigint" || typeof value === "boolean") {
    return `${typeof value} ${String(value)}`;
  }

  if (value === null || value === undefined) {
    return String(value);
  }

  if (Array.isArray(value)) {
    return `an array of ${String(value.length)}`;
  }

  return value instanceof Uint8Array ? `a Uint8Array of ${String(value.length)}` : `an ${typeof value}`;
}

function toBigInt(value: unknown, path: string): bigint {
  if (typeof value === "bigint") {
    return value;
  }

  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return BigInt(value);
  }

  throw new CodecError(path, `expected a bigint, got ${describe(value)}.`);
}
