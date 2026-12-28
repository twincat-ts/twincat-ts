import { carriesAttribute } from "@twincat-ts/react";

import type { StatusNode } from "../rules/shared/live-node.ts";
import { ReadOnlyMarks } from "../rules/shared/read-only-marks.ts";

/** The PLC's read-only marks, as the generated tree carries them. */
const readOnlyMarks = new ReadOnlyMarks(carriesAttribute);

/** What a value field says when a mark covers `node` or anything above it, or `undefined` while none does. */
export function valueNoteOf(node: StatusNode): string | undefined {
  return readOnlyMarks.covers(node) ? ReadOnlyMarks.valueNote : undefined;
}
