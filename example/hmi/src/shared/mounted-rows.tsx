import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

import { RoundTripMeter } from "../round-trip-meter.ts";
import { MeterContext } from "./meter-context.ts";

/** Rows a test renders under the contexts they read; the test sets `IS_REACT_ACT_ENVIRONMENT`. */
export class MountedRows {
  readonly #roots: Root[] = [];

  /** Renders `row` in a detached element and returns that element. */
  mount(row: ReactNode): HTMLElement {
    const host = document.createElement("div");
    const root = createRoot(host);
    this.#roots.push(root);

    act(() => {
      root.render(<MeterContext value={new RoundTripMeter()}>{row}</MeterContext>);
    });

    return host;
  }

  unmountAll(): void {
    for (const root of this.#roots.splice(0)) {
      act(() => {
        root.unmount();
      });
    }
  }
}

/** Types `text` into `input` the way React sees a user's edit, past its own value tracking. */
export function enterText(input: HTMLInputElement, text: string): void {
  const nativeValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");

  act(() => {
    nativeValue?.set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** Clicks the button in `host` whose accessible name starts with `name`. */
export function clickNamed(host: HTMLElement, name: string): void {
  const buttons = [...host.querySelectorAll("button")];
  const button = buttons.find((candidate) => candidate.getAttribute("aria-label")?.startsWith(name));
  if (button === undefined) {
    throw new Error(`No button is named ${name}.`);
  }

  act(() => {
    button.click();
  });
}

/** Clicks every button in `host`, each one found again after the last click's render. */
export function clickEveryButton(host: HTMLElement): void {
  const count = host.querySelectorAll("button").length;
  for (let index = 0; index < count; index += 1) {
    act(() => {
      host.querySelectorAll("button")[index]?.click();
    });
  }
}
