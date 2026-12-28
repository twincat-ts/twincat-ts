export { decode, encode } from "./codec.ts";
export type {
  ArrayDescriptor,
  ElementDescriptor,
  LeafDescriptor,
  NodeDescriptor,
  StructDescriptor,
} from "./descriptor.ts";
export { canonicalLine, TypeHasher } from "./layout/type-hash.ts";
export {
  type AliasLayout,
  type ArrayDimension,
  type ArrayLayout,
  type LayoutEntry,
  LayoutKind,
  type LayoutMember,
  type OpaqueLayout,
  type PointerLayout,
  type ProgramLayout,
  StringEncoding,
  type StringLayout,
  type StructLayout,
  type TypeLayout,
  type UnionLayout,
} from "./layout/type-layout.ts";
export type { ClientMessage, GatewayMessage, ReadableMessage, UnreadableMessage } from "./messages.ts";
export type { Attributes, NodeMeta, TypeMeta } from "./meta.ts";
export { formatPath, parsePath, type PathSegment } from "./path.ts";
export { type ArrayBounds, PlcArray } from "./plc-array.ts";
