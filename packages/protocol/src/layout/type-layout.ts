/** The kinds of layout entry, one per way the gateway codec walks a type's bytes. */
export const LayoutKind = {
  /** A struct or function block. */
  struct: "struct",
  union: "union",
  array: "array",
  /** An enum, alias or subrange, decoded as its base type. */
  alias: "alias",
  string: "string",
  /** A `POINTER TO` or `REFERENCE TO`. */
  pointer: "pointer",
  /** A type the emitter can't represent, carried as its raw bytes. */
  opaque: "opaque",
} as const;

export type LayoutKind = (typeof LayoutKind)[keyof typeof LayoutKind];

/** Character encodings of a PLC string, spelled as `TextDecoder` labels. */
export const StringEncoding = {
  /** A `STRING`; TwinCAT ignores a `TcEncoding` pragma on a type. */
  windows1252: "windows-1252",
  /** A `STRING` member declared with `{attribute 'TcEncoding' := 'UTF-8'}`. */
  utf8: "utf-8",
  /** A `WSTRING`. */
  utf16: "utf-16le",
} as const;

export type StringEncoding = (typeof StringEncoding)[keyof typeof StringEncoding];

/** One member row of a struct, function block or union. */
export interface LayoutMember {
  readonly name: string;
  /** Bit offset from the start of the holding type. */
  readonly bitOffset: number;
  readonly bitSize: number;
  /** The member's type name: a key of `ProgramLayout.types`, or a base type such as `INT`. */
  readonly type: string;
  /** Encoding the member's `TcEncoding` pragma gives its string, in place of the string type's own. */
  readonly encoding?: StringEncoding;
}

/** A struct or function block: members in declaration order, inherited members first. */
export interface StructLayout {
  readonly kind: typeof LayoutKind.struct;
  readonly bitSize: number;
  readonly members: readonly LayoutMember[];
}

/** A union: member rows that overlap the same region. */
export interface UnionLayout {
  readonly kind: typeof LayoutKind.union;
  readonly bitSize: number;
  readonly members: readonly LayoutMember[];
}

/** One array dimension, as the PLC declares it. */
export interface ArrayDimension {
  /** First valid PLC index. */
  readonly lower: number;
  /** Number of elements in this dimension. */
  readonly length: number;
}

/** An array of one element type, stored in row-major order. */
export interface ArrayLayout {
  readonly kind: typeof LayoutKind.array;
  readonly bitSize: number;
  /** The element's type name: a key of `ProgramLayout.types`, or a base type. */
  readonly elementType: string;
  readonly elementBitSize: number;
  /** Bounds of each dimension, outermost first. */
  readonly dimensions: readonly ArrayDimension[];
}

/** An enum, alias or subrange, whose bytes decode as its base type. */
export interface AliasLayout {
  readonly kind: typeof LayoutKind.alias;
  readonly bitSize: number;
  /** The underlying type name: a key of `ProgramLayout.types`, or a base type. */
  readonly baseType: string;
}

/** A `STRING(n)` or `WSTRING(n)`. */
export interface StringLayout {
  readonly kind: typeof LayoutKind.string;
  readonly bitSize: number;
  /** Declared length `n` in characters, without the terminator. */
  readonly length: number;
  readonly encoding: StringEncoding;
}

/** A `POINTER TO` or `REFERENCE TO`, whose bytes are an address. */
export interface PointerLayout {
  readonly kind: typeof LayoutKind.pointer;
  /** Size of the address. */
  readonly bitSize: number;
  /** The pointed-to type name: a key of `ProgramLayout.types`, or a base type. */
  readonly target: string;
  /** True for a `REFERENCE TO`, false for a `POINTER TO`. */
  readonly reference: boolean;
}

/** A type the emitter can't represent, carried as its raw bytes. */
export interface OpaqueLayout {
  readonly kind: typeof LayoutKind.opaque;
  readonly bitSize: number;
}

/** How the gateway codec walks one PLC type's bytes; offsets and sizes are in bits. */
export type TypeLayout =
  | StructLayout
  | UnionLayout
  | ArrayLayout
  | AliasLayout
  | StringLayout
  | PointerLayout
  | OpaqueLayout;

/** A type layout with its type hash, as codegen emits it. */
export type LayoutEntry = TypeLayout & {
  /** The type hash the drift check compares with the PLC's. */
  readonly hash: string;
};

/** The layout table codegen emits for one PLC program. */
export interface ProgramLayout {
  /** Every data type the symbols reach, keyed by the type name as `meta.type.name` spells it. */
  readonly types: Readonly<Record<string, LayoutEntry>>;
  /** Each root symbol, such as `MAIN.i`, mapped to its type name. */
  readonly symbols: Readonly<Record<string, string>>;
}
