import { type DraftWriteNode, StructDraft, useLiveValue, useNodeText } from "@twincat-ts/react-ui";
import { use, useState } from "react";

import { useMeteredWrite } from "../shared/index.ts";
import { readOnlyMarks, readOnlyNoteOf } from "../shared/read-only-marks.ts";
import { ArrayRows } from "./array/array-rows.tsx";
import { MemberDraftContext } from "./draft/draft-context.ts";
import { EditControls } from "./draft/edit-controls.tsx";
import { useRowDraft } from "./draft/use-row-draft.ts";
import { LiveRow } from "./live-row.tsx";
import { SummaryText } from "./live-text.tsx";
import type { NumberBase } from "./number-base.ts";
import { RowFrame, type RowPlace, type RowToggle } from "./row-frame.tsx";
import { ArrayRow } from "./rows/array-row.ts";
import { BranchRow } from "./rows/branch-row.ts";
import type { TableEntry } from "./rows/table-entry.ts";

/** Which entry to draw, where, and in which base. */
interface EntryRowsProps<E> {
  readonly entry: E;
  readonly place: RowPlace;
  readonly base: NumberBase;
}

/** One entry as its table rows: its own, and the ones below it while it is open. */
export function EntryRows({ entry, place, base }: EntryRowsProps<TableEntry>) {
  if (entry instanceof ArrayRow) {
    return <ArrayRows array={entry} place={place} base={base} />;
  }

  if (entry instanceof BranchRow) {
    return <BranchRows entry={entry} place={place} base={base} />;
  }

  return <LiveRow model={entry} place={place} base={base} />;
}

/** A struct or list: its row, with `Edit` where one write can carry it, and its entries while open. */
function BranchRows({ entry, place, base }: EntryRowsProps<BranchRow>) {
  const { draftNode } = entry;

  return draftNode === undefined ? (
    <PlainBranch entry={entry} place={place} base={base} />
  ) : (
    <DraftedBranch entry={entry} place={place} base={base} draftNode={draftNode} />
  );
}

/** A branch with no write of its own; it reads nothing until it opens. */
function PlainBranch({ entry, place, base }: EntryRowsProps<BranchRow>) {
  const [open, setOpen] = useState(false);
  const note = readOnlyNoteOf(entry.node, place.underMark === true);

  return (
    <>
      <RowFrame
        place={place}
        typeLabel={entry.typeLabel}
        toggle={toggleOf(entry, open, setOpen)}
        value={<span className="text-muted-foreground">{entry.summary}</span>}
      >
        {note !== undefined && <span className="text-muted-foreground">{note}</span>}
      </RowFrame>
      {open && <Entries branch={entry} depth={place.depth + 1} base={base} />}
    </>
  );
}

/** A struct that takes several member changes as one write; while a struct above is being edited, its members join that draft instead. */
function DraftedBranch({ entry, place, base, draftNode }: EntryRowsProps<BranchRow> & { readonly draftNode: DraftWriteNode }) {
  const [open, setOpen] = useState(false);
  const reading = useLiveValue(entry.node);
  const text = useNodeText(reading);
  const handle = useMeteredWrite(draftNode);
  const drafting = useRowDraft(handle);
  const { draft, stage } = drafting;
  const draftAbove = use(MemberDraftContext);
  const keyOf = (path: string) => path.slice(entry.node.path.length + 1);

  return (
    <>
      <RowFrame
        place={place}
        state={reading.state}
        typeLabel={entry.typeLabel}
        toggle={toggleOf(entry, open, setOpen)}
        value={<SummaryText text={text} summary={entry.summary} />}
      >
        {draftAbove === undefined && (
          <EditControls
            path={entry.node.path}
            disabledReason={reading.disabledReason}
            handle={handle}
            drafting={drafting}
            onStart={() => {
              setOpen(true);
            }}
            targetOf={(values) => new StructDraft([...values].map(([key, value]) => ({ memberPath: key.split("."), value })))}
          />
        )}
      </RowFrame>
      {open && (
        <MemberDraftContext value={draftAbove ?? (draft === undefined ? undefined : { draft, keyOf, stage })}>
          <Entries branch={entry} depth={place.depth + 1} base={base} />
        </MemberDraftContext>
      )}
    </>
  );
}

/** Which branch's entries to draw, and how deep. */
interface EntriesProps {
  readonly branch: BranchRow;
  readonly depth: number;
  readonly base: NumberBase;
}

/** The rows below an open branch, each named by its path below that branch. */
function Entries({ branch, depth, base }: EntriesProps) {
  const underMark = readOnlyMarks.covers(branch.node);

  return branch.entries.map((entry) => {
    const { path } = entry.node;
    const label = path.slice(branch.node.path.length).replace(/^\./, "");
    return <EntryRows key={path} entry={entry} place={{ label, depth, underMark }} base={base} />;
  });
}

function toggleOf(entry: BranchRow, open: boolean, setOpen: (open: boolean) => void): RowToggle {
  return {
    open,
    name: `${entry.node.path}, ${entry.summary}`,
    onToggle: () => {
      setOpen(!open);
    },
  };
}
