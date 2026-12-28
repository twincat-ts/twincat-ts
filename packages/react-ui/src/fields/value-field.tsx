import { useLiveValue } from "../hooks/use-live-value.ts";
import { useNodeText } from "../hooks/use-node-text.ts";
import { useWrite, type WriteTiming } from "../hooks/use-write.ts";
import type { LiveNode } from "../rules/shared/live-node.ts";
import type { Preset } from "../rules/shared/preset.ts";
import { RowState } from "../rules/shared/row-state.ts";
import type { ValueFormatter } from "../rules/shared/value-formatter.ts";
import type { ValueParser } from "../rules/shared/value-parser.ts";
import { FieldRow } from "./field-row.tsx";
import { valueNoteOf } from "./value-note.ts";
import { WriteControl } from "./write-control.tsx";

/** One simple value: its node, how it displays, and how free entry reads. */
export interface ValueFieldProps<T> {
  readonly node: LiveNode<T>;
  readonly formatter: ValueFormatter<T>;
  /** Reads free entry; without one the field draws no write controls. */
  readonly parser?: ValueParser<T> | undefined;
  readonly presets?: readonly Preset<T>[] | undefined;
  /** How writes are timed, so a write with no change notified reads as unconfirmed. */
  readonly timing?: WriteTiming | undefined;
  /** The name beside the value; the node's path by default. */
  readonly label?: string | undefined;
  /** Passed to the root element. */
  readonly className?: string | undefined;
}

/** A ready-made row for one simple value: its state, its value or why none shows, and its write controls. */
export function ValueField<T>({ node, formatter, parser, presets, timing, label, className }: ValueFieldProps<T>) {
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
      {parser !== undefined && reading.state !== RowState.mismatch && (
        <WriteControl
          path={node.path}
          formatter={formatter}
          parser={parser}
          presets={presets}
          disabledReason={reading.disabledReason}
          readOnlyNote={valueNoteOf(node)}
          handle={handle}
        />
      )}
    </FieldRow>
  );
}
