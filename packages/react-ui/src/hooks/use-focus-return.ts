import { type RefObject, useEffect, useRef } from "react";

/** The control that opened an editor or form, and the call that moves focus back to it when that closes. */
export interface FocusReturn<E extends HTMLElement> {
  /** Attached to the opening control. */
  readonly ref: RefObject<E | null>;
  /** Focuses the opening control now, or as soon as it renders again. */
  readonly restore: () => void;
}

/** Returns focus to the opening control when its editor or form closes, so focus never drops to the page. */
export function useFocusReturn<E extends HTMLElement>(): FocusReturn<E> {
  const ref = useRef<E>(null);
  const pending = useRef(false);

  useEffect(() => {
    if (!pending.current || ref.current === null) {
      return;
    }

    pending.current = false;
    ref.current.focus();
  });

  const restore = () => {
    if (ref.current !== null) {
      ref.current.focus();
      return;
    }

    pending.current = true;
  };

  return { ref, restore };
}
