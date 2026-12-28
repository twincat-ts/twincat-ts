// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { useFocusReturn } from "./use-focus-return.ts";

/** A control that swaps for an editor while open, as a row's `Edit` does. */
function Opener() {
  const [open, setOpen] = useState(false);
  const opener = useFocusReturn<HTMLButtonElement>();

  if (open) {
    return (
      <button
        type="button"
        onClick={() => {
          opener.restore();
          setOpen(false);
        }}
      >
        close
      </button>
    );
  }

  return (
    <button
      ref={opener.ref}
      type="button"
      onClick={() => {
        setOpen(true);
      }}
    >
      open
    </button>
  );
}

/** A control that stays on the page while its editor closes beside it. */
function StayingOpener() {
  const opener = useFocusReturn<HTMLButtonElement>();

  return (
    <>
      <button ref={opener.ref} type="button">
        open
      </button>
      <button type="button" onClick={opener.restore}>
        close
      </button>
    </>
  );
}

function press(button: HTMLElement | undefined): void {
  act(() => {
    button?.click();
  });
}

describe("useFocusReturn", () => {
  afterEach(() => {
    cleanup();
  });

  it("focuses an opener still on the page at once", () => {
    const view = render(<StayingOpener />);
    const [opener, close] = view.getAllByRole("button");

    press(close);

    expect(document.activeElement).toBe(opener);
  });

  it("focuses the opener as soon as it renders again", () => {
    const view = render(<Opener />);

    press(view.getByRole("button"));
    press(view.getByRole("button"));

    expect(view.getByRole("button").textContent).toBe("open");
    expect(document.activeElement).toBe(view.getByRole("button"));
  });
});
