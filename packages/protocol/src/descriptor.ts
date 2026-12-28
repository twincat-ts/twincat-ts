import type { NodeMeta } from "./meta.ts";
import type { ArrayBounds } from "./plc-array.ts";

/** Fields every generated node descriptor carries. */
interface DescriptorBase {
  /** Member name this node adds to its parent's path. */
  readonly segment: string;
  readonly meta: NodeMeta;
}

/** A node holding a single value, such as a `LREAL` or an enum. */
export interface LeafDescriptor extends DescriptorBase {
  readonly kind: "leaf";
}

/** A struct or function block node. */
export interface StructDescriptor extends DescriptorBase {
  readonly kind: "struct";
  /** Member descriptors in declaration order. */
  readonly members: readonly NodeDescriptor[];
}

/** An array node; its elements share one descriptor and take their path segment from their indices. */
export interface ArrayDescriptor extends DescriptorBase {
  readonly kind: "array";
  /** Index range of each dimension, outermost first. */
  readonly bounds: readonly ArrayBounds[];
  readonly element: ElementDescriptor;
}

/** Any generated node descriptor, discriminated on `kind`. */
export type NodeDescriptor = LeafDescriptor | StructDescriptor | ArrayDescriptor;

/** The descriptor of an array's elements, which have indices instead of a member name. */
export type ElementDescriptor = WithoutSegment<NodeDescriptor>;

type WithoutSegment<D> = D extends unknown ? Omit<D, "segment"> : never;
