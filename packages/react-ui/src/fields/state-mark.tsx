import { RowState, rowStateMarks } from "../rules/shared/row-state.ts";
import type { RowStatus } from "../rules/shared/row-status.ts";

/** What a screen reader reads for `status`, such as `State: Stale, as of 14:02:31.204`. */
function spokenOf(status: RowStatus): string {
  const state = `State: ${rowStateMarks[status.state].word}`;
  if (status.state === RowState.stale) {
    return `${state}, as of ${status.asOf ?? ""}`;
  }

  return status.unreadable === undefined ? state : `${state}, ${status.unreadable.spoken}`;
}

/** A row state as glyph and word, with the rest of what it means in its accessible name. */
export function StateMark({ status }: { readonly status: RowStatus }) {
  const mark = rowStateMarks[status.state];

  return (
    <span data-part="state" data-state={status.state} role="img" aria-label={spokenOf(status)}>
      {mark.glyph} {mark.word}
    </span>
  );
}
