/** Takes turns through a changing set of items: each `take` starts with the items that have waited longest. */
export class Rotation<T> {
  readonly #waiting = new Set<T>();

  /** Up to `limit` of `items`, longest waiting first; items that have left the set are forgotten. */
  take(items: Iterable<T>, limit: number): T[] {
    const present = new Set(items);
    for (const item of [...this.#waiting]) {
      if (!present.has(item)) {
        this.#waiting.delete(item);
      }
    }

    for (const item of present) {
      this.#waiting.add(item);
    }

    const taken = [...this.#waiting].slice(0, limit);
    for (const item of taken) {
      this.#waiting.delete(item);
      this.#waiting.add(item);
    }

    return taken;
  }
}
