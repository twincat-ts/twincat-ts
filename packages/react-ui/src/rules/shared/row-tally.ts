import { ChangeListeners } from "./change-listeners.ts";
import { type RowState, rowStatesCounted, worstRowState } from "./row-state.ts";

/** A section's row states at one moment: the count per state and the worst one. */
export class TallyReport {
  /** The report of a section with no rows. */
  static readonly empty = new TallyReport([]);
  /** Every row's state, in no particular order. */
  readonly states: readonly RowState[];

  constructor(states: readonly RowState[]) {
    this.states = states;
  }

  /** Rows in `state`. */
  count(state: RowState): number {
    return this.states.filter((each) => each === state).length;
  }

  /** The worst state of any row, or `undefined` when there are none. */
  get worst(): RowState | undefined {
    return worstRowState(this.states);
  }

  /** Every state with its row count, in the order a section header lists them. */
  get counts(): readonly { readonly state: RowState; readonly count: number }[] {
    return rowStatesCounted.map((state) => ({ state, count: this.count(state) }));
  }
}

/** The row states of one section, as each row reports its own; feeds the section header and its jump link. */
export class RowTally {
  /** The current report, replaced on every change. */
  report: TallyReport = TallyReport.empty;
  readonly #rows = new Map<string, RowState>();
  readonly #listeners = new ChangeListeners();

  /** Records that the row `key` is in `state`. */
  set(key: string, state: RowState): void {
    if (this.#rows.get(key) === state) {
      return;
    }

    this.#rows.set(key, state);
    this.#publish();
  }

  /** Drops the row `key`, as when it unmounts. */
  delete(key: string): void {
    if (!this.#rows.delete(key)) {
      return;
    }

    this.#publish();
  }

  /** Calls `onChange` on each new report; returns the unsubscribe call. */
  readonly subscribe = (onChange: () => void): (() => void) => this.#listeners.add(onChange);

  /** The current report, as a view's store subscription reads it. */
  readonly readReport = (): TallyReport => this.report;

  #publish(): void {
    this.report = new TallyReport([...this.#rows.values()]);
    this.#listeners.notify();
  }
}
