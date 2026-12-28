import {
  type ArrayLayout,
  LayoutKind,
  type LayoutMember,
  type StringEncoding,
  type StringLayout,
  type StructLayout,
  type UnionLayout,
} from "@twincat-ts/protocol";

import { addressCoder, CodecError, describe } from "./base-coders.ts";
import { ArrayShape, type LayoutTable, type PlacedType } from "./layout-table.ts";
import { StringCoder } from "./string-coder.ts";
import { UnionCoder } from "./union-coder.ts";

/** A value in the Value Shape, as the codec decodes it. */
export type PlcValue = boolean | number | bigint | string | Uint8Array | undefined | readonly PlcValue[] | PlcObject;

/** A struct or union value: one property per member. */
export interface PlcObject {
  readonly [member: string]: PlcValue;
}

/** The bytes a write sends, and the one variable path they go to. */
export interface EncodedWrite {
  /** The variable path written: the requested path, or the union it widens to. */
  readonly path: string;
  readonly bytes: Uint8Array;
}

/** Decodes raw bytes into the Value Shape and encodes values back, walking the layout table. */
export class ValueCodec {
  readonly #table: LayoutTable;

  constructor(table: LayoutTable) {
    this.#table = table;
  }

  /** The value of `path` from the bytes its handle read; a `REFERENCE TO` member decodes to undefined. */
  decode(path: string, bytes: Uint8Array): PlcValue {
    const resolved = this.#table.resolve(path);
    if (bytes.length !== resolved.byteSize) {
      throw new CodecError(path, `expected ${String(resolved.byteSize)} bytes, got ${String(bytes.length)}.`);
    }

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return this.#read(resolved.type, view, 0, path);
  }

  /** The bytes that write `value` to `path`; throws a `CodecError` naming the path when the value does not fit. */
  encode(path: string, value: unknown): EncodedWrite {
    const target = this.#table.writeTarget(path);
    this.#rejectFunctionBlocks(target.type, target.path);
    const bytes = new Uint8Array(target.byteSize);
    const view = new DataView(bytes.buffer);
    this.#write(target.valueType, view, target.valueBitOffset, value, path);
    return { path: target.path, bytes };
  }

  /** Paths of the `REFERENCE TO` members inside the value at `path`, which decode to undefined. */
  referencePaths(path: string): string[] {
    const found: string[] = [];
    this.#collectReferences(this.#table.resolve(path).type, path, found);
    return found;
  }

  #read(placed: PlacedType, view: DataView, bitOffset: number, path: string): PlcValue {
    const type = this.#table.unwrap(placed, path);
    if (type.layout === undefined) {
      return type.coder.read(view, bitOffset, type.bitSize);
    }

