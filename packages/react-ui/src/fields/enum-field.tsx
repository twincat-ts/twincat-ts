import { useLiveValue } from "../hooks/use-live-value.ts";
import { useNodeText } from "../hooks/use-node-text.ts";
import { useWrite, type WriteTiming } from "../hooks/use-write.ts";
import type { EnumRowModel } from "../rules/enums/enum-row-model.ts";
import { RowState } from "../rules/shared/row-state.ts";
import { EnumWriteControl } from "./enum-write-control.tsx";
import { FieldRow } from "./field-row.tsx";
import { valueNoteOf } from "./value-note.ts";

/** One enum value: its model and how its writes are timed. */
export interface EnumFieldProps {
  readonly model: EnumRowModel;
  /** How writes are timed, so a write with no change notified reads as unconfirmed. */
  readonly timing?: WriteTiming | undefined;
  /** The name beside the value; the node's path by default. */
  readonly label?: string | undefined;
  /** Passed to the root element. */
  readonly className?: string | undefined;
}

/** A ready-made row for one enum: its state, its member and number or why none shows, and its write controls. */
export function EnumField({ model, timing, label, className }: EnumFieldProps) {
  const { node, formatter } = model;
  const reading = useLiveValue(node);
  const handle = useWrite(node, timing);
  const text = useNodeText(reading, formatter);

  return (
    <FieldRow
      label={label ?? node.path}
      reading={reading}
      text={text}
      formatter={formatter}
      target={handle.status.target}
      className={className}
    >
      {reading.state !== RowState.mismatch && (
        <EnumWriteControl
          model={model}
          shown={reading.shown}
          disabledReason={reading.disabledReason}
          readOnlyNote={valueNoteOf(node)}
          handle={handle}
        />
      )}
    </FieldRow>
  );
}
