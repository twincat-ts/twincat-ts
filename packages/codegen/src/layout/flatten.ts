import { formatPath, parsePath, type PathSegment } from "@twincat-ts/protocol";

import { type ArrayDim, splitOuterArray } from "../ir/array-dim.ts";
import type { DataType } from "../ir/data-type.ts";
import type { Member } from "../ir/member.ts";
import type { Program } from "../ir/program.ts";
import type { TypeRef } from "../ir/type-ref.ts";
import { Leaf, LeafTable, type UnionBranch } from "./leaf-table.ts";

/** The leaf table of every symbol in `program`; throws on a layout the `.tmc` contradicts. */
export function flattenProgram(program: Program): LeafTable {
  return new Flattener(program).run();
}

/** One value to place: where it lives, how big it is, and what type it holds. */
interface Slot {
  readonly segments: readonly PathSegment[];
  readonly bitOffset: number;
  readonly bitSize: number;
  readonly type: TypeRef;
  readonly unionBranches: readonly UnionBranch[];
}

/** Walks symbols down to leaves, adding only the `.tmc`'s own `BitOffs` and array strides. */
class Flattener {
  readonly #program: Program;
  readonly #table = new LeafTable();
  readonly #is64Bit: boolean;

  constructor(program: Program) {
    this.#program = program;
    this.#is64Bit = program.pointerBits === 64;
  }

  run(): LeafTable {
    for (const symbol of this.#program.symbols) {
      const slot: Slot = {
        segments: parsePath(symbol.name),
        bitOffset: symbol.bitOffset,
        bitSize: symbol.bitSize,
        type: symbol.type,
        unionBranches: [],
      };
      this.#placeArray(slot, symbol.arrayDims);
    }

    return this.#table;
  }

  /**
   * Places each element of `dims` over `slot`, right-most index fastest, and an array of arrays one level at a time.
   * Places `slot` itself when `dims` is empty.
   */
  #placeArray(slot: Slot, dims: readonly ArrayDim[]): void {
    if (dims.length === 0) {
      this.#placeValue(slot);
      return;
    }

    const { outer, inner } = splitOuterArray(dims);
    const count = outer.reduce((product, dim) => product * dim.elements, 1);
    const stride = slot.bitSize / count;
    if (!Number.isInteger(stride)) {
      throw new Error(`${formatPath(slot.segments)} has ${String(slot.bitSize)} bits for ${String(count)} elements.`);
    }

    for (const [position, indices] of indexTuples(outer).entries()) {
      const element: Slot = {
        ...slot,
        segments: [...slot.segments, indices],
        bitOffset: slot.bitOffset + position * stride,
        bitSize: stride,
      };
      this.#placeArray(element, inner);
    }
  }

  #placeValue(slot: Slot): void {
    const type = slot.type;
    if (type.isPointer || type.isReference) {
      this.#addLeaf(slot, indirectName(type));
      return;
    }

    const dataType = this.#program.resolve(type);
    if (dataType === undefined || dataType.isEnum) {
      this.#addLeaf(slot, type.name);
      return;
    }

    if (dataType.isArray && dataType.baseType !== undefined) {
      this.#placeArray({ ...slot, type: dataType.baseType }, dataType.arrayDims);
      return;
    }

    if (dataType.members.length > 0 || dataType.extendsType !== undefined) {
      this.#placeMembers(slot, dataType);
      return;
    }

    const aliased = dataType.baseType;
    if (aliased !== undefined && this.#program.resolve(aliased) !== undefined) {
      this.#placeValue({ ...slot, type: aliased });
      return;
    }

    this.#addLeaf(slot, type.name);
  }

  /** Places the members of `dataType` and of every type it extends, base members first. */
  #placeMembers(slot: Slot, dataType: DataType): void {
    if (dataType.extendsType !== undefined) {
      this.#placeMembers(slot, this.#requireType(dataType.extendsType));
    }

    const union = dataType.isUnion ? formatPath(slot.segments) : undefined;
    for (const member of dataType.members) {
      if (member.isStatic) {
        continue;
      }

      const branch = union === undefined ? [] : [{ union, member: member.name }];
      const memberSlot: Slot = {
        segments: [...slot.segments, member.name],
        bitOffset: slot.bitOffset + this.#requireOffset(member, dataType),
        bitSize: this.#memberBits(member),
        type: member.type,
        unionBranches: [...slot.unionBranches, ...branch],
      };
      this.#placeArray(memberSlot, member.arrayDims);
    }
  }

  #memberBits(member: Member): number {
    return this.#is64Bit && member.x64BitSize !== undefined ? member.x64BitSize : member.bitSize;
  }

  #requireOffset(member: Member, owner: DataType): number {
    if (member.bitOffset === undefined) {
      throw new Error(`${owner.name}.${member.name} is not static but has no BitOffs.`);
    }

    return member.bitOffset;
  }

  #requireType(ref: TypeRef): DataType {
    const dataType = this.#program.resolve(ref);
    if (dataType === undefined) {
      throw new Error(`The .tmc does not define the base type ${ref.name}.`);
    }

    return dataType;
  }

  #addLeaf(slot: Slot, type: string): void {
    const leaf = new Leaf({
      path: formatPath(slot.segments),
      bitOffset: slot.bitOffset,
      bitSize: slot.bitSize,
      type,
      unionBranches: slot.unionBranches,
    });
    this.#table.add(leaf);
  }
}

/** Every index tuple of `dims` in memory order: the right-most index changes fastest. */
function indexTuples(dims: readonly ArrayDim[]): number[][] {
  let tuples: number[][] = [[]];
  for (const dim of dims) {
    const indices = Array.from({ length: dim.elements }, (_, step) => dim.lowerBound + step);
    tuples = tuples.flatMap((prefix) => indices.map((index) => [...prefix, index]));
  }

  return tuples;
}

function indirectName(type: TypeRef): string {
  const pointers = "POINTER TO ".repeat(type.pointerDepth);
  const reference = type.isReference ? "REFERENCE TO " : "";
  return `${reference}${pointers}${type.name}`;
}
