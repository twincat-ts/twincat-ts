import { parseDataTypes } from "../tmc/parse-data-types.ts";
import { parseSymbols } from "../tmc/parse-symbols.ts";
import { parseTargetPlatform } from "../tmc/parse-target-platform.ts";
import { readXml } from "../tmc/read-xml.ts";
import type { DataType } from "./data-type.ts";
import type { SymbolInstance } from "./symbol-instance.ts";
import type { TypeRef } from "./type-ref.ts";

/** `[bit]` Width of a pointer on the target. */
export type PointerBits = 32 | 64;

/** Target platform names of 64-bit runtimes: x64, and 64-bit ARM. */
const sixtyFourBitTarget = /x64|arm64|aarch64|armv8-a|armv9-a/i;

/** Everything codegen reads from one `.tmc`: its data types and its symbol instances. */
export class Program {
  /** Data types in `.tmc` order, library types included. */
  readonly dataTypes: readonly DataType[];
  /** Symbol instances in `.tmc` order, across every module data area. */
  readonly symbols: readonly SymbolInstance[];
  /** Runtime the PLC project targets, such as `TwinCAT OS (x64-E)`, when the `.tmc` states one. */
  readonly targetPlatform: string | undefined;
  readonly #byName = new Map<string, DataType[]>();

  constructor(dataTypes: readonly DataType[], symbols: readonly SymbolInstance[], targetPlatform?: string) {
    this.dataTypes = dataTypes;
    this.symbols = symbols;
    this.targetPlatform = targetPlatform;
    for (const dataType of dataTypes) {
      const sameName = this.#byName.get(dataType.name) ?? [];
      sameName.push(dataType);
      this.#byName.set(dataType.name, sameName);
    }
  }

  /** The program a `.tmc` document describes; throws when a required element is missing. */
  static fromTmc(source: string): Program {
    const root = readXml(source);
    return new Program(parseDataTypes(root), parseSymbols(root), parseTargetPlatform(root));
  }

  /** `[bit]` Pointer width on the target, or undefined when the `.tmc` states no target platform. */
  get pointerBits(): PointerBits | undefined {
    if (this.targetPlatform === undefined) {
      return undefined;
    }

    return sixtyFourBitTarget.test(this.targetPlatform) ? 64 : 32;
  }

  /** The data type `ref` names (the target, for a pointer or reference), or undefined for a primitive. */
  resolve(ref: TypeRef): DataType | undefined {
    const candidates = this.#byName.get(ref.name) ?? [];
    if (candidates.length <= 1) {
      return candidates[0];
    }

    const byGuid = candidates.find((candidate) => ref.guid !== undefined && candidate.guid === ref.guid);
    return byGuid ?? candidates.find((candidate) => candidate.namespace === ref.namespace);
  }
}
