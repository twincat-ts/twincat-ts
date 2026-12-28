// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import indexHtml from "../../../index.html?raw";
import { darkSchemeQuery, Theme } from "./theme-choice.ts";
import { themeStorageKey } from "./theme-provider.tsx";

const inlineScript = /<script>([\s\S]*?)<\/script>/.exec(indexHtml)?.[1] ?? "";

/** Runs the page's inline first-paint script against the current storage and system scheme. */
function runFirstPaint(): void {
  // The test document isn't index.html, so the test compiles the page's inline script itself.
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const script = new Function(inlineScript) as () => void;
  script();
}

const rootClasses = () => [...document.documentElement.classList];

let systemDark: boolean;

beforeEach(() => {
  systemDark = true;
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === darkSchemeQuery && systemDark }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  document.documentElement.className = "";
});

describe("index.html first-paint script", () => {
  it("reads the provider's storage key", () => {
    expect(inlineScript).toContain(`"${themeStorageKey}"`);
  });

  it("draws the saved choice over the system's preference", () => {
    window.localStorage.setItem(themeStorageKey, Theme.light);

    runFirstPaint();

    expect(rootClasses()).toEqual([Theme.light]);
  });

  it("follows the system when nothing is saved", () => {
    runFirstPaint();

    expect(rootClasses()).toEqual([Theme.dark]);
  });

  it("follows the system for a saved value that names no theme", () => {
    systemDark = false;
    window.localStorage.setItem(themeStorageKey, "sepia");

    runFirstPaint();

    expect(rootClasses()).toEqual([Theme.light]);
  });

  it("follows the system when storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Storage is disabled.", "SecurityError");
    });

    runFirstPaint();

    expect(rootClasses()).toEqual([Theme.dark]);
  });
});
