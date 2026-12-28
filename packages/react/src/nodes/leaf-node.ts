import { NodeBase } from "./node-base.ts";

/** A node holding a single value, such as a `LREAL`, a `STRING` or an enum. */
export class LeafNode<T> extends NodeBase<T> {}
