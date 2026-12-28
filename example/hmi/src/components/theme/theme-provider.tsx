import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import { darkSchemeQuery, schemeOf, Theme, ThemeChoice } from "./theme-choice.ts";

/** The `localStorage` key the page saves the reader's theme under. */
export const themeStorageKey = "twincat-ts-demo-theme";

/** The reader's theme and the way to change it. */
export interface ThemeState {
  readonly theme: Theme;
  /** Draws `theme` and saves it for the next visit. */
  readonly setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeState | undefined>(undefined);

/** Puts the class of the scheme `theme` draws on `<html>`, where the stock `dark:` variant looks for it. */
function drawScheme(theme: Theme): void {
  const root = document.documentElement;
  root.classList.remove(Theme.light, Theme.dark);
  root.classList.add(schemeOf(theme));
}

/** What `ThemeProvider` takes. */
export interface ThemeProviderProps {
  readonly children: ReactNode;
}

/** Holds the reader's theme, restored from storage, and draws it on `<html>`, following the system while it's `system`. */
export function ThemeProvider({ children }: ThemeProviderProps) {
  const [choice] = useState(() => new ThemeChoice(themeStorageKey));
  const [theme, setChosen] = useState(() => choice.read());

  useEffect(() => {
    drawScheme(theme);
    if (theme !== Theme.system) {
      return;
    }

    const query = window.matchMedia(darkSchemeQuery);
    const follow = () => {
      drawScheme(theme);
    };
    query.addEventListener("change", follow);
    return () => {
      query.removeEventListener("change", follow);
    };
  }, [theme]);

  const setTheme = (next: Theme) => {
    choice.save(next);
    setChosen(next);
  };

  return <ThemeContext value={{ theme, setTheme }}>{children}</ThemeContext>;
}

/** The reader's theme from the nearest `ThemeProvider`. */
export function useTheme(): ThemeState {
  const state = useContext(ThemeContext);
  if (state === undefined) {
    throw new Error("useTheme needs a ThemeProvider above it.");
  }

  return state;
}
