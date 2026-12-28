/** The callbacks waiting for a model's next change. */
export class ChangeListeners {
  readonly #listeners = new Set<() => void>();

  /** Adds `onChange` and returns the call that removes it. */
  add(onChange: () => void): () => void {
    this.#listeners.add(onChange);
    return () => {
      this.#listeners.delete(onChange);
    };
  }

  /** Calls every listener present when the round starts. */
  notify(): void {
    for (const onChange of [...this.#listeners]) {
      onChange();
    }
  }
}
