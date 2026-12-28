import { type GridCell, RowState, useLiveValue, useNodeText, useWriteOff } from "@twincat-ts/react-ui";
import { useState } from "react";

import { messageLook } from "@/components/message-look";
import { TableCell, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

import { useMeteredWrite } from "../../shared/index.ts";
import { readOnlyNoteOf } from "../../shared/read-only-marks.ts";
import { EditControls } from "../draft/edit-controls.tsx";
import { useRowDraft } from "../draft/use-row-draft.ts";
import { SummaryText } from "../live-text.tsx";
import type { NumberBase } from "../number-base.ts";
import { indentOf, RowFrame, type RowPlace } from "../row-frame.tsx";
import type { ArrayRow } from "../rows/array-row.ts";
import { ElementGrid } from "./element-grid.tsx";
import { FillMenu } from "./fill-menu.tsx";

/** Which array to draw, where, and in which base. */
interface ArrayRowsProps {
  readonly array: ArrayRow;
  readonly place: RowPlace;
  readonly base: NumberBase;
}

/** An array: its row, and its elements as a grid while open. */
export function ArrayRows({ array, place, base }: ArrayRowsProps) {
  const [open, setOpen] = useState(false);
  const [entryError, setEntryError] = useState<string | undefined>(undefined);
  const reading = useLiveValue(array.node);
  const text = useNodeText(reading);
  const handle = useMeteredWrite(array.writeNode);
  const drafting = useRowDraft(handle);
  const { draft, stage } = drafting;

  const note = readOnlyNoteOf(array.node, place.underMark === true);
  const off = useWriteOff(note ?? reading.disabledReason, handle.status).reason;
  const showsGrid = open && text.message === undefined;
  const error = draft?.error ?? entryError;

  const write = (cell: GridCell, value: unknown) => {
    void handle.write(new Map([[cell, value]]));
  };

  return (
    <>
      <RowFrame
        place={place}
        state={reading.state}
        typeLabel={array.typeLabel}
        toggle={{
          open,
          name: `${array.node.path}, ${array.summary}`,
          onToggle: () => {
            setOpen(!open);
          },
        }}
        value={<SummaryText text={text} summary={array.summary} />}
        continues={showsGrid}
      >
        {note !== undefined && <span className="text-muted-foreground">{note}</span>}
        {note === undefined && reading.state !== RowState.mismatch && (
          <div className="flex items-center gap-3">
            <EditControls
              path={array.node.path}
              disabledReason={reading.disabledReason}
              handle={handle}
              drafting={drafting}
              onStart={() => {
                setOpen(true);
              }}
              targetOf={(values) => array.cellValues(values)}
              extra={<FillMenu array={array} onStage={stage} />}
            />
            <span role="status" className={cn(messageLook, "text-destructive")}>
              {error !== undefined && (
                <>
                  <span aria-hidden="true">✗ </span>
                  {error}
                </>
              )}
            </span>
          </div>
        )}
      </RowFrame>
      {showsGrid && (
        <TableRow data-part="array-grid" className="hover:bg-transparent">
          <TableCell />
          <TableCell colSpan={3} className="pt-0 pb-3" style={{ paddingInlineStart: indentOf(place.depth + 1) }}>
            <ElementGrid
              array={array}
              value={reading.shown}
              stale={text.stale}
              base={base}
              offReason={off}
              draft={draft}
              onStage={stage}
              onWrite={write}
              onEntryError={setEntryError}
            />
          </TableCell>
        </TableRow>
      )}
    </>
  );
}
