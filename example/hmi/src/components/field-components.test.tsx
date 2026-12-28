// @vitest-environment jsdom
import { accept, FieldComponentsProvider, type Parsed, Preset, reject, type ValueFormatter, type ValueParser, WriteControl, type WriteHandle, WriteStatus } from "@twincat-ts/react-ui";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";

import { FieldButton, FieldInput, FieldSelect } from "./field-components.tsx";

const stopped = "Disabled while the PLC is stopped.";

afterEach(() => {
  cleanup();
});

/** A parser for whole numbers. */
class WholeParser implements ValueParser<number> {
  parse(entry: string): Parsed<number> {
    const value = Number(entry);
    return entry === "" || !Number.isInteger(value) ? reject("Not a whole number.") : accept(value);
  }
}

const decimal: ValueFormatter<number> = { text: (value) => String(value) };

/** The package's `WriteControl` drawn with `FieldButton`, off because the PLC is stopped. */
function renderStopped(handle: WriteHandle<number>) {
  return render(
    <TooltipProvider>
      <FieldComponentsProvider Button={FieldButton} Input={FieldInput}>
        <WriteControl
          path="MAIN.ints.s8"
          formatter={decimal}
          parser={new WholeParser()}
          presets={[new Preset("max", 127)]}
          disabledReason={stopped}
          readOnlyNote={undefined}
          handle={handle}
          text="5"
        />
      </FieldComponentsProvider>
    </TooltipProvider>,
  );
}

/** The open tooltip holding `text`, or null while none shows. */
function openTooltip(text: string): HTMLElement | null {
  return screen.queryByText(text, { selector: "[data-slot=tooltip-content]" });
}

describe("FieldButton in the package's WriteControl", () => {
  let errors: MockInstance<typeof console.error>;
  let warnings: MockInstance<typeof console.warn>;

  beforeEach(() => {
    errors = vi.spyOn(console, "error");
    warnings = vi.spyOn(console, "warn");
  });

  afterEach(() => {
    expect(errors.mock.calls).toEqual([]);
    expect(warnings.mock.calls).toEqual([]);
    errors.mockRestore();
    warnings.mockRestore();
  });

  it("picks each field button's stock variant from its intent", () => {
    renderStopped({ status: WriteStatus.failed("ADS error 1793."), write: vi.fn(), dismiss: vi.fn() });

    expect(screen.getByRole("button", { name: /^Write max/ }).className).toContain("border-border");
    expect(screen.getByRole("button", { name: /^Write 5/ }).className).toContain("bg-secondary");
    expect(screen.getByRole("button", { name: /^Dismiss/ }).className).toContain("hover:bg-muted");
  });

  it("keeps an off Write button reachable by Tab, off by aria-disabled alone, with its reason and intent", async () => {
    const user = userEvent.setup();
    renderStopped({ status: WriteStatus.idle, write: vi.fn(), dismiss: vi.fn() });
    const button = screen.getByRole("button", { name: /^Write 5 to MAIN\.ints\.s8/ });

    await user.tab();
    await user.tab();
    await user.tab();

    expect(document.activeElement).toBe(button);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.hasAttribute("disabled")).toBe(false);
    expect(button.getAttribute("data-intent")).toBe("write");
    expect(button.hasAttribute("title")).toBe(false);

    const describedBy = button.getAttribute("aria-describedby") ?? "";
    const reasons = describedBy.split(" ").map((id) => document.getElementById(id)?.textContent);

    expect(reasons).toEqual([stopped]);
  });

  it("sends no write on a click or on Enter while off", async () => {
    const user = userEvent.setup();
    const write = vi.fn();
    renderStopped({ status: WriteStatus.idle, write, dismiss: vi.fn() });
    const preset = screen.getByRole("button", { name: /^Write max/ });
    const button = screen.getByRole("button", { name: /^Write 5/ });

    await user.click(preset);
    await user.click(button);
    button.focus();
    await user.keyboard("{Enter}");

    expect(write).not.toHaveBeenCalled();
  });

  it("opens the stock tooltip with the reason on hover and on keyboard focus", async () => {
    const user = userEvent.setup();
    renderStopped({ status: WriteStatus.idle, write: vi.fn(), dismiss: vi.fn() });
    const button = screen.getByRole("button", { name: /^Write 5/ });

    await user.hover(button);
    await waitFor(() => {
      expect(openTooltip(stopped)).not.toBeNull();
    });

    await user.unhover(button);
    await waitFor(() => {
      expect(openTooltip(stopped)).toBeNull();
    });

    await user.tab();
    await user.tab();
    await user.tab();

    expect(document.activeElement).toBe(button);
    await waitFor(() => {
      expect(openTooltip(stopped)).not.toBeNull();
    });
  });
});

