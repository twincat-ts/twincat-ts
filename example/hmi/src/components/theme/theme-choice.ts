/** The colour scheme the reader picks: light, dark, or whatever the system prefers. */
export const Theme = {
  light: "light",
  dark: "dark",
  system: "system",
} as const;

export type Theme = (typeof Theme)[keyof typeof Theme];

/** A scheme the page can draw; `system` resolves to one of these. */
export type Scheme = typeof Theme.light | typeof Theme.dark;

/** The media query that matches while the system prefers a dark scheme. */
export const darkSchemeQuery = "(prefers-color-scheme: dark)";

const themes: readonly string[] = Object.values(Theme);

/** True when `value` names a theme. */
export function isTheme(value: unknown): value is Theme {
  return typeof value === "string" && themes.includes(value);
}

/** The reader's theme, saved under one `localStorage` key; storage that throws costs only the saved choice. */
export class ThemeChoice {
  /** The `localStorage` key that holds the choice. */
  readonly key: string;

  constructor(key: string) {
    this.key = key;
  }

  /** The saved theme, or `system` when none is saved or storage can't be read. */
  read(): Theme {
    try {
      const saved = window.localStorage.getItem(this.key);
      return isTheme(saved) ? saved : Theme.system;
    } catch {
      return Theme.system;
    }
  }

  /** Saves `theme`, and drops it silently when storage can't be written. */
  save(theme: Theme): void {
    try {
      window.localStorage.setItem(this.key, theme);
    } catch {
      // Private browsing or a storage policy refuses the write; the choice still holds for this visit.
    }
  }
}

/** The scheme `theme` draws, asking the system for `system`. */
export function schemeOf(theme: Theme): Scheme {
  if (theme !== Theme.system) {
    return theme;
  }

  return window.matchMedia(darkSchemeQuery).matches ? Theme.dark : Theme.light;
}
