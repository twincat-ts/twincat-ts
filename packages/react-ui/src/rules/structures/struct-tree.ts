import type { ArrayBounds } from "@twincat-ts/protocol";

import type { LiveNode } from "../shared/live-node.ts";
import { ReadOnlyMarks } from "../shared/read-only-marks.ts";
import type { TypeTable } from "../shared/type-table.ts";
import { LeafFormatter } from "./leaf-formatter.ts";
import { LeafParser } from "./leaf-parser.ts";
import { LeafFamily, LeafType } from "./leaf-type.ts";

/** A branch with more leaves than this starts collapsed, so a library struct does not flood the page. */
const collapseAbove = 24;

/** One value line of a tree: a leaf node with its label, depth and type. */
export class TreeLeaf {
  readonly node: LiveNode<unknown>;
  /** The path below the tree's root, such as `stSub.TestBOOL`; empty when the root is the leaf. */
  readonly label: string;
  /** Nesting below the root, 0 for a root member. */
  readonly depth: number;
  readonly type: LeafType;
  /** Member names from the root down to the leaf, or `undefined` inside an array. */
  readonly memberPath: readonly string[] | undefined;
  readonly formatter: LeafFormatter;
  readonly parser: LeafParser;
  /** Whether the PLC marks the leaf, or anything above it, read-only. */
  readonly readOnly: boolean;
  /** What follows the leaf's name when a mark inside the tree covers it; a marked root's note covers its leaves instead. */
  readonly readOnlyLabel: string | undefined;

  constructor(node: LiveNode<unknown>, place: TreePlace, scope: TreeScope) {
    this.node = node;
    this.label = place.label;
    this.depth = place.depth;
    this.memberPath = place.memberPath;
    this.type = LeafType.of(node.meta.type.name, scope.types);
    this.formatter = new LeafFormatter(this.type);
    this.parser = new LeafParser(this.type);
    this.readOnly = scope.marks.covers(node);
    this.readOnlyLabel = this.readOnly && !scope.rootMarked ? ReadOnlyMarks.leafLabel : undefined;
  }

  /** Whether the leaf is a pointer or a reference, which a row never writes. */
  get holdsAddress(): boolean {
    return this.type.family === LeafFamily.address || this.type.family === LeafFamily.reference;
  }

  /** Whether the leaf can take a write by its own path: no mark covers it, and its type can be written. */
  get acceptsMemberWrite(): boolean {
    return this.type.writable && !this.readOnly;
  }
}

/** A struct or array inside a tree: its label and the lines below it. */
export class TreeBranch {
  readonly node: LiveNode<unknown>;
  /** The path below the tree's root, such as `stSub`. */
  readonly label: string;
  readonly depth: number;
  /** The entries one level down, in descriptor order. */
  readonly children: readonly TreeEntry[];

  constructor(node: LiveNode<unknown>, place: TreePlace, children: readonly TreeEntry[]) {
    this.node = node;
    this.label = place.label;
    this.depth = place.depth;
    this.children = children;
  }

  /** Every leaf below, depth first. */
  get leaves(): readonly TreeLeaf[] {
    return this.children.flatMap((child) => (child instanceof TreeLeaf ? [child] : child.leaves));
  }

  /** Whether the branch first shows only its label. */
  get startsCollapsed(): boolean {
    return this.leaves.length > collapseAbove;
  }
}

/** A line of a tree: a leaf, or a branch with lines below it. */
export type TreeEntry = TreeLeaf | TreeBranch;

/** A struct node as a tree walks it. */
interface StructShape extends LiveNode<unknown> {
  /** The member nodes in declaration order. */
  readonly members: readonly LiveNode<unknown>[];
}

/** An array node as a tree walks it. */
interface ArrayShape extends LiveNode<unknown> {
  /** Index range of each dimension, outermost first. */
  readonly bounds: readonly ArrayBounds[];
  /** The element node at the given PLC indices, one per dimension. */
  at(...indices: number[]): LiveNode<unknown>;
}

/** Where an entry sits below the root. */
interface TreePlace {
  readonly label: string;
  readonly depth: number;
  readonly memberPath: readonly string[] | undefined;
}

/** What every entry of one tree shares. */
interface TreeScope {
  readonly root: LiveNode<unknown>;
  readonly types: TypeTable;
  readonly marks: ReadOnlyMarks;
  /** Whether a mark covers the root, and so the whole tree. */
  readonly rootMarked: boolean;
}

/** The indented leaf tree of one symbol, in descriptor order, with what its shape allows a write to do. */
export class StructTree {
  readonly root: LiveNode<unknown>;
  /** The root's members, or the root itself when it is a leaf. */
  readonly entries: readonly TreeEntry[];
  /** Whether the PLC marks the root, or anything above it, read-only: no draft and no member write. */
  readonly rootMarked: boolean;
  readonly #branches: readonly TreeBranch[];

