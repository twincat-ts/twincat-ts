import type { TypeTable } from "../shared/type-table.ts";
import { EnumBaseRange } from "./enum-base-range.ts";

/** An enum value as the tree carries it: `bigint` on a 64-bit base, `number` otherwise. */
export type EnumValue = number | bigint;

/** A generated enum object: each member's value by its name. */
export type EnumMembers = Readonly<Record<string, EnumValue>>;

/** One declared member of an enum. */
export interface EnumMember {
  readonly name: string;
  readonly value: EnumValue;
}

/** A PLC enum: its declared members, and its base type once codegen supplies it. */
export class EnumType {
  /** The PLC type name, such as `E_Color`. */
  readonly name: string;
  /** The members in declaration order. */
  readonly members: readonly EnumMember[];
  /** The base type name, such as `BYTE`, or `undefined` when codegen supplies none. */
  readonly base: string | undefined;
  /** The base type's bounds, or `undefined` when the base is unknown. */
  readonly range: EnumBaseRange | undefined;
  /** Whether values travel as `bigint`. */
  readonly wide: boolean;

  constructor(name: string, members: EnumMembers, types: TypeTable) {
    this.name = name;
    this.members = Object.entries(members).map(([member, value]) => ({ name: member, value }));
    this.base = types.baseOf(name);
    this.range = this.base === undefined ? undefined : EnumBaseRange.of(this.base);
    this.wide = this.range?.wide ?? typeof this.members[0]?.value === "bigint";
  }

  /** The type as the row labels it: `E_Color : INT`, or `E_Color` while the base is unknown. */
  get label(): string {
    return this.base === undefined ? this.name : `${this.name} : ${this.base}`;
  }

  /** The declared member that holds `value`, or `undefined` for an undeclared value. */
  memberOf(value: EnumValue): EnumMember | undefined {
    return this.members.find((member) => member.value === value);
  }

  /** The declared member called `name`, in any case as the PLC reads names, or `undefined` when there is none. */
  memberNamed(name: string): EnumMember | undefined {
    return this.members.find((member) => member.name.toLowerCase() === name.toLowerCase());
  }

  /** `value` as the tree carries it for this enum: `bigint` when wide, `number` otherwise. */
  carried(value: bigint): EnumValue {
    return this.wide ? value : Number(value);
  }
}
