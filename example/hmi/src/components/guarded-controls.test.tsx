// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import type { SyntheticEvent } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";

import { GuardedButton, GuardedInput } from "./guarded-controls.tsx";

const stopped = "Disabled while the PLC is stopped.";

afterEach(() => {
  cleanup();
});

/** The text of the element `control`'s accessible description names, or undefined without one. */
function reasonOf(control: HTMLElement): string | null | undefined {
  const id = control.getAttribute("aria-describedby");
  return id === null ? undefined : document.getElementById(id)?.textContent;
}

/** The open tooltip holding `text`, or null while none shows. */
function openTooltip(text: string): HTMLElement | null {
  return screen.queryByText(text, { selector: "[data-slot=tooltip-content]" });
}

describe("GuardedButton", () => {
  it("sets the off attributes, names its hidden reason, and stays reachable by Tab", async () => {
    const user = userEvent.setup();
    render(
      <GuardedButton name="Walk next: write to MAIN.flags" offReason={stopped} onPress={vi.fn()}>
        Walk next
      </GuardedButton>,
    );
    const button = screen.getByRole("button", { name: "Walk next: write to MAIN.flags" });

    await user.tab();

    expect(document.activeElement).toBe(button);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.hasAttribute("disabled")).toBe(false);
    expect(button.hasAttribute("title")).toBe(false);
    expect(reasonOf(button)).toBe(stopped);
    expect(document.getElementById(button.getAttribute("aria-describedby") ?? "")?.hidden).toBe(true);
  });

  it("drops clicks and Enter while off, and presses while on", async () => {
    const user = userEvent.setup();
    const press = vi.fn();
    const { rerender } = render(
      <GuardedButton name="All FALSE" offReason={stopped} onPress={press}>
        All FALSE
      </GuardedButton>,
    );
    const button = screen.getByRole("button", { name: "All FALSE" });

    await user.click(button);
    button.focus();
    await user.keyboard("{Enter}");

    expect(press).not.toHaveBeenCalled();

    rerender(
      <GuardedButton name="All FALSE" offReason={undefined} onPress={press}>
        All FALSE
      </GuardedButton>,
    );
    await user.click(button);

    expect(press).toHaveBeenCalledTimes(1);
    expect(button.hasAttribute("aria-disabled")).toBe(false);
    expect(button.hasAttribute("aria-describedby")).toBe(false);
  });

  it("takes `secondary` while pressed and `outline` while not, and skips the dimming when asked", () => {
    render(
      <>
        <GuardedButton name="b0 TRUE" offReason={stopped} pressed dim={false} onPress={vi.fn()}>
          1
        </GuardedButton>
        <GuardedButton name="b1 FALSE" offReason={stopped} pressed={false} onPress={vi.fn()}>
          0
        </GuardedButton>
      </>,
    );
    const on = screen.getByRole("button", { name: "b0 TRUE" });
    const off = screen.getByRole("button", { name: "b1 FALSE" });

    expect(on.getAttribute("aria-pressed")).toBe("true");
    expect(on.className).toContain("bg-secondary");
    expect(on.className).toContain("aria-disabled:cursor-not-allowed");
    expect(on.className).not.toContain("aria-disabled:opacity-50");
    expect(off.className).toContain("border-border");
    expect(off.className).toContain("aria-disabled:opacity-50");
  });

  it("passes a disclosure toggle's open state on as aria-expanded, and sets none on a plain button", () => {
    render(
      <>
        <GuardedButton name="Close MAIN.draft.n" offReason={undefined} variant="outline" expanded onPress={vi.fn()}>
          Close
        </GuardedButton>
        <GuardedButton name="Edit MAIN.draft.m" offReason={stopped} variant="outline" expanded={false} onPress={vi.fn()}>
          Edit
        </GuardedButton>
        <GuardedButton name="Fill zero" offReason={undefined} onPress={vi.fn()}>
          Fill zero
        </GuardedButton>
      </>,
    );

    expect(screen.getByRole("button", { name: "Close MAIN.draft.n" }).getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("button", { name: "Edit MAIN.draft.m" }).getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByRole("button", { name: "Fill zero" }).hasAttribute("aria-expanded")).toBe(false);
  });

  it("opens the stock tooltip with its reason on focus, and with none while the reason shows on screen", async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <GuardedButton name="Fill zero" offReason={stopped} onPress={vi.fn()}>
          Fill zero
        </GuardedButton>
        <GuardedButton name="Fill flat index" offReason={stopped} reasonShown onPress={vi.fn()}>
          Fill flat index
        </GuardedButton>
      </TooltipProvider>,
    );

    await user.tab();
    await waitFor(() => {
      expect(openTooltip(stopped)).not.toBeNull();
    });

    await user.tab();
    await waitFor(() => {
      expect(openTooltip(stopped)).toBeNull();
    });
    expect(reasonOf(screen.getByRole("button", { name: "Fill flat index" }))).toBe(stopped);
  });
});

describe("GuardedInput", () => {
  it("drops edits and Enter while off, keeping focus and its reason", async () => {
    const user = userEvent.setup();
    const onText = vi.fn();
    const submit = vi.fn((event: SyntheticEvent) => {
      event.preventDefault();
    });
    render(
      <form onSubmit={submit}>
        <GuardedInput name="New value for MAIN.draft.n" text="4" invalid={false} offReason={stopped} onText={onText} />
      </form>,
    );
    const input = screen.getByRole<HTMLInputElement>("textbox", { name: "New value for MAIN.draft.n" });

    await user.tab();
    await user.type(input, "2{Enter}");

    expect(document.activeElement).toBe(input);
    expect(input.readOnly).toBe(true);
    expect(input.getAttribute("aria-disabled")).toBe("true");
    expect(reasonOf(input)).toBe(stopped);
    expect(onText).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it("passes edits on while on", async () => {
    const user = userEvent.setup();
    const onText = vi.fn();
    render(<GuardedInput name="New value for MAIN.draft.n" text="" invalid={false} offReason={undefined} onText={onText} />);

    await user.type(screen.getByRole("textbox", { name: "New value for MAIN.draft.n" }), "2");

    expect(onText).toHaveBeenCalledWith("2");
  });
});