  /**
   * @param root The node the tree shows.
   * @param types The generated type details each leaf resolves through.
   * @param marks Which nodes the PLC marks read-only.
   */
  constructor(root: LiveNode<unknown>, types: TypeTable, marks: ReadOnlyMarks) {
    this.root = root;
    this.rootMarked = marks.covers(root);
    const scope: TreeScope = { root, types, marks, rootMarked: this.rootMarked };
    const top: TreePlace = { label: "", depth: -1, memberPath: [] };
    const isBranch = isStruct(root) || isArray(root);
    const walked = isBranch ? entryOf(scope, root, top) : new TreeLeaf(root, { ...top, depth: 0 }, scope);
    this.entries = walked instanceof TreeBranch ? walked.children : [walked];
    this.#branches = walked instanceof TreeBranch ? [walked, ...branchesIn(walked)] : [];
  }

  /** Every leaf, depth first. */
  get leaves(): readonly TreeLeaf[] {
    return this.entries.flatMap((entry) => (entry instanceof TreeLeaf ? [entry] : entry.leaves));
  }

  /** Whether the root or any struct below is a function block, whose whole write the codec rejects. */
  get holdsFunctionBlock(): boolean {
    return this.#branches.some((branch) => branch.node.meta.type.attributes.PouType === "FunctionBlock");
  }

  /** Whether any leaf is a pointer or reference, whose address a whole write would overwrite. */
  get holdsAddress(): boolean {
    return this.leaves.some((leaf) => leaf.holdsAddress);
  }

  /** Whether any leaf sits inside an array, which a draft does not edit. */
  get holdsArray(): boolean {
    return this.leaves.some((leaf) => leaf.memberPath === undefined);
  }

  /** Whether one `.set()` of the root can carry a draft: a struct with no function block, address or array inside. */
  get acceptsWholeWrite(): boolean {
    return this.#branches.length > 0 && !this.holdsFunctionBlock && !this.holdsAddress && !this.holdsArray;
  }

  /** Whether a mark covers a member or branch below an unmarked root; the other leaves still take member writes. */
  get holdsMarkedMember(): boolean {
    return !this.rootMarked && this.leaves.some((leaf) => leaf.readOnly);
  }

  /** Whether the tree may offer a draft: one `.set()` can carry it, and it rewrites nothing the PLC marks. */
  get allowsDraft(): boolean {
    return this.acceptsWholeWrite && !this.rootMarked && !this.holdsMarkedMember;
  }

  /** The note under the tree's head that says what the PLC marks, or `undefined` when it marks nothing here. */
  get readOnlyNote(): string | undefined {
    if (this.rootMarked) {
      return ReadOnlyMarks.symbolNote;
    }

    return this.holdsMarkedMember ? ReadOnlyMarks.membersNote : undefined;
  }
}

function entryOf(scope: TreeScope, node: LiveNode<unknown>, place: TreePlace): TreeEntry {
  if (isStruct(node)) {
    const children = node.members.map((member) => entryOf(scope, member, childPlace(scope.root, member, place, true)));
    return new TreeBranch(node, place, children);
  }

  if (isArray(node)) {
    const elements = indexTuples(node.bounds).map((indices) => node.at(...indices));
    const children = elements.map((element) => entryOf(scope, element, childPlace(scope.root, element, place, false)));
    return new TreeBranch(node, place, children);
  }

  return new TreeLeaf(node, place, scope);
}

function childPlace(root: LiveNode<unknown>, child: LiveNode<unknown>, parent: TreePlace, isMember: boolean): TreePlace {
  const label = child.path.slice(root.path.length).replace(/^\./, "");
  const name = child.path.slice(child.path.lastIndexOf(".") + 1);
  const memberPath = isMember && parent.memberPath !== undefined ? [...parent.memberPath, name] : undefined;
  return { label, depth: parent.depth + 1, memberPath };
}

function branchesIn(branch: TreeBranch): TreeBranch[] {
  const nested = branch.children.filter((child) => child instanceof TreeBranch);
  return nested.flatMap((child) => [child, ...branchesIn(child)]);
}

/** Every index tuple inside `bounds`, outermost dimension first, in row-major order. */
function indexTuples(bounds: readonly ArrayBounds[]): number[][] {
  let tuples: number[][] = [[]];
  for (const { lower, upper } of bounds) {
    const span = Array.from({ length: upper - lower + 1 }, (_, offset) => lower + offset);
    tuples = tuples.flatMap((tuple) => span.map((index) => [...tuple, index]));
  }

  return tuples;
}

/** A struct node's own node API; a PLC member can't shadow `members`, though it can be named `bounds`. */
function isStruct(node: LiveNode<unknown>): node is StructShape {
  return "members" in node && Array.isArray(node.members);
}

/** An array node's own node API; check `isStruct` first, since a struct may have a member named `bounds`. */
function isArray(node: LiveNode<unknown>): node is ArrayShape {
  return !isStruct(node) && "bounds" in node && "at" in node;
}
