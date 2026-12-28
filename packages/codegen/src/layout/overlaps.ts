import type { Leaf } from "./leaf-table.ts";

/** Two leaves that share at least one bit although no union allows it. */
export class Overlap {
  /** The leaf that starts first. */
  readonly first: Leaf;
  /** The leaf that starts inside `first`. */
  readonly second: Leaf;

  constructor(first: Leaf, second: Leaf) {
    this.first = first;
    this.second = second;
  }

  /** A one-line description naming both paths and their bit ranges. */
  toString(): string {
    return `${describe(this.first)} overlaps ${describe(this.second)}`;
  }
}

/** Every pair of leaves that share bits, except pairs in different members of one union. */
export function findOverlaps(leaves: readonly Leaf[]): Overlap[] {
  const sorted = leaves
    .filter((leaf) => leaf.bitSize > 0)
    .sort((left, right) => left.bitOffset - right.bitOffset || left.bitEnd - right.bitEnd);
  const overlaps: Overlap[] = [];
  let open: Leaf[] = [];
  for (const leaf of sorted) {
    open = open.filter((earlier) => earlier.bitEnd > leaf.bitOffset);
    for (const earlier of open) {
      if (!earlier.sharesUnionWith(leaf)) {
        overlaps.push(new Overlap(earlier, leaf));
      }
    }

    open.push(leaf);
  }

  return overlaps;
}

function describe(leaf: Leaf): string {
  return `${leaf.path} [${String(leaf.bitOffset)}, ${String(leaf.bitEnd)})`;
}
