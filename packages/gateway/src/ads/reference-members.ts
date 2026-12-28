import { formatPath, LayoutKind, parsePath } from "@twincat-ts/protocol";

import { CodecError } from "../codec/base-coders.ts";
import type { LayoutTable } from "../codec/layout-table.ts";
import type { PlcObject, PlcValue, ValueCodec } from "../codec/value-codec.ts";
import { AdsErrorCode, adsErrorCode } from "./raw/ads-error.ts";
import type { RawAds } from "./raw/raw-ads.ts";

/** One step from a value into a nested part: a member name, or a 0-based position in one array dimension. */
type Step = string | number;

/** True when `error` is the ADS error a handle on an unset `REFERENCE TO` answers. */
export function isUnsetReference(error: unknown): boolean {
  return adsErrorCode(error) === AdsErrorCode.unsetReference;
}

/** The `REFERENCE TO` members inside the value at one path, each read through its own handle and put in its place. */
export class ReferenceMembers {
  /** Paths of the reference members, as their handles name them. */
  readonly paths: readonly string[];

  readonly #raw: RawAds;
  readonly #table: LayoutTable;
  readonly #codec: ValueCodec;
  readonly #steps = new Map<string, readonly Step[]>();

  constructor(raw: RawAds, table: LayoutTable, codec: ValueCodec, path: string) {
    this.#raw = raw;
    this.#table = table;
    this.#codec = codec;
    this.paths = codec.referencePaths(path);

    const parentDepth = parsePath(path).length;
    for (const memberPath of this.paths) {
      this.#steps.set(memberPath, this.#stepsTo(memberPath, parentDepth));
    }
  }

  /** [B] Size of the target's bytes a handle on `memberPath` reads. */
  byteSize(memberPath: string): number {
    return this.#table.resolve(memberPath).byteSize;
  }

  /** The target's value, decoded from the bytes a handle on `memberPath` read. */
  decode(memberPath: string, bytes: Uint8Array): PlcValue {
    return this.#codec.decode(memberPath, bytes);
  }

  /** The target's value at `memberPath`, or undefined when the reference is unset. */
  async read(memberPath: string): Promise<PlcValue> {
    let bytes: Uint8Array;
    try {
      bytes = await this.#raw.read(memberPath, this.byteSize(memberPath));
    } catch (error) {
      if (isUnsetReference(error)) {
        return undefined;
      }

      throw error;
    }

    return this.decode(memberPath, bytes);
  }

  /** `value` with every reference member read through its handle, and undefined where a reference is unset. */
  async fill(value: PlcValue): Promise<PlcValue> {
    const reads = this.paths.map(async (memberPath) => [memberPath, await this.read(memberPath)] as const);
    const members = new Map(await Promise.all(reads));
    return this.merge(value, members);
  }

  /** A copy of `value` with each entry of `members`, keyed by member path, put in its member's place. */
  merge(value: PlcValue, members: ReadonlyMap<string, PlcValue>): PlcValue {
    let merged = value;
    for (const [memberPath, memberValue] of members) {
      const steps = this.#steps.get(memberPath);
      if (steps === undefined) {
        throw new CodecError(memberPath, "is not a REFERENCE TO member of this value.");
      }

      merged = withPart(merged, steps, memberValue, memberPath);
    }

    return merged;
  }

  #stepsTo(memberPath: string, parentDepth: number): Step[] {
    const segments = parsePath(memberPath);
    const steps: Step[] = [];
    for (const [offset, segment] of segments.slice(parentDepth).entries()) {
      if (typeof segment === "string") {
        steps.push(segment);
        continue;
      }

      const holderPath = formatPath(segments.slice(0, parentDepth + offset));
      steps.push(...this.#positions(holderPath, segment));
    }

    return steps;
  }

  /** The 0-based positions, one per dimension, of PLC `indices` in the array at `holderPath`. */
  #positions(holderPath: string, indices: readonly number[]): number[] {
    const holder = this.#table.unwrap(this.#table.resolve(holderPath).type, holderPath);
    if (holder.layout?.kind !== LayoutKind.array) {
      throw new CodecError(holderPath, `${holder.name} is not an array.`);
    }

    return holder.layout.dimensions.map((dimension, position) => (indices[position] ?? dimension.lower) - dimension.lower);
  }
}

/** A copy of `value` with `part` at the end of `steps`, copying only the objects and arrays along the way. */
function withPart(value: PlcValue, steps: readonly Step[], part: PlcValue, path: string): PlcValue {
  const [step, ...rest] = steps;
  if (step === undefined) {
    return part;
  }

  if (typeof step === "number") {
    if (!isList(value)) {
      throw new CodecError(path, "the decoded value has no array on the way to this member.");
    }

    const copy = [...value];
    copy[step] = withPart(copy[step], rest, part, path);
    return copy;
  }

  if (!isObject(value)) {
    throw new CodecError(path, "the decoded value has no struct on the way to this member.");
  }

  return { ...value, [step]: withPart(value[step], rest, part, path) };
}

function isList(value: PlcValue): value is readonly PlcValue[] {
  return Array.isArray(value);
}

function isObject(value: PlcValue): value is PlcObject {
  return typeof value === "object" && !isList(value) && !(value instanceof Uint8Array);
}
