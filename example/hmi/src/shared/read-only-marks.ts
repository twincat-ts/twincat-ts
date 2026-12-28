import { carriesAttribute } from "@twincat-ts/react";
import { type LiveNode, ReadOnlyMarks } from "@twincat-ts/react-ui";

/** The PLC's read-only marks, as the generated tree carries them. */
export const readOnlyMarks = new ReadOnlyMarks(carriesAttribute);

/** Why a marked row has no control. */
export const readOnlyNote = "Read-only: marked hmiReadOnly in the PLC";

/**
 * What a row says when a mark covers `node`: its note, `""` when a row above already gives it, or `undefined` while no mark does.
 * @param underMark Whether a mark covers the row above.
 */
export function readOnlyNoteOf(node: LiveNode<unknown>, underMark: boolean): string | undefined {
  if (!readOnlyMarks.covers(node)) {
    return undefined;
  }

  return underMark ? "" : readOnlyNote;
}
