import type { ArrayDim } from "./array-dim.ts";
import type { TypeRef } from "./type-ref.ts";

/** One symbol instance from a module data area, such as `MAIN.fbAxis` or `GVL.bReady`. */
export class SymbolInstance {
  /** Full symbol path, such as `MAIN.fbAxis`. */
  readonly name: string;
  /** Element type; for an array symbol, the type of one element. */
  readonly type: TypeRef;
  /** `[bit]` Size of the whole symbol. */
  readonly bitSize: number;
  /** `[bit]` Absolute offset in the PLC process image. */
  readonly bitOffset: number;
  /** Array dimensions, outermost first; empty for a scalar symbol. */
  readonly arrayDims: readonly ArrayDim[];
  /** Trimmed comment, when the symbol has one. */
  readonly comment: string | undefined;
  /** `{attribute}` pragmas by name; a flag-only pragma maps to `true`. */
  readonly properties: ReadonlyMap<string, string | true>;

  constructor(fields: SymbolInstanceFields) {
    this.name = fields.name;
    this.type = fields.type;
    this.bitSize = fields.bitSize;
    this.bitOffset = fields.bitOffset;
    this.arrayDims = fields.arrayDims;
    this.comment = fields.comment;
    this.properties = fields.properties;
  }

  /** Whether the symbol is an array. */
  get isArray(): boolean {
    return this.arrayDims.length > 0;
  }
}

type SymbolInstanceFields = Pick<
  SymbolInstance,
  "name" | "type" | "bitSize" | "bitOffset" | "arrayDims" | "comment" | "properties"
>;
