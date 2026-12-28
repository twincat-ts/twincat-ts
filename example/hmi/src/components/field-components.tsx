import { ButtonIntent, type FieldButtonProps, type FieldInputProps, type FieldSelectProps } from "@twincat-ts/react-ui";
import type { VariantProps } from "class-variance-authority";
import { type ComponentProps, use } from "react";

import { InputEndContext, InputWithEnd } from "@/components/input-end";
import { Button, type buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/** A stock `Button` variant. */
export type ButtonVariant = NonNullable<VariantProps<typeof buttonVariants>["variant"]>;

// The stock off looks key on `:disabled`, which an off control never has, and their
// `disabled:pointer-events-none` would stop the hover that opens the tooltip.
const offLook = "aria-disabled:opacity-50 aria-disabled:cursor-not-allowed";

/** The off look of a cell that shows a PLC value, which dimming would push under 4.5:1. */
const cellOffLook = "aria-disabled:cursor-not-allowed";

/** The variant of each field button kind, by its `data-intent`. */
const intentVariants: Readonly<Record<ButtonIntent, ButtonVariant>> = {
  [ButtonIntent.preset]: "outline",
  [ButtonIntent.write]: "secondary",
  [ButtonIntent.dismiss]: "ghost",
};

/** What the off `Button` wrapper takes: the stock props, never the native off state. */
export interface OffButtonProps extends Omit<ComponentProps<typeof Button>, "disabled" | "focusableWhenDisabled"> {
  /** False for a cell that shows a PLC value, which turns off without dimming. */
  readonly dim?: boolean;
}

/** The stock `Button`, off under `aria-disabled` alone, with its `title` drawn as a stock `Tooltip`. */
export function OffButton({ title, className, dim = true, ...props }: OffButtonProps) {
  const look = dim ? offLook : cellOffLook;

  return (
    <Tooltip disabled={title === undefined}>
      <TooltipTrigger render={<Button {...props} className={cn(look, className)} />} />
      <TooltipContent>{title}</TooltipContent>
    </Tooltip>
  );
}

/** The variant a toggle takes: `secondary` while pressed, `outline` while not. */
export function pressedVariant(pressed: boolean): ButtonVariant {
  return pressed ? "secondary" : "outline";
}

/** The `Button` the fields draw, its variant picked from `aria-pressed`, then `data-intent`. */
export function FieldButton(props: FieldButtonProps) {
  const pressed = props["aria-pressed"];
  const variant = pressed === undefined ? intentVariants[props["data-intent"]] : pressedVariant(pressed);

  return <OffButton {...props} variant={variant} />;
}

/** The stock `Input`, off under `aria-disabled` and `readOnly`, with its `title` drawn as a stock `Tooltip`. */
export function OffInput({ title, className, ...props }: ComponentProps<typeof Input>) {
  return (
    <Tooltip disabled={title === undefined}>
      <TooltipTrigger render={<Input {...props} className={cn(offLook, className)} />} />
      <TooltipContent>{title}</TooltipContent>
    </Tooltip>
  );
}

/** The `Input` the fields draw, for free entry and `Raw`, with what `InputEndContext` holds inside its right edge. */
export function FieldInput(props: FieldInputProps) {
  const end = use(InputEndContext);
  if (end === null) {
    return <OffInput {...props} className="w-48 font-mono" />;
  }

  return (
    <InputWithEnd end={end}>
      <OffInput {...props} className="w-48 pr-7 font-mono" />
    </InputWithEnd>
  );
}

/** The `Select` the fields draw: the stock `Select`, natively disabled while off. */
export function FieldSelect({ value, onValueChange, options, placeholder, offReason, ...attributes }: FieldSelectProps) {
  return (
    <Select
      items={options}
      value={value === "" ? null : value}
      disabled={offReason !== undefined}
      onValueChange={(chosen) => {
        onValueChange(chosen ?? "");
      }}
    >
      <SelectTrigger {...attributes} className="select-none">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
