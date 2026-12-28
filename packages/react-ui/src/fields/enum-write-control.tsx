import { useState } from "react";

import type { WriteHandle } from "../hooks/use-write.ts";
import { useWriteOff } from "../hooks/use-write-off.ts";
import type { EnumRowModel } from "../rules/enums/enum-row-model.ts";
import type { EnumValue } from "../rules/enums/enum-type.ts";
import { ButtonIntent } from "./control-props.ts";
import { GuardedButton, GuardedSelect } from "./guarded-controls.tsx";
import { WriteControl } from "./write-control.tsx";

/** What the dropdown shows while no member is chosen. */
const placeholder = "Choose a member";

/** What an enum's write controls write, and why they are off. */
export interface EnumWriteControlProps {
  readonly model: EnumRowModel;
  /** The value the row shows, which presses its member's segment; `undefined` while it shows none. */
  readonly shown: EnumValue | undefined;
  /** Why the row takes no writes, from its live reading; `undefined` while it does. */
  readonly disabledReason: string | undefined;
  /** The PLC's read-only note from `ReadOnlyMarks`, or `undefined` while no mark covers the node; it outranks `disabledReason`, because it never clears. */
  readonly readOnlyNote: string | undefined;
  readonly handle: WriteHandle<EnumValue>;
  /** Passed to the root element. */
  readonly className?: string | undefined;
}

/** A member picker beside the `Raw` input: a dropdown that fills that input from four members, write buttons below that. */
export function EnumWriteControl(props: EnumWriteControlProps) {
  const { model, shown, disabledReason, readOnlyNote, handle, className } = props;
  const [entry, setEntry] = useState("");
  const off = useWriteOff(readOnlyNote ?? disabledReason, handle.status).reason;
  const path = model.node.path;
  const options = model.members.map((member) => ({ value: member.label, label: model.formatter.text(member.value) }));

  return (
    <div className={className} data-part="enum-writes">
      {model.usesDropdown ? (
        <GuardedSelect
          name={`Member to enter in the Raw input of ${path}`}
          value={model.choiceOf(entry)}
          options={options}
          placeholder={placeholder}
          offReason={off}
          onChoose={(label) => {
            setEntry(model.entryOf(label));
          }}
        />
      ) : (
        <div data-part="enum-segments" role="group" aria-label={`Members of ${model.type.name}`}>
          {model.members.map((member) => (
            <GuardedButton
              key={member.label}
              name={model.writeName(member.value)}
              intent={ButtonIntent.preset}
              offReason={off}
              reasonShown={readOnlyNote !== undefined}
              pressed={shown === undefined ? undefined : shown === member.value}
              onPress={() => {
                void handle.write(member.value);
              }}
            >
              {member.label}
            </GuardedButton>
          ))}
        </div>
      )}
      <div data-part="enum-raw">
        <span data-part="enum-raw-label" aria-hidden="true">
          Raw
        </span>
        <WriteControl
          path={path}
          formatter={model.formatter}
          parser={model.parser}
          disabledReason={disabledReason}
          readOnlyNote={readOnlyNote}
          handle={handle}
          text={entry}
          onTextChange={setEntry}
        />
      </div>
    </div>
  );
}
