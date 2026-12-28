import { useRef } from "react";

import { WritePhase, type WriteStatus } from "../rules/shared/write-status.ts";
import { ButtonIntent } from "./control-props.ts";
import { GuardedButton } from "./guarded-controls.tsx";

/** Elements that take focus from the keyboard. */
const focusableSelector = "button, input, select, textarea, a[href], [tabindex]:not([tabindex='-1'])";

/** What the line shows and what its dismiss button calls. */
interface WriteFeedbackProps<T> {
  readonly status: WriteStatus<T>;
  /** Clears the line and focuses the control that started the write; false when that control is gone. */
  readonly onDismiss: () => boolean;
}

/** The inline line under a row after a failed or unconfirmed write, with its dismiss button. */
export function WriteFeedback<T>({ status, onDismiss }: WriteFeedbackProps<T>) {
  const box = useRef<HTMLDivElement>(null);
  const feedback = status.feedback;
  const glyph = status.phase === WritePhase.failed ? "✗" : "ⓘ";

  const dismiss = () => {
    const restored = onDismiss();
    if (restored || box.current?.contains(document.activeElement) !== true) {
      return;
    }

    nearestControl(box.current)?.focus();
  };

  return (
    <div ref={box} data-part="write-feedback" role="status">
      {feedback !== undefined && (
        // A supplied button may render block elements, which a <p> can't hold.
        <div data-part="feedback-line" data-phase={status.phase}>
          <span aria-hidden="true">{glyph}</span> {feedback}{" "}
          <GuardedButton name={`Dismiss: ${feedback}`} intent={ButtonIntent.dismiss} offReason={undefined} onPress={dismiss}>
            dismiss
          </GuardedButton>
        </div>
      )}
    </div>
  );
}

/** The first control beside the line in its container, so focus never drops to the page. */
function nearestControl(box: HTMLElement): HTMLElement | undefined {
  const controls = box.parentElement?.querySelectorAll<HTMLElement>(focusableSelector) ?? [];
  return Array.from(controls).find((control) => !box.contains(control));
}
