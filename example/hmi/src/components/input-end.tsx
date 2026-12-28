import { createContext, type ReactNode } from "react";

/** What the `FieldInput` below draws inside its right edge, such as a menu's arrow; `null` for nothing. */
export const InputEndContext = createContext<ReactNode>(null);

/** An input, and what sits inside its right edge. */
interface InputWithEndProps {
  readonly end: ReactNode;
  /** The input, which leaves room for `end` itself. */
  readonly children: ReactNode;
}

/** An input with a control drawn inside its right edge. */
export function InputWithEnd({ end, children }: InputWithEndProps) {
  return (
    <span className="relative">
      {children}
      <span className="absolute inset-y-0 right-1 flex items-center">{end}</span>
    </span>
  );
}
