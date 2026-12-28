import { Button } from "@/components/ui/button";

import { NumberBase } from "./number-base.ts";

/** Each base with its button's text and full name. */
const choices: readonly (readonly [NumberBase, string, string])[] = [
  [NumberBase.decimal, "Dec", "Decimal values"],
  [NumberBase.hex, "Hex", "Hex values"],
];

/** Which base shows, and what changes it. */
interface BaseSwitchProps {
  readonly base: NumberBase;
  readonly onChange: (base: NumberBase) => void;
}

/** The `Dec / Hex` switch in the table's header; it changes every row that has a hex form. */
export function BaseSwitch({ base, onChange }: BaseSwitchProps) {
  return (
    <span role="group" aria-label="Number format" className="inline-flex rounded-md border p-px">
      {choices.map(([choice, text, name]) => (
        <Button
          key={choice}
          type="button"
          variant={choice === base ? "secondary" : "ghost"}
          aria-label={name}
          aria-pressed={choice === base}
          className={choice === base ? "h-5 px-2" : "h-5 px-2 text-muted-foreground"}
          onClick={() => {
            onChange(choice);
          }}
        >
          {text}
        </Button>
      ))}
    </span>
  );
}