    const layout = type.layout;
    switch (layout.kind) {
      case LayoutKind.struct:
      case LayoutKind.union:
        return this.#readMembers(layout, view, bitOffset, path);
      case LayoutKind.array:
        return this.#readArray(type, layout, view, bitOffset, path);
      case LayoutKind.string:
        return stringCoder(layout, type.encoding).read(view, bitOffset / 8);
      case LayoutKind.pointer:
        return layout.reference ? undefined : addressCoder.read(view, bitOffset, layout.bitSize);
      default:
        return new Uint8Array(view.buffer, view.byteOffset + bitOffset / 8, Math.ceil(type.bitSize / 8)).slice();
    }
  }

  #readMembers(layout: StructLayout | UnionLayout, view: DataView, bitOffset: number, path: string): PlcObject {
    const value: Record<string, PlcValue> = {};
    for (const member of layout.members) {
      const memberPath = `${path}.${member.name}`;
      const type = this.#table.member(member, memberPath);
      value[member.name] = this.#read(type, view, bitOffset + member.bitOffset, memberPath);
    }

    return value;
  }

  #readArray(array: PlacedType, layout: ArrayLayout, view: DataView, bitOffset: number, path: string): PlcValue[] {
    const shape = new ArrayShape(layout);
    const element = this.#table.element(array, layout, path);
    const flat: PlcValue[] = [];
    for (let index = 0; index < shape.count; index++) {
      const elementOffset = bitOffset + index * layout.elementBitSize;
      flat.push(this.#read(element, view, elementOffset, path));
    }

    return nest(flat, shape.lengths);
  }

  #write(placed: PlacedType, view: DataView, bitOffset: number, value: unknown, path: string): void {
    const type = this.#table.unwrap(placed, path);
    if (type.layout === undefined) {
      type.coder.write(view, bitOffset, type.bitSize, value, path);
      return;
    }

    const layout = type.layout;
    switch (layout.kind) {
      case LayoutKind.struct:
        this.#writeStruct(layout, type.name, view, bitOffset, value, path);
        break;
      case LayoutKind.union:
        this.#writeUnion(layout, view, bitOffset, value, path);
        break;
      case LayoutKind.array:
        this.#writeArray(type, layout, view, bitOffset, value, path);
        break;
      case LayoutKind.string:
        stringCoder(layout, type.encoding).write(view, bitOffset / 8, value, path);
        break;
      case LayoutKind.pointer:
        addressCoder.write(view, bitOffset, layout.bitSize, value, path);
        break;
      default:
        writeOpaque(view, bitOffset, Math.ceil(type.bitSize / 8), value, path);
    }
  }

  #writeStruct(
    layout: StructLayout,
    typeName: string,
    view: DataView,
    bitOffset: number,
    value: unknown,
    path: string,
  ): void {
    const record = asRecord(value, path);
    for (const key of Object.keys(record)) {
      if (!layout.members.some((member) => member.name === key)) {
        throw new CodecError(`${path}.${key}`, `is not a member of ${typeName}.`);
      }
    }

    const types = layout.members.map((member) => this.#memberType(member, path));
    for (const [index, member] of layout.members.entries()) {
      const memberPath = `${path}.${member.name}`;
      const type = types[index];
      if (type === undefined || !Object.hasOwn(record, member.name)) {
        throw new CodecError(memberPath, "is missing.");
      }

      this.#write(type, view, bitOffset + member.bitOffset, record[member.name], memberPath);
    }
  }

  #memberType(member: LayoutMember, path: string): PlacedType {
    const memberPath = `${path}.${member.name}`;
    const type = this.#table.member(member, memberPath);
    if (this.#table.dereference(type, memberPath) !== type) {
      const reason = `holds the REFERENCE TO member ${member.name}, whose address a write cannot encode; write its members by path.`;
      throw new CodecError(path, reason);
    }

    return type;
  }

  /** Throws a `CodecError` naming the first function block the bytes of `placed` hold by value, since a write zeroes its header. */
  #rejectFunctionBlocks(placed: PlacedType, path: string): void {
    const layout = this.#table.unwrap(placed, path).layout;
    if (layout?.kind === LayoutKind.array) {
      const element = this.#table.type(layout.elementType, layout.elementBitSize, path);
      this.#rejectFunctionBlocks(element, new ArrayShape(layout).elementPath(path, 0));
      return;
    }

    if (layout?.kind !== LayoutKind.struct && layout?.kind !== LayoutKind.union) {
      return;
    }

    if (layout.kind === LayoutKind.struct && isFunctionBlock(layout)) {
      const reason = "is a function block, whose hidden header a whole write would zero; write its members by path.";
      throw new CodecError(path, reason);
    }

    for (const member of layout.members) {
      const memberPath = `${path}.${member.name}`;
      this.#rejectFunctionBlocks(this.#table.type(member.type, member.bitSize, memberPath), memberPath);
    }
  }

  #writeUnion(layout: UnionLayout, view: DataView, bitOffset: number, value: unknown, path: string): void {
    const record = asRecord(value, path);
    const member = new UnionCoder(layout).writeMember(record, path);
    const memberPath = `${path}.${member.name}`;
    const type = this.#table.member(member, memberPath);
    this.#write(type, view, bitOffset + member.bitOffset, record[member.name], memberPath);
  }

  #writeArray(
    array: PlacedType,
    layout: ArrayLayout,
    view: DataView,
    bitOffset: number,
    value: unknown,
    path: string,
  ): void {
    const shape = new ArrayShape(layout);
    const flat = flatten(value, shape.lengths, path);
    const element = this.#table.element(array, layout, path);
    for (const [index, item] of flat.entries()) {
      const elementOffset = bitOffset + index * layout.elementBitSize;
      this.#write(element, view, elementOffset, item, shape.elementPath(path, index));
    }
  }

  #collectReferences(placed: PlacedType, path: string, found: string[]): void {
    const layout = this.#table.unwrap(placed, path).layout;
    if (layout?.kind === LayoutKind.struct || layout?.kind === LayoutKind.union) {
      for (const member of layout.members) {
        const memberPath = `${path}.${member.name}`;
        const type = this.#table.type(member.type, member.bitSize, memberPath);
        if (this.#table.dereference(type, memberPath) !== type) {
          found.push(memberPath);
          continue;
        }

        this.#collectReferences(type, memberPath, found);
      }

      return;
    }

    if (layout?.kind !== LayoutKind.array) {
      return;
    }

    const shape = new ArrayShape(layout);
    const element = this.#table.type(layout.elementType, layout.elementBitSize, path);
    for (let index = 0; index < shape.count; index++) {
      this.#collectReferences(element, shape.elementPath(path, index), found);
    }
  }
}

