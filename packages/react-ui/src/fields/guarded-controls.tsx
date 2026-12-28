import { type ReactNode, useId } from "react";

import type { ButtonIntent, FieldSelectOption } from "./control-props.ts";
import { useFieldComponents } from "./field-components.tsx";

/** The element `aria-describedby` names; a `hidden` element still describes, so this takes no CSS. */
function OffReason({ id, reason }: { readonly id: string; readonly reason: string | undefined }) {
  if (reason === undefined) {
    return null;
  }

  return (
    <span id={id} hidden>
      {reason}
    </span>
  );
}

/** What a `GuardedButton` shows, says and does. */
interface GuardedButtonProps {
  /** The full accessible name; it starts with the visible text. */
  readonly name: string;
  readonly intent: ButtonIntent;
  /** Why the button is off, or `undefined` while it works. */
  readonly offReason: string | undefined;
  /** True when `offReason` already shows on screen, so the button gives no hover text for it. */
  readonly reasonShown?: boolean;
  /** The pressed state, for an enum member. */
  readonly pressed?: boolean | undefined;
  /** Runs on a click while the button is on. */
  readonly onPress: () => void;
  readonly children: ReactNode;
}

/** The supplied `Button` with the off state as standard attributes, its reason beside it, and clicks dropped while off. */
export function GuardedButton(props: GuardedButtonProps) {
  const { name, intent, offReason, reasonShown = false, pressed, onPress, children } = props;
  const { Button } = useFieldComponents();
  const reasonId = useId();
  const off = offReason !== undefined;

  const press = () => {
    if (off) {
      return;
    }

    onPress();
  };

  return (
    <>
      <Button
        type="button"
        data-intent={intent}
        aria-label={name}
        aria-pressed={pressed}
        aria-disabled={off || undefined}
        aria-describedby={off ? reasonId : undefined}
        title={reasonShown ? undefined : offReason}
        onClick={press}
      >
        {children}
      </Button>
      <OffReason id={reasonId} reason={offReason} />
    </>
  );
}

/** What a `GuardedInput` holds, says and does. */
interface GuardedInputProps {
  /** The full accessible name. */
  readonly name: string;
  readonly text: string;
  readonly placeholder: string | undefined;
  readonly invalid: boolean;
  /** The element with the inline note, or `undefined` while none shows. */
  readonly noteId: string | undefined;
  /** Why the input is off, or `undefined` while it works. */
  readonly offReason: string | undefined;
  /** True when `offReason` already shows on screen, so the input gives no hover text for it. */
  readonly reasonShown: boolean;
  /** Runs on an edit while the input is on. */
  readonly onText: (text: string) => void;
}

/** The supplied `Input` with the off state as standard attributes, its reason beside it, and edits dropped while off. */
export function GuardedInput({ name, text, placeholder, invalid, noteId, offReason, reasonShown, onText }: GuardedInputProps) {
  const { Input } = useFieldComponents();
  const reasonId = useId();
  const off = offReason !== undefined;
  const described = [noteId, off ? reasonId : undefined].filter((id) => id !== undefined);

  return (
    <>
      <Input
        value={text}
        placeholder={placeholder}
        aria-label={name}
        aria-invalid={invalid || undefined}
        aria-disabled={off || undefined}
        aria-describedby={described.length === 0 ? undefined : described.join(" ")}
        title={reasonShown ? undefined : offReason}
        readOnly={off}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => {
          if (off) {
            return;
          }

          onText(event.target.value);
        }}
      />
      <OffReason id={reasonId} reason={offReason} />
    </>
  );
}

/** What a `GuardedSelect` offers, says and does. */
interface GuardedSelectProps {
  /** The full accessible name. */
  readonly name: string;
  readonly value: string;
  readonly options: readonly FieldSelectOption[];
  readonly placeholder: string;
  /** Why the dropdown is off, or `undefined` while it works. */
  readonly offReason: string | undefined;
  /** Runs on a choice while the dropdown is on. */
  readonly onChoose: (value: string) => void;
}

/** The supplied `Select` with its reason beside it, and choices dropped while off. */
export function GuardedSelect({ name, value, options, placeholder, offReason, onChoose }: GuardedSelectProps) {
  const { Select } = useFieldComponents();
  const reasonId = useId();
  const off = offReason !== undefined;

  const choose = (chosen: string) => {
    if (off) {
      return;
    }

    onChoose(chosen);
  };

  return (
    <>
      <Select
        value={value}
        options={options}
        placeholder={placeholder}
        aria-label={name}
        aria-describedby={off ? reasonId : undefined}
        offReason={offReason}
        onValueChange={choose}
      />
      <OffReason id={reasonId} reason={offReason} />
    </>
  );
}
