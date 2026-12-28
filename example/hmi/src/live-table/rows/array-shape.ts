import type { ArrayBounds } from "@twincat-ts/protocol";
import { ArrayNode } from "@twincat-ts/react";
import type { LiveNode } from "@twincat-ts/react-ui";

/** `node` as the array node it is, or `undefined` for a struct or a value. */
export function arrayNodeOf(node: LiveNode<unknown>): ArrayNode<unknown> | undefined {
  return node instanceof ArrayNode ? (node as ArrayNode<unknown>) : undefined;
}

/** The size of an array, such as `7 elements` or `3 × 3 elements`. */
export function sizeText(bounds: readonly ArrayBounds[]): string {
  const sizes = bounds.map(({ lower, upper }) => upper - lower + 1);
  const isSingle = sizes.every((size) => size === 1);
  return `${sizes.join(" × ")} ${isSingle ? "element" : "elements"}`;
}