/** The coder of a string of `layout`, in `encoding` when a member's pragma sets one. */
function stringCoder(layout: StringLayout, encoding: StringEncoding | undefined): StringCoder {
  return new StringCoder(encoding === undefined ? layout : { ...layout, encoding });
}

/** Whether a struct entry is a function block: bytes before its first member are uncovered, where the hidden header sits. */
function isFunctionBlock(layout: StructLayout): boolean {
  if (layout.members.length === 0) {
    return layout.bitSize > 0;
  }

  const firstOffset = Math.min(...layout.members.map((member) => member.bitOffset));
  return firstOffset > 0;
}

function asRecord(value: unknown, path: string): Readonly<Record<string, unknown>> {
  const isRecord = typeof value === "object" && value !== null && !Array.isArray(value) && !ArrayBuffer.isView(value);
  if (!isRecord) {
    throw new CodecError(path, `expected an object, got ${describe(value)}.`);
  }

  return value as Readonly<Record<string, unknown>>;
}

function writeOpaque(view: DataView, bitOffset: number, byteSize: number, value: unknown, path: string): void {
  if (!(value instanceof Uint8Array) || value.length !== byteSize) {
    throw new CodecError(path, `expected a Uint8Array of ${String(byteSize)} bytes, got ${describe(value)}.`);
  }

  new Uint8Array(view.buffer, view.byteOffset + bitOffset / 8, byteSize).set(value);
}

/** `flat` in row-major order, nested one array level per dimension. */
function nest(flat: PlcValue[], lengths: readonly number[]): PlcValue[] {
  const [outer, ...inner] = lengths;
  if (outer === undefined || inner.length === 0) {
    return flat;
  }

  const stride = flat.length / outer;
  const rows: PlcValue[] = [];
  for (let row = 0; row < outer; row++) {
    rows.push(nest(flat.slice(row * stride, (row + 1) * stride), inner));
  }

  return rows;
}

/** The elements of a nested array in row-major order; throws a `CodecError` naming `path` on a wrong shape. */
function flatten(value: unknown, lengths: readonly number[], path: string): unknown[] {
  const [outer, ...inner] = lengths;
  if (!Array.isArray(value) || value.length !== outer) {
    throw new CodecError(path, `expected an array of ${String(outer)} elements, got ${describe(value)}.`);
  }

  const items: unknown[] = value;
  if (inner.length === 0) {
    return items;
  }

  return items.flatMap((item) => flatten(item, inner, path));
}
