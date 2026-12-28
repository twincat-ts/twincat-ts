import { useSyncExternalStore } from "react";

import type { RowTally, TallyReport } from "../rules/shared/row-tally.ts";

/** The current report of `tally`, re-rendering on each change. */
export function useTallyReport(tally: RowTally): TallyReport {
  return useSyncExternalStore(tally.subscribe, tally.readReport);
}
