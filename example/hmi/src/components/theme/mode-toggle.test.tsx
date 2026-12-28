// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ModeToggle } from "./mode-toggle.tsx";
import { Theme } from "./theme-choice.ts";
import { ThemeProvider, themeStorageKey } from "./theme-provider.tsx";

const rootClasses = () => [...document.documentElement.classList];

/** Opens the theme menu and picks the item named `label`. */
async function choose(label: string): Promise<void> {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Theme" }));
  await user.click(await screen.findByRole("menuitemradio", { name: label }));
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  render(
    <ThemeProvider>
      <ModeToggle />
    </ThemeProvider>,
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  document.documentElement.className = "";
});

describe("ModeToggle", () => {
  it("puts the chosen scheme's class on <html> and saves the choice", async () => {
    expect(rootClasses()).toEqual([Theme.light]);

    await choose("Dark");

    expect(rootClasses()).toEqual([Theme.dark]);
    expect(window.localStorage.getItem(themeStorageKey)).toBe(Theme.dark);

    await choose("System");

    expect(rootClasses()).toEqual([Theme.light]);
    expect(window.localStorage.getItem(themeStorageKey)).toBe(Theme.system);
  });

  it("checks the current choice in the menu", async () => {
    await choose("Dark");
    await userEvent.setup().click(screen.getByRole("button", { name: "Theme" }));

    const dark = await screen.findByRole("menuitemradio", { name: "Dark" });

    expect(dark.getAttribute("aria-checked")).toBe("true");
  });

  it("still switches the scheme when storage refuses the write", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    });

    await choose("Dark");

    expect(rootClasses()).toEqual([Theme.dark]);
  });
});
