import { type LiveReading, useWriteOff, WriteStatus } from "@twincat-ts/react-ui";
import { useId, useState } from "react";

import { GuardedButton, GuardedInput } from "@/components/guarded-controls";
import { InputWithEnd } from "@/components/input-end";
import { messageLook } from "@/components/message-look";
import { cn } from "@/lib/utils";

import { QuickValues } from "../quick-values.tsx";
import type { LiveRowModel } from "../rows/row-model.ts";
import type { MemberDraft } from "./draft-context.ts";
import { DraftEntry } from "./row-draft.ts";

/** Which member the control changes, and in which draft. */
interface DraftControlProps {
  readonly model: LiveRowModel<unknown>;
  readonly reading: LiveReading<unknown>;
  readonly member: MemberDraft;
}

/** A member's box or `Toggle` while its struct is being edited: it fills the draft and writes nothing. */
export function DraftControl({ model, reading, member }: DraftControlProps) {
  const { node, formatter, parser, presets } = model;
  const [typing, setTyping] = useState(false);
  const noteId = useId();
  const key = member.keyOf(node.path);
  const entry = member.draft.entries.get(key);
  const off = useWriteOff(reading.disabledReason, WriteStatus.idle).reason;
  const shown = entry?.shown(model);
  const note = <StagedNote id={noteId} error={typing ? undefined : entry?.error} shown={shown} />;

  if (model.toggled !== undefined) {
    const toggle = () => {
      const before = entry?.parsed.ok === true ? entry.parsed.value : reading.shown;
      const after = model.toggled?.(before);
      member.stage(key, after === reading.shown ? undefined : DraftEntry.picked(after, model));
    };

    return (
      <div className="flex items-center gap-3">
        <GuardedButton name={`Toggle ${node.path} in the draft`} offReason={off} variant="secondary" onPress={toggle}>
          Toggle
        </GuardedButton>
        {note}
      </div>
    );
  }

  if (parser === undefined) {
    return null;
  }

  const menu = (
    <QuickValues
      path={node.path}
      formatter={formatter}
      presets={presets}
      off={off !== undefined}
      onPick={(value) => {
        member.stage(key, DraftEntry.picked(value, model));
      }}
    />
  );

  return (
    <div
      className="flex items-center gap-3"
      onBlur={() => {
        setTyping(false);
      }}
    >
      <InputWithEnd end={menu}>
        <GuardedInput
          name={`New value for ${node.path} in the draft`}
          text={entry?.text ?? ""}
          placeholder={parser.placeholder}
          invalid={!typing && entry?.error !== undefined}
          noteId={noteId}
          offReason={off}
          className="w-48 pr-7 font-mono"
          onText={(text) => {
            setTyping(true);
            member.stage(key, text === "" ? undefined : DraftEntry.typed(text, model));
          }}
        />
      </InputWithEnd>
      {note}
    </div>
  );
}

/** What stands beside a changed member. */
interface StagedNoteProps {
  readonly id: string;
  readonly error: string | undefined;
  /** The value the box's text does not spell out. */
  readonly shown: string | undefined;
}

function StagedNote({ id, error, shown }: StagedNoteProps) {
  if (error !== undefined) {
    return (
      <span id={id} data-part="entry-note" className={cn(messageLook, "text-destructive")}>
        <span aria-hidden="true">✗ </span>
        {error}
      </span>
    );
  }

  return (
    <span id={id} data-part="staged" className={messageLook}>
      {shown !== undefined && (
        <>
          <span aria-hidden="true">→ </span>
          <code className="font-mono">{shown}</code>
        </>
      )}
    </span>
  );
}
