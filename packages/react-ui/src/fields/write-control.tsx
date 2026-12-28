import { useId, useState } from "react";

import type { WriteHandle } from "../hooks/use-write.ts";
import { useWriteOff } from "../hooks/use-write-off.ts";
import { FreeEntry } from "../rules/shared/free-entry.ts";
import type { Preset } from "../rules/shared/preset.ts";
import type { ValueFormatter } from "../rules/shared/value-formatter.ts";
import type { ValueParser } from "../rules/shared/value-parser.ts";
import { ButtonIntent } from "./control-props.ts";
import { GuardedButton, GuardedInput } from "./guarded-controls.tsx";
import { WriteFeedback } from "./write-feedback.tsx";

/** What a write control writes, and how it reads and names values. */
export interface WriteControlProps<T> {
  /** The path written, as the controls' names state it. */
  readonly path: string;
  readonly formatter: ValueFormatter<T>;
  readonly parser: ValueParser<T>;
  readonly presets?: readonly Preset<T>[];
  /** Why the row takes no writes, from its live reading; `undefined` while it does. */
  readonly disabledReason: string | undefined;
  /** The PLC's read-only note from `ReadOnlyMarks`, or `undefined` while no mark covers the node; it outranks `disabledReason`, because it never clears. */
  readonly readOnlyNote: string | undefined;
  readonly handle: WriteHandle<T>;
  /** The input's text, for a row that also fills it from another control; the control keeps its own otherwise. */
  readonly text?: string;
  /** Called with each edit of the input, alongside `text`. */
  readonly onTextChange?: (text: string) => void;
  /** Passed to the root element. */
  readonly className?: string | undefined;
}

/** Presets, a free-entry input and its `Write` button, with the write result and, once typing stops, the inline entry error. */
export function WriteControl<T>(props: WriteControlProps<T>) {
  const { path, formatter, parser, presets = [], disabledReason, readOnlyNote, handle, className } = props;
  const [ownText, setOwnText] = useState("");
  const [typing, setTyping] = useState(false);
  const text = props.text ?? ownText;
  const setText = props.onTextChange ?? setOwnText;
  const noteId = useId();
  const entry = new FreeEntry(text, parser);
  const rowReason = readOnlyNote ?? disabledReason;
  const rowOff = useWriteOff(rowReason, handle.status).reason;
  const noteShown = readOnlyNote !== undefined;
  const writeOff = rowOff ?? entry.blockedReason;
  const error = typing ? undefined : entry.error;
  const note = error ?? entry.hint;

  const edit = (edited: string) => {
    setTyping(true);
    setText(edited);
  };

  const checkEntry = () => {
    setTyping(false);
  };

  const submit = () => {
    checkEntry();
    const value = entry.value;
    if (writeOff !== undefined || value === undefined) {
      return;
    }

    void handle.write(value);
  };

  return (
    <div className={className} data-part="write-control">
      <form
        data-part="write-line"
        onBlur={checkEntry}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {presets.map((preset) => (
          <GuardedButton
            key={preset.label}
            name={preset.writeName(path, formatter)}
            intent={ButtonIntent.preset}
            offReason={rowOff}
            reasonShown={noteShown}
            onPress={() => {
              void handle.write(preset.value);
            }}
          >
            {preset.label}
          </GuardedButton>
        ))}
        <GuardedInput
          name={`New value for ${path}`}
          text={text}
          placeholder={parser.placeholder}
          invalid={error !== undefined}
          noteId={note === undefined ? undefined : noteId}
          offReason={rowOff}
          reasonShown={noteShown}
          onText={edit}
        />
        <GuardedButton
          name={entry.writeName(path, formatter)}
          intent={ButtonIntent.write}
          offReason={writeOff}
          reasonShown={noteShown || rowReason === undefined}
          onPress={submit}
        >
          Write
        </GuardedButton>
        {noteShown && <span data-part="read-only-note">{readOnlyNote}</span>}
      </form>
      {note !== undefined && (
        <p id={noteId} data-part="entry-note" data-error={error !== undefined || undefined}>
          {error !== undefined && <span aria-hidden="true">✗ </span>}
          {note}
        </p>
      )}
      <WriteFeedback status={handle.status} onDismiss={handle.dismiss} />
    </div>
  );
}
