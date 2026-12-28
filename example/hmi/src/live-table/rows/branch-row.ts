import { DraftWriteNode, type LiveNode, StructTree } from "@twincat-ts/react-ui";

import { plcTypes } from "../../shared/plc-types.ts";
import { readOnlyMarks } from "../../shared/read-only-marks.ts";
import type { TableEntry } from "./table-entry.ts";

/** Builds a branch's rows, which happens the first time it opens. */
type BuildEntries = () => readonly TableEntry[];

/** A row that opens into rows of its own: a struct, or an array whose elements are not single values. */
export class BranchRow {
  readonly node: LiveNode<unknown>;
  readonly typeLabel: string;
  /** What the closed row holds, such as `3 members`. */
  readonly summary: string;
  /** Takes several member changes as one write; `undefined` where one write can't carry the struct. */
  readonly draftNode: DraftWriteNode | undefined;
  readonly #build: BuildEntries;
  #entries: readonly TableEntry[] | undefined;

  constructor(node: LiveNode<unknown>, summary: string, draftNode: DraftWriteNode | undefined, build: BuildEntries) {
    this.node = node;
    this.typeLabel = node.meta.type.name;
    this.summary = summary;
    this.draftNode = draftNode;
    this.#build = build;
  }

  /** A struct, function block or union with `count` members. */
  static struct(node: LiveNode<unknown>, count: number, build: BuildEntries): BranchRow {
    const tree = new StructTree(node, plcTypes, readOnlyMarks);
    const draftNode = tree.allowsDraft ? new DraftWriteNode(node) : undefined;
    return new BranchRow(node, `${String(count)} ${count === 1 ? "member" : "members"}`, draftNode, build);
  }

  /** The rows below, in declaration order. */
  get entries(): readonly TableEntry[] {
    this.#entries ??= this.#build();
    return this.#entries;
  }
}
