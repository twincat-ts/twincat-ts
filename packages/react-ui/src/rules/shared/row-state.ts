/** How far a row's value can be trusted as the PLC's current value. */
export const RowState = {
  /** No value has arrived since the last (re)subscribe, and no earlier value exists. */
  waiting: "waiting",
  /** Gateway live, PLC running, path matched, and a value arrived since the last (re)subscribe. */
  live: "live",
  /** A value exists, but some live condition fails. */
  stale: "stale",
  /** The gateway reports the path as no longer matching the generated types. */
  mismatch: "mismatch",
  /** The gateway answered the path's subscribe with `unreadable`, and no live update or re-open followed; a read value does not end it. */
  unreadable: "unreadable",
} as const;

/** One of the `RowState` values. */
export type RowState = (typeof RowState)[keyof typeof RowState];

/** The glyph and word a row state shows, since state is never color alone. */
export interface RowStateMark {
  /** The symbol, such as `●`. */
  readonly glyph: string;
  /** The word, such as `Live`. */
  readonly word: string;
}

/** The mark of every row state. */
export const rowStateMarks: Readonly<Record<RowState, RowStateMark>> = {
  waiting: { glyph: "◌", word: "Waiting" },
  live: { glyph: "●", word: "Live" },
  stale: { glyph: "◐", word: "Stale" },
  mismatch: { glyph: "⊘", word: "Mismatch" },
  unreadable: { glyph: "△", word: "Unreadable" },
};

/** What a Waiting row shows instead of a value, so a default never reads as live. */
export const noValueText = "No value yet";

/** What a Mismatch row shows instead of its hidden value. */
export const mismatchText = "HMI types don't match the PLC. Download the latest PLC build, or run twincat-ts gen.";

/** Row states from worst to best, the precedence a section summary follows. */
export const rowStatesWorstFirst: readonly RowState[] = [
  RowState.mismatch,
  RowState.unreadable,
  RowState.stale,
  RowState.waiting,
  RowState.live,
];

/** Row states in the order a section header counts them. */
export const rowStatesCounted: readonly RowState[] = [
  RowState.live,
  RowState.stale,
  RowState.waiting,
  RowState.unreadable,
  RowState.mismatch,
];

/** The worst of `states`, or `undefined` when there are none. */
export function worstRowState(states: Iterable<RowState>): RowState | undefined {
  const present = new Set(states);
  return rowStatesWorstFirst.find((state) => present.has(state));
}
