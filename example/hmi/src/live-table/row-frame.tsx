import type { RowState } from "@twincat-ts/react-ui";
import { ChevronRightIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { TableCell, TableHead, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

/** Where a row sits in the table. */
export interface RowPlace {
  /** The name in the Symbol column: the full path, or the part below the row above. */
  readonly label: string;
  /** Rows above this one that it belongs to. */
  readonly depth: number;
  /** Whether the PLC marks the row above read-only, which that row already says. */
  readonly underMark?: boolean;
  /** The category's name, on its first row alone. */
  readonly category?: string | undefined;
}

/** What opens and closes a row, on a row that holds others. */
export interface RowToggle {
  readonly open: boolean;
  /** The full name, such as `MAIN.Matrix, 3 × 3 elements`. */
  readonly name: string;
  readonly onToggle: () => void;
}

/** The cells of one row. */
interface RowFrameProps {
  readonly place: RowPlace;
  readonly state?: RowState | undefined;
  readonly typeLabel: string;
  readonly toggle?: RowToggle | undefined;
  /** The Live Value cell. */
  readonly value: ReactNode;
  /** The Edit cell. */
  readonly children?: ReactNode;
  /** Whether the row's grid follows, which then carries the line below both. */
  readonly continues?: boolean;
}

/** Wraps long text on tight lines, so two lines fit the height of a row with controls. */
const wrapping = "leading-3.5 whitespace-normal";

/** One table row: category, datatype, symbol, live value and edit cell. */
export function RowFrame({ place, state, typeLabel, toggle, value, children, continues = false }: RowFrameProps) {
  return (
    <TableRow data-state={state} className={cn("h-11.25 has-aria-expanded:bg-transparent", continues && "border-b-0")}>
      {place.category !== undefined && (
        // Spans to the end of its table body, so rows can open without a new count.
        <TableHead scope="rowgroup" rowSpan={0} className="h-auto bg-background py-3 align-top">
          <span className="sticky top-13">{place.category}</span>
        </TableHead>
      )}
      <TableCell className={cn(wrapping, "font-mono wrap-anywhere text-muted-foreground")}>{typeLabel}</TableCell>
      <TableHead scope="row" className={cn(wrapping, "h-auto font-mono wrap-anywhere")} style={{ paddingInlineStart: indentOf(place.depth) }}>
        {toggle === undefined ? place.label : <ToggleName label={place.label} toggle={toggle} />}
      </TableHead>
      <TableCell className={cn(wrapping, "text-right")}>{value}</TableCell>
      <TableCell className={cn(wrapping, "pl-4")}>{children}</TableCell>
    </TableRow>
  );
}

/** A row's name with the arrow that opens it; the whole of it is the button. */
function ToggleName({ label, toggle }: { readonly label: string; readonly toggle: RowToggle }) {
  return (
    <Button
      type="button"
      variant="ghost"
      aria-expanded={toggle.open}
      aria-label={toggle.name}
      className="-ml-1 h-6 gap-1 px-1 font-mono font-medium"
      onClick={toggle.onToggle}
    >
      <ChevronRightIcon aria-hidden="true" className={cn("transition-transform", toggle.open && "rotate-90")} />
      {label}
    </Button>
  );
}

/** Where a name `depth` levels down starts: under the name of the row above it, past that row's arrow. */
export function indentOf(depth: number): string {
  return `${String(0.5 + depth * 1.25)}rem`;
}
