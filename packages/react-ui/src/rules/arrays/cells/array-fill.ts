/** A one-click write of a whole array, each element computed from its flat index. */
export class ArrayFill<E> {
  /** The button text, such as `Fill zero`. */
  readonly label: string;
  readonly #element: (flatIndex: number) => E;

  constructor(label: string, element: (flatIndex: number) => E) {
    this.label = label;
    this.#element = element;
  }

  /** The element this fill writes at `flatIndex`. */
  element(flatIndex: number): E {
    return this.#element(flatIndex);
  }
}
