import type { ArrayRow } from "./array-row.ts";
import type { BranchRow } from "./branch-row.ts";
import type { LiveRowModel } from "./row-model.ts";

/** One row of the table: a single value, a struct or list that opens into rows, or an array that opens into a grid. */
export type TableEntry = LiveRowModel<unknown> | BranchRow | ArrayRow;
