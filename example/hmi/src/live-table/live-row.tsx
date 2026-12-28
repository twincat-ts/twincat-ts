import { briefOf, type LiveReading, RowState, useLiveValue, useNodeText, useWriteOff, WriteControl, type WriteHandle } from "@twincat-ts/react-ui";
import { use } from "react";

import { InputEndContext } from "@/components/input-end";

import { useMeteredWrite } from "../shared/index.ts";
import { readOnlyNoteOf } from "../shared/read-only-marks.ts";
import { MemberDraftContext } from "./draft/draft-context.ts";
import { DraftControl } from "./draft/draft-control.tsx";
import { LiveText } from "./live-text.tsx";
import { NumberBase } from "./number-base.ts";
import { QuickValues } from "./quick-values.tsx";
import { RowFrame, type RowPlace } from "./row-frame.tsx";
import type { LiveRowModel } from "./rows/row-model.ts";
import { ToggleControl } from "./toggle-control.tsx";

/** Lays `WriteControl` out on one line, its message beside the box as `messageLook` places one. */
const editLook = [
  "flex items-center gap-3",
  "[&>:not(form)]:relative [&>:not(form)]:z-1 [&>:not(form)]:-my-20 [&>:not(form)]:min-w-0 [&>:not(form)]:bg-background",
  "**:data-[part=write-line]:flex",
  "**:data-[part=write-line]:shrink-0",
  "**:data-[part=write-line]:items-center",
  "**:data-[part=write-line]:gap-1.5",
  "**:data-error:text-destructive",
  "**:data-[part=feedback-line]:flex",
  "**:data-[part=feedback-line]:items-center",
  "**:data-[part=feedback-line]:gap-1",
  "**:data-[phase=failed]:text-destructive",
].join(" ");

/** Which symbol a row shows, where, and in which base. */
interface LiveRowProps<T> {
  readonly model: LiveRowModel<T>;
  readonly place: RowPlace;
  readonly base: NumberBase;
}

/** One symbol's row: datatype, name, live value and write control; the page states the connection once, so a row speaks up only when it differs. */
export function LiveRow<T>({ model, place, base }: LiveRowProps<T>) {
  const { node, formatter } = model;
  const reading = useLiveValue(node);
  const text = useNodeText(reading, base === NumberBase.hex ? (model.hex ?? formatter) : formatter);
  const full = reading.shown === undefined ? undefined : model.full?.(reading.shown);

  return (
    <RowFrame place={place} state={reading.state} typeLabel={model.typeLabel} value={<LiveText text={text} full={full} />}>
      {reading.state !== RowState.mismatch && <EditCell model={model} reading={reading} underMark={place.underMark === true} />}
    </RowFrame>
  );
}

/** What one row edits. */
interface EditCellProps<T> {
  readonly model: LiveRowModel<T>;
  readonly reading: LiveReading<T>;
  /** Whether the row above already says a mark covers both. */
  readonly underMark: boolean;
}

/** Why the row takes no writes for good; else its control, which fills the draft while the struct above is being edited. */
function EditCell<T>({ model, reading, underMark }: EditCellProps<T>) {
  const member = use(MemberDraftContext);
  const fixed = model.fixedNote ?? readOnlyNoteOf(model.node, underMark);
  if (fixed !== undefined) {
    return <span className="text-muted-foreground">{fixed}</span>;
  }

  return member === undefined ? (
    <WriteCell model={model} reading={reading} />
  ) : (
    <DraftControl model={model} reading={reading} member={member} />
  );
}

/** What one row writes. */
type WriteCellProps<T> = Pick<EditCellProps<T>, "model" | "reading">;

/** The row's own write control, with the value it is sending once that takes long enough to show. */
function WriteCell<T>({ model, reading }: WriteCellProps<T>) {
  const handle = useMeteredWrite(model.node);
  const target = handle.status.target;

  return (
    <div className="flex items-center gap-3">
      <EditControl model={model} reading={reading} handle={handle} />
      {target !== undefined && (
        <span>
          Sending → <code className="font-mono">{briefOf(model.formatter, target)}</code>
        </span>
      )}
    </div>
  );
}

/** What one row writes, and through which handle. */
interface EditControlProps<T> extends WriteCellProps<T> {
  readonly handle: WriteHandle<T>;
}

/** A box with its menu of quick values, or a `Toggle` button on a type with two values. */
function EditControl<T>({ model, reading, handle }: EditControlProps<T>) {
  const { node, formatter, parser, presets } = model;
  const off = useWriteOff(reading.disabledReason, handle.status).reason !== undefined;

  const toggled = model.toggled?.bind(model);
  if (toggled !== undefined) {
    return <ToggleControl path={node.path} reading={reading} toggled={toggled} handle={handle} />;
  }

  if (parser === undefined) {
    return null;
  }

  const menu = (
    <QuickValues
      path={node.path}
      formatter={formatter}
      presets={presets}
      off={off}
      onPick={(value) => {
        void handle.write(value);
      }}
    />
  );

  return (
    <InputEndContext value={presets.length === 0 ? null : menu}>
      <WriteControl
        className={editLook}
        path={node.path}
        formatter={formatter}
        parser={parser}
        disabledReason={reading.disabledReason}
        // A marked row draws its note instead of a control.
        readOnlyNote={undefined}
        handle={handle}
      />
    </InputEndContext>
  );
}
