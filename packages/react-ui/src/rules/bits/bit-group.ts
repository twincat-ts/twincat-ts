import type { LiveNode } from "../shared/live-node.ts";

/** The PLC type names a bit cell shows: a packed `BIT` and a byte-wide `BOOL`. */
export const BitType = {
  bit: "BIT",
  bool: "BOOL",
} as const;

/** One of the `BitType` values. */
export type BitType = (typeof BitType)[keyof typeof BitType];

/** A struct node as bit groups are found in: its value and its member nodes in declaration order. */
export interface BitSource extends LiveNode<object> {
  readonly members: readonly LiveNode<unknown>[];
}

/** One cell of a bit group: the member name and the node it writes. */
export class BitMember {
  /** The member name in the PLC's declared casing, such as `Bit3`. */
  readonly name: string;
  readonly node: LiveNode<boolean>;

  constructor(name: string, node: LiveNode<boolean>) {
    this.name = name;
    this.node = node;
  }
}

/** A run of adjacent `BIT` or `BOOL` members shown as one row of cells; `S` is the value its whole-group writes send. */
export abstract class BitGroup<S> {
  /** The node the row reads and the whole-group writes go to. */
  readonly source: LiveNode<S>;
  /** The cells in declaration order. */
  readonly members: readonly BitMember[];
  readonly type: BitType;

  constructor(source: LiveNode<S>, members: readonly BitMember[], type: BitType) {
    this.source = source;
    this.members = members;
    this.type = type;
  }

  /** Each run of adjacent `BIT` or `BOOL` members of `struct`; a run of one member reads and writes that member alone. */
  static runsIn(struct: BitSource): BitGroup<unknown>[] {
    const runs: { type: BitType; members: BitMember[] }[] = [];
    let previous: BitType | undefined;
    for (const node of struct.members) {
      const type = bitTypeOf(node);
      if (type === undefined || !holdsBoolean(node)) {
        previous = undefined;
        continue;
      }

      const member = new BitMember(memberName(struct.path, node.path), node);
      const last = runs.at(-1);
      if (last !== undefined && previous === type) {
        last.members.push(member);
      } else {
        runs.push({ type, members: [member] });
      }

      previous = type;
    }

    return runs.map(({ type, members }) => groupOf(struct, members, type));
  }

  /** The cells' values in `value`, in declaration order. */
  abstract bitsOf(value: S): readonly boolean[];

  /** `value` with the cells set to `bits`, everything else kept. */
  abstract withBits(value: S, bits: readonly boolean[]): S;

  /** The path the row shows, such as `TestGlobals.TestBits.Bit0 … Bit9`. */
  get label(): string {
    const first = this.members[0];
    const last = this.members.at(-1);
    if (first === undefined || last === undefined || first === last) {
      return first?.node.path ?? this.source.path;
    }

    return `${first.node.path} … ${last.name}`;
  }

  /** The type column's text, such as `10 × BIT`, or the type name of a single cell. */
  get typeLabel(): string {
    return this.members.length === 1 ? this.type : `${String(this.members.length)} × ${this.type}`;
  }

  /** `value` with exactly one TRUE, one position after the first TRUE cell, wrapping; the first cell when none is TRUE. */
  walkNext(value: S): S {
    const bits = this.bitsOf(value);
    const current = bits.indexOf(true);
    const next = (current + 1) % this.members.length;
    const walked = this.members.map((_, index) => index === next);
    return this.withBits(value, walked);
  }

  /** `value` with every cell FALSE. */
  allFalse(value: S): S {
    const cleared = this.members.map(() => false);
    return this.withBits(value, cleared);
  }

  /** The cells `value` holds TRUE, such as `Bit3 TRUE, rest FALSE`, naming a whole-group write in flight. */
  describe(value: S): string {
    const bits = this.bitsOf(value);
    const set = this.members.filter((_, index) => bits[index] === true).map((member) => member.name);
    if (set.length === 0) {
      return "all FALSE";
    }

    if (set.length === this.members.length) {
      return "all TRUE";
    }

    return `${set.join(", ")} TRUE, rest FALSE`;
  }
}

/** Several adjacent members, written together as their struct with the other members kept at their live values. */
export class MemberRun extends BitGroup<object> {
  bitsOf(value: object): readonly boolean[] {
    const fields = new Map<string, unknown>(Object.entries(value));
    return this.members.map((member) => fields.get(member.name) === true);
  }

  withBits(value: object, bits: readonly boolean[]): object {
    const cells = this.members.map((member, index) => [member.name, bits[index] ?? false] as const);
    return { ...value, ...Object.fromEntries(cells) };
  }
}

/** A single member, read and written by its own path. */
export class LoneBit extends BitGroup<boolean> {
  constructor(member: BitMember, type: BitType) {
    super(member.node, [member], type);
  }

  bitsOf(value: boolean): readonly boolean[] {
    return [value];
  }

  withBits(_value: boolean, bits: readonly boolean[]): boolean {
    return bits[0] ?? false;
  }
}

function groupOf(struct: BitSource, members: readonly BitMember[], type: BitType): BitGroup<unknown> {
  const only = members.length === 1 ? members[0] : undefined;
  return only === undefined ? new MemberRun(struct, members, type) : new LoneBit(only, type);
}

function bitTypeOf(node: LiveNode<unknown>): BitType | undefined {
  const name = node.meta.type.name;
  return Object.values(BitType).find((type) => type === name);
}

/** Whether `node` is a `BIT` or `BOOL` member, whose values the tree types as `boolean`. */
function holdsBoolean(node: LiveNode<unknown>): node is LiveNode<boolean> {
  return bitTypeOf(node) !== undefined;
}

/** The last segment of `path` below `parent`, such as `Bit3`. */
function memberName(parent: string, path: string): string {
  return path.slice(parent.length + 1);
}