describe("FieldInput in the package's WriteControl", () => {
  it("stays focusable while off, off by aria-disabled and readOnly alone, with the stock off look", async () => {
    const user = userEvent.setup();
    renderStopped({ status: WriteStatus.idle, write: vi.fn(), dismiss: vi.fn() });
    const input = screen.getByRole<HTMLInputElement>("textbox", { name: "New value for MAIN.ints.s8" });

    await user.tab();
    await user.tab();

    expect(document.activeElement).toBe(input);
    expect(input.getAttribute("aria-disabled")).toBe("true");
    expect(input.readOnly).toBe(true);
    expect(input.disabled).toBe(false);
    expect(input.hasAttribute("title")).toBe(false);
    expect(input.className).toContain("aria-disabled:opacity-50");
    expect(input.className).toContain("aria-disabled:cursor-not-allowed");
    expect(input.className).not.toContain("aria-disabled:pointer-events-none");
  });

  it("drops edits and Enter while off", async () => {
    const user = userEvent.setup();
    const write = vi.fn();
    renderStopped({ status: WriteStatus.idle, write, dismiss: vi.fn() });
    const input = screen.getByRole<HTMLInputElement>("textbox", { name: "New value for MAIN.ints.s8" });

    await user.type(input, "7{Enter}");

    expect(input.value).toBe("5");
    expect(write).not.toHaveBeenCalled();
  });

  it("opens the stock tooltip with the reason on hover and on keyboard focus", async () => {
    const user = userEvent.setup();
    renderStopped({ status: WriteStatus.idle, write: vi.fn(), dismiss: vi.fn() });
    const input = screen.getByRole("textbox", { name: "New value for MAIN.ints.s8" });

    await user.hover(input);
    await waitFor(() => {
      expect(openTooltip(stopped)).not.toBeNull();
    });

    await user.unhover(input);
    await waitFor(() => {
      expect(openTooltip(stopped)).toBeNull();
    });

    await user.tab();
    await user.tab();

    expect(document.activeElement).toBe(input);
    await waitFor(() => {
      expect(openTooltip(stopped)).not.toBeNull();
    });
  });
});

describe("FieldSelect", () => {
  const options = [
    { value: "0", label: "Red (0)" },
    { value: "1", label: "Green (1)" },
  ];

  it("shows the placeholder while nothing is selected, and the chosen member's label once one is", () => {
    const { rerender } = render(
      <FieldSelect value="" onValueChange={vi.fn()} options={options} placeholder="Choose a member" aria-label="Member" offReason={undefined} />,
    );
    const trigger = screen.getByRole("combobox", { name: "Member" });

    expect(trigger.textContent).toContain("Choose a member");

    rerender(<FieldSelect value="1" onValueChange={vi.fn()} options={options} placeholder="Choose a member" aria-label="Member" offReason={undefined} />);

    expect(trigger.textContent).toContain("Green (1)");
  });

  it("is natively disabled while off, naming the field's reason element", () => {
    render(
      <FieldSelect value="" onValueChange={vi.fn()} options={options} placeholder="Choose a member" aria-label="Member" aria-describedby="reason" offReason={stopped} />,
    );
    const trigger = screen.getByRole("combobox", { name: "Member" });

    expect(trigger.hasAttribute("disabled")).toBe(true);
    expect(trigger.getAttribute("aria-describedby")).toBe("reason");
  });

  it("keeps its text out of a selection, like every other control", () => {
    render(<FieldSelect value="1" onValueChange={vi.fn()} options={options} placeholder="Choose a member" aria-label="Member" offReason={undefined} />);

    expect(screen.getByRole("combobox", { name: "Member" }).className).toContain("select-none");
  });
});
