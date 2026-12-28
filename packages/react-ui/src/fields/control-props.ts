import type { ChangeEvent, ReactNode } from "react";

/** What a supplied `Button` is for, carried in its `data-intent` so an app can tell the kinds apart. */
export const ButtonIntent = {
  /** Writes one fixed value, or one enum member. */
  preset: "preset",
  /** Writes the free-entry input's value. */
  write: "write",
  /** Clears a write's failure or unconfirmed line. */
  dismiss: "dismiss",
} as const;

/** One of the `ButtonIntent` values. */
export type ButtonIntent = (typeof ButtonIntent)[keyof typeof ButtonIntent];

/** The attributes a field gives a supplied `Button`, all standard, so a component that spreads them onto `<button>` complies. */
export interface FieldButtonProps {
  readonly type: "button";
  readonly "data-intent": ButtonIntent;
  /** The full name, such as `Write -128 to MAIN.ints.s8`. */
  readonly "aria-label": string;
  /** Set on an enum member's button once the PLC's value is known. */
  readonly "aria-pressed"?: boolean | undefined;
  /** `true` while the button is off. */
  readonly "aria-disabled"?: true | undefined;
  /** Names the hidden element the field renders with the reason, while off. */
  readonly "aria-describedby"?: string | undefined;
  /** The reason while off, unless it already shows on screen. */
  readonly title?: string | undefined;
  /** Does nothing while off. */
  readonly onClick: () => void;
  readonly children: ReactNode;
}

/** The attributes a field gives a supplied `Input`, all standard, so a component that spreads them onto `<input>` complies. */
export interface FieldInputProps {
  readonly value: string;
  /** What the empty input shows, such as the allowed range `-128..127`. */
  readonly placeholder?: string | undefined;
  /** Ignores edits while off. */
  readonly onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  /** The full name, such as `New value for MAIN.ints.s8`. */
  readonly "aria-label": string;
  /** `true` while the text does not parse. */
  readonly "aria-invalid"?: true | undefined;
  /** `true` while the input is off. */
  readonly "aria-disabled"?: true | undefined;
  /** Names the elements the field renders with the inline note and the reason. */
  readonly "aria-describedby"?: string | undefined;
  /** The reason while off, unless it already shows on screen. */
  readonly title?: string | undefined;
  /** `true` while the input is off. */
  readonly readOnly: boolean;
  readonly autoComplete: "off";
  readonly spellCheck: false;
}

/** One choice in a supplied `Select`. */
export interface FieldSelectOption {
  /** What `onValueChange` reports. */
  readonly value: string;
  /** The choice's text. */
  readonly label: string;
}

/** What a field gives a supplied `Select`, which is an adapter over whatever the app's dropdown takes. */
export interface FieldSelectProps {
  /** The selected option's value; the empty text selects none, which shows `placeholder`. */
  readonly value: string;
  /** Called with the chosen option's value, or the empty text for none. */
  readonly onValueChange: (value: string) => void;
  readonly options: readonly FieldSelectOption[];
  /** What shows while no option is selected. */
  readonly placeholder: string;
  /** The full name, such as `Member to enter in the Raw input of MAIN.mode`. */
  readonly "aria-label": string;
  /** Names the hidden element the field renders with the reason, while off. */
  readonly "aria-describedby"?: string | undefined;
  /** Why the dropdown is off, or `undefined` while it works; it may be natively disabled while off. */
  readonly offReason: string | undefined;
}
