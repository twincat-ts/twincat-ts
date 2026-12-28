import { type GridCell, GridRow, GridSlice } from "@twincat-ts/react-ui";

import type { DraftEntry, RowDraft } from "../draft/row-draft.ts";
import type { NumberBase } from "../number-base.ts";
import type { ArrayRow } from "../rows/array-row.ts";
import { ElementCell } from "./element-cell.tsx";

/** The longest one-dimensional array that stays on one line. */
const longestLine = 12;

/** Columns on each line of a longer one. */
const columnsAcross = 10;

/** What the cells show, and what a change to one does. */
export interface ElementGridProps {
  readonly array: ArrayRow;
  /** The live whole-array value. */
  readonly value: unknown;
  /** Whether the value is from before the connection dropped. */
  readonly stale: boolean;
  readonly base: NumberBase;
  /** Why cells take no changes, or `undefined` while they do. */
  readonly offReason: string | undefined;
  /** The open draft, whose changes the cells show in place of the live values. */
  readonly draft: RowDraft | undefined;
  readonly onStage: (key: string, entry: DraftEntry | undefined) => void;
  /** Writes one element at once. */
  readonly onWrite: (cell: GridCell, value: unknown) => void;
  /** Takes why the typed text can't be written, or `undefined` once that is settled. */
  readonly onEntryError: (error: string | undefined) => void;
}

/** An array's elements under the PLC's own indices; three or more dimensions stack one grid per leading index. */
export function ElementGrid(props: ElementGridProps) {
  const slices = props.array.grid.slices.flatMap(brokenAcross);

  return (
    // Takes no width of its own, so a wide array scrolls here and never moves the table's columns.
    <div className="flex w-0 min-w-full flex-col items-start gap-3 overflow-x-auto p-0.5">
      {slices.map((slice) => (
        <SliceGrid key={`${slice.leading.join()}:${String(slice.columns[0])}`} slice={slice} grid={props} />
      ))}
    </div>
  );
}

/** One 2D slice, with its fixed leading indices above it. */
function SliceGrid({ slice, grid }: { readonly slice: GridSlice; readonly grid: ElementGridProps }) {
  const indexCell = "h-6 px-2 text-right font-mono font-normal text-muted-foreground";

  return (
    <table>
      {slice.title !== undefined && <caption className="pb-1 text-left font-mono text-muted-foreground">{slice.title}</caption>}
      <thead>
        <tr>
          {slice.hasRowAxis && <td />}
          {slice.columns.map((column) => (
            <th key={column} scope="col" className={indexCell}>
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {slice.rows.map((row) => (
          <tr key={row.index ?? "only"}>
            {row.index !== undefined && (
              <th scope="row" className={indexCell}>
                {row.index}
              </th>
            )}
            {row.cells.map((cell) => (
              <td key={cell.offset} className="border p-0">
                <ElementCell cell={cell} grid={grid} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A long one-dimensional slice cut into shorter ones; any other slice as it is. */
function brokenAcross(slice: GridSlice): GridSlice[] {
  const [row] = slice.rows;
  if (row === undefined || slice.hasRowAxis || slice.columns.length <= longestLine) {
    return [slice];
  }

  const count = Math.ceil(slice.columns.length / columnsAcross);
  return Array.from({ length: count }, (_, part) => {
    const start = part * columnsAcross;
    const end = start + columnsAcross;
    return new GridSlice(slice.leading, slice.title, slice.columns.slice(start, end), [new GridRow(undefined, row.cells.slice(start, end))]);
  });
}
