/** One dimension of a PLC array, as one `ArrayInfo` element states it. */
export class ArrayDim {
  /** PLC index of the first element. */
  readonly lowerBound: number;
  /** Number of elements in this dimension. */
  readonly elements: number;
  /** Nesting depth in an array of arrays: 0 for the outermost array, 1 for its elements, and so on. */
  readonly level: number;

  constructor(lowerBound: number, elements: number, level = 0) {
    this.lowerBound = lowerBound;
    this.elements = elements;
    this.level = level;
  }

  /** PLC index of the last element. */
  get upperBound(): number {
    return this.lowerBound + this.elements - 1;
  }

  /** Whether the dimension starts at index 0. */
  get isZeroBased(): boolean {
    return this.lowerBound === 0;
  }
}

/** The dimensions of an array, split at the first level of an array of arrays. */
export interface OuterArraySplit {
  /** Dimensions of the outermost array. */
  readonly outer: readonly ArrayDim[];
  /** Dimensions of its elements; empty unless it is an array of arrays. */
  readonly inner: readonly ArrayDim[];
}

/** `dims` split into the dimensions of the outermost array and those of its elements. */
export function splitOuterArray(dims: readonly ArrayDim[]): OuterArraySplit {
  const level = dims[0]?.level;
  const innerStart = dims.findIndex((dim) => dim.level !== level);
  if (innerStart === -1) {
    return { outer: dims, inner: [] };
  }

  return { outer: dims.slice(0, innerStart), inner: dims.slice(innerStart) };
}
