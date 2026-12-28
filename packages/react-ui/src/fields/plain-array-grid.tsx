import { useLiveValue } from "../hooks/use-live-value.ts";
import { useNodeText } from "../hooks/use-node-text.ts";
import type { ArrayCase } from "../rules/arrays/array-case.ts";
import type { ArrayGrid, GridCell, GridSlice } from "../rules/arrays/array-grid.ts";
import { StateMark } from "./state-mark.tsx";

/** The array a plain grid draws. */
export interface PlainArrayGridProps<E> {
  /** Build it with `ReadOnlyMarks` over `carriesAttribute`, so a mark on a parent shows. */
  readonly arrayCase: ArrayCase<E>;
  /** Passed to the root element. */
  readonly className?: string | undefined;
}

/** What every table of one array shares. */
interface GridContext<E> {
  readonly arrayCase: ArrayCase<E>;
  /** The whole-array value the cells show. */
  readonly value: unknown;
}

/** A read-only default for an array: its type and state, then its stacked 2D slices on the PLC's own indices. */
export function PlainArrayGrid<E>({ arrayCase, className }: PlainArrayGridProps<E>) {
  const reading = useLiveValue(arrayCase.node);
  const text = useNodeText(reading);
  const note = arrayCase.readOnlyReason;
  const context = { arrayCase, value: reading.shown };

  return (
    <div className={className} data-part="array-grid" data-state={reading.state} data-stale={text.stale || undefined}>
      <code data-part="label">{arrayCase.node.path}</code> <span data-part="type">{arrayCase.typeName}</span>{" "}
      <StateMark status={reading.status} />
      {note !== undefined && <p data-part="read-only-note">{note}</p>}
      {text.message === undefined ? <GridTables grid={arrayCase.grid} context={context} /> : <p data-part="message">{text.message}</p>}
    </div>
  );
}

/** A grid as its stacked 2D slices. */
function GridTables<E>({ grid, context }: { readonly grid: ArrayGrid; readonly context: GridContext<E> }) {
  return grid.slices.map((slice) => <SliceTable key={slice.leading.join(",")} slice={slice} context={context} />);
}

/** One slice as a table whose headers are the PLC's own indices. */
function SliceTable<E>({ slice, context }: { readonly slice: GridSlice; readonly context: GridContext<E> }) {
  return (
    <table data-part="array-slice">
      {slice.title !== undefined && <caption>{slice.title}</caption>}
      <thead>
        <tr>
          {slice.hasRowAxis && <td />}
          {slice.columns.map((column) => (
            <th key={column} scope="col">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {slice.rows.map((row) => (
          <tr key={row.index ?? "only"}>
            {row.index !== undefined && <th scope="row">{row.index}</th>}
            {row.cells.map((cell) => (
              <td key={cell.offset}>
                <CellText cell={cell} context={context} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** One element's text, or the inner grid an outer cell of an array of arrays holds. */
function CellText<E>({ cell, context }: { readonly cell: GridCell; readonly context: GridContext<E> }) {
  const { arrayCase, value } = context;
  const inner = arrayCase.innerGrid(cell);
  if (inner !== undefined) {
    return <GridTables grid={inner} context={context} />;
  }

  return <code>{arrayCase.read(value, arrayCase.addressAt(cell.flatIndex)).text}</code>;
}
