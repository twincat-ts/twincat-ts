import type { ArrayNode } from "@twincat-ts/react";
import { StructNode } from "@twincat-ts/react";
import { ArrayGrid, type LiveNode } from "@twincat-ts/react-ui";

import { ArrayRow } from "./array-row.ts";
import { arrayNodeOf, sizeText } from "./array-shape.ts";
import { BranchRow } from "./branch-row.ts";
import { leafRowOf } from "./leaf-row.ts";
import type { TableEntry } from "./table-entry.ts";

/** The table row of any node of the generated tree. */
export function entryOf(node: LiveNode<unknown>): TableEntry {
  if (node instanceof StructNode) {
    const members: readonly LiveNode<unknown>[] = node.members;
    return BranchRow.struct(node, members.length, () => members.map(entryOf));
  }

  const array = arrayNodeOf(node);
  if (array === undefined) {
    return leafRowOf(node);
  }

  return holdsValues(array) ? new ArrayRow(array, leafRowOf) : listOf(array);
}

/** An array whose elements each take a row, such as an array of structs. */
function listOf(array: ArrayNode<unknown>): BranchRow {
  const { cells } = new ArrayGrid(array.bounds);
  return new BranchRow(array, sizeText(array.bounds), undefined, () => cells.map((cell) => entryOf(array.at(...cell.indices))));
}

/** Whether the elements are single values, however many arrays deep. */
function holdsValues(array: ArrayNode<unknown>): boolean {
  const element: LiveNode<unknown> = array.at(...array.bounds.map(({ lower }) => lower));
  const inner = arrayNodeOf(element);
  return inner === undefined ? !(element instanceof StructNode) : holdsValues(inner);
}
