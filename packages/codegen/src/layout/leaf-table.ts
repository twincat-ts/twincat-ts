import { findOverlaps, type Overlap } from "./overlaps.ts";

/** The union instance a leaf sits in, and the member of that union it belongs to. */
export interface UnionBranch {
  /** Path of the union instance, such as `GVL.u`. */
  readonly union: string;
  /** Name of the union member the leaf sits under. */
  readonly member: string;
}

/** One scalar placement in the PLC process image: a primitive, enum, pointer, reference or opaque value. */
export class Leaf {
  /** Symbol path in the PLC's own casing and indices, such as `GVL.m[1,2].x`. */
  readonly path: string;
  /** `[bit]` Absolute offset in the PLC process image. */
  readonly bitOffset: number;
  /** `[bit]` Size of the value. */
  readonly bitSize: number;
  /** Type name as the `.tmc` spells it, with `POINTER TO` or `REFERENCE TO` in front when it applies. */
  readonly type: string;
  /** Every union the leaf sits in, outermost first. */
  readonly unionBranches: readonly UnionBranch[];

  constructor(fields: LeafFields) {
    this.path = fields.path;
    this.bitOffset = fields.bitOffset;
    this.bitSize = fields.bitSize;
    this.type = fields.type;
    this.unionBranches = fields.unionBranches;
  }

  /** `[bit]` Offset one past the last bit of the value. */
  get bitEnd(): number {
    return this.bitOffset + this.bitSize;
  }

  /** Whether the two leaves sit in different members of one union, so they may share bits. */
  sharesUnionWith(other: Leaf): boolean {
    return this.unionBranches.some((mine) => {
      return other.unionBranches.some((theirs) => theirs.union === mine.union && theirs.member !== mine.member);
    });
  }

  /** Whether `other` places the same type at the same bits. */
  sameLayout(other: Leaf): boolean {
    return this.bitOffset === other.bitOffset && this.bitSize === other.bitSize && this.type === other.type;
  }

  /** One aligned snapshot line: offset, size, path and type. */
  toString(): string {
    const offset = String(this.bitOffset).padStart(10);
    const size = String(this.bitSize).padStart(6);
    return `${offset} ${size}  ${this.path}: ${this.type}`;
  }
}

type LeafFields = Pick<Leaf, "path" | "bitOffset" | "bitSize" | "type" | "unionBranches">;

/** Every leaf of a program, one per path, in the order the symbols first reach them. */
export class LeafTable {
  readonly #byPath = new Map<string, Leaf>();

  /** Leaves in insertion order. */
  get leaves(): Leaf[] {
    return [...this.#byPath.values()];
  }

  /** Number of distinct leaf paths. */
  get size(): number {
    return this.#byPath.size;
  }

  /** The leaf at `path`, if the table has one. */
  get(path: string): Leaf | undefined {
    return this.#byPath.get(path);
  }

  /** Adds `leaf`; a repeat of a known path must match its layout, or this throws. */
  add(leaf: Leaf): void {
    const known = this.#byPath.get(leaf.path);
    if (known === undefined) {
      this.#byPath.set(leaf.path, leaf);
      return;
    }

    if (!known.sameLayout(leaf)) {
      throw new Error(`${leaf.path} is placed twice: as ${known.toString().trim()} and as ${leaf.toString().trim()}.`);
    }
  }

  /** Every pair of leaves that share bits outside a union. */
  overlaps(): Overlap[] {
    return findOverlaps(this.leaves);
  }

  /** The table as text, one leaf per line. */
  toText(): string {
    return this.leaves.map((leaf) => leaf.toString()).join("\n");
  }
}
