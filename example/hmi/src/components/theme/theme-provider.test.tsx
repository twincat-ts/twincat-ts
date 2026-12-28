// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Theme } from "./theme-choice.ts";
import { ThemeProvider, themeStorageKey, useTheme } from "./theme-provider.tsx";

/** A stand-in for the system's dark-scheme query, whose answer a test can flip. */
class SystemScheme {
  dark: boolean;
  readonly listeners = new Set<() => void>();

  constructor(dark: boolean) {
    this.dark = dark;
  }

  /** The `matchMedia` the page calls, answering from `dark` at the time of the call. */
  readonly matchMedia = () => ({
    matches: this.dark,
    addEventListener: (_type: string, listener: () => void) => this.listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => this.listeners.delete(listener),
  });

  /** Flips the system's preference and tells every listener. */
  prefer(dark: boolean): void {
    this.dark = dark;
    for (const listener of this.listeners) {
      listener();
    }
  }
}

/** Shows the theme the provider holds, as the toggle would read it. */
function ThemeReadout() {
  const { theme } = useTheme();

  return <p>theme {theme}</p>;
}

function renderPage() {
  render(
    <ThemeProvider>
      <ThemeReadout />
    </ThemeProvider>,
  );
}

const rootClasses = () => [...document.documentElement.classList];

let system: SystemScheme;

beforeEach(() => {
  system = new SystemScheme(true);
  vi.stubGlobal("matchMedia", system.matchMedia);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  document.documentElement.className = "";
});

describe("ThemeProvider", () => {
  it("follows the system when nothing is saved", () => {
    renderPage();

    expect(screen.getByText(`theme ${Theme.system}`)).toBeTruthy();
    expect(rootClasses()).toEqual([Theme.dark]);

    act(() => {
      system.prefer(false);
    });

    expect(rootClasses()).toEqual([Theme.light]);
  });

  it("restores the saved choice over the system's preference", () => {
    window.localStorage.setItem(themeStorageKey, Theme.light);

    renderPage();

    expect(screen.getByText(`theme ${Theme.light}`)).toBeTruthy();
    expect(rootClasses()).toEqual([Theme.light]);
  });

  it("ignores a saved value that names no theme", () => {
    window.localStorage.setItem(themeStorageKey, "sepia");

    renderPage();

    expect(screen.getByText(`theme ${Theme.system}`)).toBeTruthy();
  });

  it("draws the page when storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Storage is disabled.", "SecurityError");
    });

    renderPage();

    expect(screen.getByText(`theme ${Theme.system}`)).toBeTruthy();
    expect(rootClasses()).toEqual([Theme.dark]);
  });
});
