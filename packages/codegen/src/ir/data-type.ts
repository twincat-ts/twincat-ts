import type { ArrayDim } from "./array-dim.ts";
import type { EnumInfo } from "./enum-info.ts";
import type { Member } from "./member.ts";
import type { TypeRef } from "./type-ref.ts";

/**
 * One `DataType` of a `.tmc`: a struct, function block, program, enum, alias or array type.
 * Library types parse the same way as user types and differ only in `guid` and `namespace`.
 */
export class DataType {
  /** Type name, such as `ST_Axis`. */
  readonly name: string;
  /** Type GUID, when the `.tmc` states one. */
  readonly guid: string | undefined;
  /** Library namespace, such as `Tc2_MC2`, when the type comes from a library. */
  readonly namespace: string | undefined;
  /** `[bit]` Size of one instance; undefined for a program or global variable list. */
  readonly bitSize: number | undefined;
  /** Underlying type of an alias, enum or array type. */
  readonly baseType: TypeRef | undefined;
  /** The type this one `EXTENDS`; its members are not repeated in `members`. */
  readonly extendsType: TypeRef | undefined;
  /** Array dimensions of an array type, outermost first. */
  readonly arrayDims: readonly ArrayDim[];
  /** Own members in declaration order. */
  readonly members: readonly Member[];
  /** Enumerators in declaration order; empty unless the type is an enum. */
  readonly enumValues: readonly EnumInfo[];
  /** Trimmed comment, when the type has one. */
  readonly comment: string | undefined;
  /** `{attribute}` pragmas by name; a flag-only pragma maps to `true`. */
  readonly properties: ReadonlyMap<string, string | true>;

  constructor(fields: DataTypeFields) {
    this.name = fields.name;
    this.guid = fields.guid;
    this.namespace = fields.namespace;
    this.bitSize = fields.bitSize;
    this.baseType = fields.baseType;
    this.extendsType = fields.extendsType;
    this.arrayDims = fields.arrayDims;
    this.members = fields.members;
    this.enumValues = fields.enumValues;
    this.comment = fields.comment;
    this.properties = fields.properties;
  }

  /** Whether the type is an enum. */
  get isEnum(): boolean {
    return this.enumValues.length > 0;
  }

  /** Whether the type is an array type. */
  get isArray(): boolean {
    return this.arrayDims.length > 0;
  }

  /** Whether the type is a `UNION`; the `.tmc` has no flag for one, so it is a type whose own members all start at bit 0. */
  get isUnion(): boolean {
    const placed = this.members.filter((member) => !member.isStatic);
    return this.extendsType === undefined && placed.length > 1 && placed.every((member) => member.bitOffset === 0);
  }
}

type DataTypeFields = Pick<
  DataType,
  | "name"
  | "guid"
  | "namespace"
  | "bitSize"
  | "baseType"
  | "extendsType"
  | "arrayDims"
  | "members"
  | "enumValues"
  | "comment"
  | "properties"
>;
