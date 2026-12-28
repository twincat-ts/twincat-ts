import { type ReactNode, type Ref, useId } from "react";

import { type ButtonVariant, OffButton, OffInput, pressedVariant } from "./field-components.tsx";

/** The element `aria-describedby` names while a control is off; a `hidden` element still describes. */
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

/** What a demo-drawn `GuardedButton` shows, says and does. */
export interface GuardedButtonProps {
  /** The full accessible name, such as `Walk next: write one TRUE, one position on, to MAIN.flags`. */
  readonly name: string;
  /** Why the button is off, or `undefined` while it works. */
  readonly offReason: string | undefined;
  /** The hover text while off, when it differs from `offReason`. */
  readonly tooltip?: string | undefined;
  /** True when `offReason` already shows on screen, so the button gives no hover text for it. */
  readonly reasonShown?: boolean;
  /** The pressed state of a toggle, such as a bit cell. */
  readonly pressed?: boolean | undefined;
  /** Whether the region a disclosure toggle controls is open. */
  readonly expanded?: boolean | undefined;
  /** The stock variant; `secondary` or `outline` by `pressed` on a toggle, `outline` otherwise. */
  readonly variant?: ButtonVariant;
  /** False for a cell that shows a PLC value, which turns off without dimming. */
  readonly dim?: boolean;
  readonly className?: string | undefined;
  readonly ref?: Ref<HTMLButtonElement> | undefined;
  /** Runs on a click or Enter while the button is on. */
  readonly onPress: () => void;
  readonly children: ReactNode;
}

/** A button the demo draws itself, with the off attributes the fields set, its reason beside it, and presses dropped while off. */
export function GuardedButton(props: GuardedButtonProps) {
  const { name, offReason, tooltip, reasonShown = false, pressed, expanded, dim, className, ref, onPress, children } = props;
  const reasonId = useId();
  const off = offReason !== undefined;
  const variant = props.variant ?? pressedVariant(pressed === true);

  return (
    <>
      <OffButton
        ref={ref}
        type="button"
        variant={variant}
        dim={dim}
        className={className}
        aria-label={name}
        aria-pressed={pressed}
        aria-expanded={expanded}
        aria-disabled={off || undefined}
        aria-describedby={off ? reasonId : undefined}
        title={off && !reasonShown ? (tooltip ?? offReason) : undefined}
        onClick={() => {
          if (off) {
            return;
          }

          onPress();
        }}
      >
        {children}
      </OffButton>
      <OffReason id={reasonId} reason={offReason} />
    </>
  );
}

/** What a demo-drawn `GuardedInput` holds, says and does. */
export interface GuardedInputProps {
  /** The full accessible name, such as `New value for MAIN.ints.s8`. */
  readonly name: string;
  readonly text: string;
  readonly invalid: boolean;
  /** What the empty input shows in grey. */
  readonly placeholder?: string | undefined;
  /** The element with the inline note, or `undefined` while none shows. */
  readonly noteId?: string | undefined;
  /** Why the input is off, or `undefined` while it works. */
  readonly offReason: string | undefined;
  /** True when `offReason` already shows on screen, so the input gives no hover text for it. */
  readonly reasonShown?: boolean;
  readonly className?: string | undefined;
  readonly ref?: Ref<HTMLInputElement> | undefined;
  /** Runs on an edit while the input is on. */
  readonly onText: (text: string) => void;
  /** Runs on Enter while the input is on. */
  readonly onEnter?: () => void;
}

/** An input the demo draws itself, with the off attributes the fields set, its reason beside it, and edits and Enter dropped while off. */
export function GuardedInput(props: GuardedInputProps) {
  const { name, text, invalid, placeholder, noteId, offReason, reasonShown = false, className, ref, onText, onEnter } = props;
  const reasonId = useId();
  const off = offReason !== undefined;
  const described = [noteId, off ? reasonId : undefined].filter((id) => id !== undefined);

  return (
    <>
      <OffInput
        ref={ref}
        value={text}
        placeholder={placeholder}
        className={className}
        aria-label={name}
        aria-invalid={invalid || undefined}
        aria-disabled={off || undefined}
        aria-describedby={described.length === 0 ? undefined : described.join(" ")}
        title={off && !reasonShown ? offReason : undefined}
        readOnly={off}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => {
          if (off) {
            return;
          }

          onText(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || (!off && onEnter === undefined)) {
            return;
          }

          // An `onEnter` that moves focus to a button would let the same key press it.
          event.preventDefault();
          if (off) {
            return;
          }

          onEnter?.();
        }}
      />
      <OffReason id={reasonId} reason={offReason} />
    </>
  );
}
