import type { ArrayDim } from "./array-dim.ts";
import type { TypeRef } from "./type-ref.ts";

/** One member (`SubItem`) of a struct, function block, program or global variable list. */
export class Member {
  /** Member name, such as `fSpeed`. */
  readonly name: string;
  /** Element type; for an array member, the type of one element. */
  readonly type: TypeRef;
  /** `[bit]` Size of the whole member, every array element included. */
  readonly bitSize: number;
  /** `[bit]` Size on an x64 target, when the `.tmc` states one that differs from `bitSize`. */
  readonly x64BitSize: number | undefined;
  /** `[bit]` Offset from the start of the owning type; undefined for a static member. */
  readonly bitOffset: number | undefined;
  /** Whether the member is static, so it has no offset inside an instance. */
  readonly isStatic: boolean;
  /** Array dimensions, outermost first; empty for a scalar member. */
  readonly arrayDims: readonly ArrayDim[];
  /** Trimmed comment, when the member has one. */
  readonly comment: string | undefined;
  /** `{attribute}` pragmas by name; a flag-only pragma maps to `true`. */
  readonly properties: ReadonlyMap<string, string | true>;

  constructor(fields: MemberFields) {
    this.name = fields.name;
    this.type = fields.type;
    this.bitSize = fields.bitSize;
    this.x64BitSize = fields.x64BitSize;
    this.bitOffset = fields.bitOffset;
    this.isStatic = fields.isStatic;
    this.arrayDims = fields.arrayDims;
    this.comment = fields.comment;
    this.properties = fields.properties;
  }

  /** Whether the member is an array. */
  get isArray(): boolean {
    return this.arrayDims.length > 0;
  }
}

type MemberFields = Pick<
  Member,
  | "name"
  | "type"
  | "bitSize"
  | "x64BitSize"
  | "bitOffset"
  | "isStatic"
  | "arrayDims"
  | "comment"
  | "properties"
>;
