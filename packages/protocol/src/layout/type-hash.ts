import { type ArrayLayout, LayoutKind, type LayoutMember, type TypeLayout } from "./type-layout.ts";

const FNV_OFFSET_BASIS = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const HASH_DIGITS = 16;
const encoder = new TextEncoder();

/** FNV-1a 64-bit over the UTF-8 bytes of `text`, as 16 lowercase hex digits. */
export function fnv1a64(text: string): string {
  let hash = FNV_OFFSET_BASIS;
  for (const byte of encoder.encode(text)) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * FNV_PRIME);
  }

  return hash.toString(16).padStart(HASH_DIGITS, "0");
}

/** The JSON text of exactly the fields that decide how `layout` decodes, ignoring any other property. */
export function canonicalLine(layout: TypeLayout): string {
  return JSON.stringify(canonicalFields(layout));
}

function canonicalFields(layout: TypeLayout): unknown[] {
  switch (layout.kind) {
    case LayoutKind.struct:
    case LayoutKind.union: {
      return [layout.kind, layout.bitSize, layout.members.map(memberFields)];
    }
    case LayoutKind.array: {
      const dimensions = layout.dimensions.map(({ lower, length }) => [lower, length]);
      return [layout.kind, layout.bitSize, layout.elementType, layout.elementBitSize, dimensions];
    }
    case LayoutKind.alias: {
      return [layout.kind, layout.bitSize, layout.baseType];
    }
    case LayoutKind.string: {
      return [layout.kind, layout.bitSize, layout.length, layout.encoding];
    }
    case LayoutKind.pointer: {
      return [layout.kind, layout.bitSize, layout.target, layout.reference];
    }
    case LayoutKind.opaque: {
      return [layout.kind, layout.bitSize];
    }
  }
}

/** A member's row; the encoding joins it only when the member sets one, so other rows hash as before. */
function memberFields({ name, bitOffset, bitSize, type, encoding }: LayoutMember): unknown[] {
  const fields: unknown[] = [name, bitOffset, bitSize, type];
  if (encoding !== undefined) {
    fields.push(encoding);
  }

  return fields;
}

/**
 * Type hashes over one set of layouts: each hash covers the type's canonical line and the hashes of the types it holds.
 * A name with no layout is a base type and adds nothing past its name; a pointer's target adds only its name.
 * An array's elements count as the type their alias stands on, because TwinCAT builds of one source write either name.
 */
export class TypeHasher {
  readonly #types: Readonly<Record<string, TypeLayout>>;
  readonly #hashes = new Map<string, string>();
  readonly #pending = new Set<string>();

  /** Hashes against `types`, keyed by type name. */
  constructor(types: Readonly<Record<string, TypeLayout>>) {
    this.#types = types;
  }

  /** The type hash of `name`; throws `RangeError` when `name` has no layout or holds itself by value. */
  hash(name: string): string {
    const cached = this.#hashes.get(name);
    if (cached !== undefined) {
      return cached;
    }

    const layout = this.#layoutOf(name);
    if (layout === undefined) {
      throw new RangeError(`No layout for type ${name}.`);
    }

    if (this.#pending.has(name)) {
      throw new RangeError(`Type ${name} holds itself by value.`);
    }

    this.#pending.add(name);
    try {
      const hash = fnv1a64(canonicalLine(this.#respelled(layout)) + this.#heldHashes(layout));
      this.#hashes.set(name, hash);
      return hash;
    } finally {
      this.#pending.delete(name);
    }
  }

  /** `name`, with an inline array spelled over the type its elements' alias stands on: `ARRAY [1..3] OF T_Speed` gives `ARRAY [1..3] OF LREAL`. */
  spelling(name: string): string {
    const layout = this.#layoutOf(name);
    return layout?.kind === LayoutKind.array && name.startsWith("ARRAY [") ? this.#arraySpelling(layout) : name;
  }

  #arraySpelling({ dimensions, elementType }: ArrayLayout): string {
    const bounds = dimensions.map(({ lower, length }) => `${String(lower)}..${String(lower + length - 1)}`);
    return `ARRAY [${bounds.join(",")}] OF ${this.#elementSpelling(elementType)}`;
  }

  /** The name of an array's element type without its alias, which a string's or an array's layout no longer shows. */
  #elementSpelling(elementType: string): string {
    const name = this.#unaliased(elementType);
    const layout = this.#layoutOf(name);
    if (layout?.kind === LayoutKind.string) {
      return `STRING(${String(layout.length)})`;
    }

    return layout?.kind === LayoutKind.array ? this.#arraySpelling(layout) : name;
  }

  /** The type `name` stands on, through any further alias. */
  #unaliased(name: string): string {
    const layout = this.#layoutOf(name);
    return layout?.kind === LayoutKind.alias ? this.#unaliased(layout.baseType) : name;
  }

  /** `layout` with the arrays it names respelled, as the canonical line takes them. */
  #respelled(layout: TypeLayout): TypeLayout {
    switch (layout.kind) {
      case LayoutKind.struct:
      case LayoutKind.union: {
        const members = layout.members.map((member) => ({ ...member, type: this.spelling(member.type) }));
        return { ...layout, members };
      }
      case LayoutKind.array: {
        return { ...layout, elementType: this.#elementSpelling(layout.elementType) };
      }
      default: {
        return layout;
      }
    }
  }

  #heldHashes(layout: TypeLayout): string {
    const types = layout.kind === LayoutKind.array ? [this.#unaliased(layout.elementType)] : heldTypes(layout);
    const held = types.filter((type) => this.#layoutOf(type) !== undefined);
    return held.map((type) => `\n${this.hash(type)}`).join("");
  }

  #layoutOf(name: string): TypeLayout | undefined {
    return Object.hasOwn(this.#types, name) ? this.#types[name] : undefined;
  }
}

function heldTypes(layout: TypeLayout): string[] {
  switch (layout.kind) {
    case LayoutKind.struct:
    case LayoutKind.union: {
      return layout.members.map((member) => member.type);
    }
    case LayoutKind.array: {
      return [layout.elementType];
    }
    case LayoutKind.alias: {
      return [layout.baseType];
    }
    case LayoutKind.string:
    case LayoutKind.pointer:
    case LayoutKind.opaque: {
      return [];
    }
  }
}
