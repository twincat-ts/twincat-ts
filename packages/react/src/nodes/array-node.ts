import type { ArrayBounds, ArrayDescriptor, ElementDescriptor } from "@twincat-ts/protocol";

import { NodeBase, type NodePlace } from "./node-base.ts";

/** The descriptor an array node is built from; an array element has no segment. */
export type ArrayShape = Omit<ArrayDescriptor, "segment">;

/**
 * An array node whose element nodes are addressed by the PLC's own indices and built on first access.
 * Its value is a `PlcArray` when any dimension has a non-zero lower bound, and plain nested arrays otherwise.
 */
export class ArrayNode<T, Element = NodeBase<unknown>> extends NodeBase<T> {
  /** Index range of each dimension, outermost first. */
  readonly bounds: readonly ArrayBounds[];
  readonly #element: ElementDescriptor;
  readonly #elements = new Map<string, NodeBase<unknown>>();

  constructor(descriptor: ArrayShape, place: NodePlace) {
    super(descriptor, place);
    this.bounds = descriptor.bounds;
    this.#element = descriptor.element;
  }

  /** The element node at the given PLC indices, one per dimension; throws `RangeError` when any is out of bounds. */
  at(...indices: number[]): Element {
    this.#check(indices);
    const key = indices.join(",");
    const existing = this.#elements.get(key);
    if (existing !== undefined) {
      return existing as Element;
    }

    const created = this.buildChild(this.#element, indices);
    this.#elements.set(key, created);
    return created as Element;
  }

  #check(indices: readonly number[]): void {
    if (indices.length !== this.bounds.length) {
      const counts = `${String(this.bounds.length)} indices, got ${String(indices.length)}`;
      throw new RangeError(`${this.path} expects ${counts}.`);
    }

    const outside = this.bounds.some(({ lower, upper }, dimension) => {
      const index = indices[dimension] ?? Number.NaN;
      return !Number.isInteger(index) || index < lower || index > upper;
    });
    if (outside) {
      throw new RangeError(`[${indices.join(",")}] is outside the bounds of ${this.path}.`);
    }
  }
}
