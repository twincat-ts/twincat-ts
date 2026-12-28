/** The inclusive index range of one array dimension, as the PLC declares it. */
export interface ArrayBounds {
  /** First valid PLC index. */
  readonly lower: number;
  /** Last valid PLC index. */
  readonly upper: number;
}

/**
 * A PLC array addressed by the PLC's own indices, so `ARRAY[5..10]` starts at `at(5)`.
 * It has no numeric index signature, which makes a 0-based `arr[0]` a compile error.
 */
export class PlcArray<T> {
  /** Index range of each dimension, outermost first. */
  readonly bounds: readonly ArrayBounds[];

  /** Number of elements across all dimensions. */
  readonly length: number;

  readonly #values: readonly T[];

  /** Copies `values`, listed in row-major order, into an array with the given per-dimension bounds. */
  constructor(bounds: readonly ArrayBounds[], values: readonly T[]) {
    if (bounds.length === 0) {
      throw new RangeError("A PLC array needs at least one dimension.");
    }

    const length = bounds.reduce((product, { lower, upper }) => product * dimensionSize(lower, upper), 1);
    if (values.length !== length) {
      throw new RangeError(`Expected ${String(length)} values for these bounds, got ${String(values.length)}.`);
    }

    this.bounds = bounds.map(({ lower, upper }) => ({ lower, upper }));
    this.length = length;
    this.#values = [...values];
  }

  /** The element at the given PLC indices, or `undefined` when any is out of bounds; throws `RangeError` unless there is one index per dimension. */
  at(...indices: number[]): T | undefined {
    if (indices.length !== this.bounds.length) {
      throw new RangeError(`Expected ${String(this.bounds.length)} indices, got ${String(indices.length)}.`);
    }

    let offset = 0;
    for (const [dimension, { lower, upper }] of this.bounds.entries()) {
      const index = indices[dimension] ?? Number.NaN;
      if (!Number.isInteger(index) || index < lower || index > upper) {
        return undefined;
      }

      offset = offset * (upper - lower + 1) + (index - lower);
    }

    return this.#values[offset];
  }

  /** Each element with its PLC indices, in row-major order. */
  *entries(): Generator<[indices: number[], value: T]> {
    for (const [offset, value] of this.#values.entries()) {
      yield [this.#indicesOf(offset), value];
    }
  }

  #indicesOf(offset: number): number[] {
    const indices: number[] = [];
    let remainder = offset;
    for (const { lower, upper } of this.bounds.toReversed()) {
      const size = upper - lower + 1;
      indices.unshift(lower + (remainder % size));
      remainder = Math.floor(remainder / size);
    }

    return indices;
  }
}

function dimensionSize(lower: number, upper: number): number {
  if (!Number.isSafeInteger(lower) || !Number.isSafeInteger(upper) || upper < lower) {
    throw new RangeError(`[${String(lower)}..${String(upper)}] is not a valid array dimension.`);
  }

  return upper - lower + 1;
}
