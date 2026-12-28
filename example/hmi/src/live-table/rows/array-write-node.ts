import type { GridCell, LiveNode, NodeUpdate, WritableNode } from "@twincat-ts/react-ui";

/** New element values by their cell. */
export type CellValues = ReadonlyMap<GridCell, unknown>;

/** What a write needs of the array it goes to. */
interface WrittenArray {
  /** The whole array. */
  readonly node: LiveNode<unknown>;
  elementNode(cell: GridCell): LiveNode<unknown>;
  elementOf(value: unknown, cell: GridCell): unknown;
  withElements(value: unknown, changes: CellValues): unknown;
}

/** An array that takes changed elements: one goes by its own path, several go together as one write of the whole array. */
export class ArrayWriteNode implements WritableNode<CellValues> {
  readonly #array: WrittenArray;

  constructor(array: WrittenArray) {
    this.#array = array;
  }

  get path(): string {
    return this.#array.node.path;
  }

  get lastUpdate(): NodeUpdate | undefined {
    return this.#array.node.lastUpdate;
  }

  /** Whether the live array already holds every change. */
  holds(changes: CellValues): boolean {
    const live = this.#array.node.value;
    return [...changes].every(([cell, value]) => Object.is(this.#array.elementOf(live, cell), value));
  }

  async set(changes: CellValues): Promise<void> {
    const [only, ...others] = changes;
    if (only !== undefined && others.length === 0) {
      const [cell, value] = only;
      await this.#array.elementNode(cell).set(value);
      return;
    }

    const live = this.#array.node.value;
    if (live === undefined) {
      throw new Error("the array has no live value, so nothing was sent.");
    }

    await this.#array.node.set(this.#array.withElements(live, changes));
  }
}
