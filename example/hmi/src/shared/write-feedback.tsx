import { type MouseEvent, useRef } from "react";
import { WritePhase, type WriteStatus } from "@twincat-ts/react-ui";

import { messageLook } from "@/components/message-look";
import { Button } from "@/components/ui/button";

/** Elements that take focus from the keyboard. */
const focusableSelector = "button, input, select, textarea, a[href], [tabindex]:not([tabindex='-1'])";

/** What the line shows and what its dismiss button calls. */
interface WriteFeedbackProps<T> {
  readonly status: WriteStatus<T>;
  /** Clears the line and focuses the control that started the write; false when that control is gone. */
  readonly onDismiss: () => boolean;
  /** The member the line is about, for a line shown away from that member's control. */
  readonly subject?: string;
}

/** The inline line under a demo-drawn control after a failed or unconfirmed write, with its stock `ghost` dismiss button, which is never off. */
export function WriteFeedback<T>({ status, onDismiss, subject }: WriteFeedbackProps<T>) {
  const box = useRef<HTMLDivElement>(null);
  const feedback = status.feedback;
  const failed = status.phase === WritePhase.failed;
  const glyph = failed ? "✗" : "ⓘ";
  const prefix = subject === undefined ? "" : `${subject}: `;

  const dismiss = (event: MouseEvent<HTMLButtonElement>) => {
    const button = event.currentTarget;
    if (onDismiss() || document.activeElement !== button) {
      return;
    }

    nearestControl(box.current)?.focus();
  };

  return (
    <div ref={box} className={messageLook} role="status">
      {feedback !== undefined && (
        <p data-phase={status.phase} className={failed ? "text-destructive" : undefined}>
          <span aria-hidden="true">{glyph}</span>{" "}
          {subject !== undefined && (
            <>
              <code>{subject}</code>:{" "}
            </>
          )}
          {feedback}{" "}
          <Button type="button" variant="ghost" aria-label={`Dismiss: ${prefix}${feedback}`} onClick={dismiss}>
            dismiss
          </Button>
        </p>
      )}
    </div>
  );
}

/** The first control beside the line in its container, so focus never drops to the page. */
function nearestControl(box: HTMLElement | null): HTMLElement | undefined {
  const controls = box?.parentElement?.querySelectorAll<HTMLElement>(focusableSelector) ?? [];
  return Array.from(controls).find((control) => box?.contains(control) === false);
}
