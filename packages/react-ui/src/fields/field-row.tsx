import type { ReactNode } from "react";

import type { NodeText } from "../hooks/node-text.ts";
import { briefOf } from "../rules/shared/brief-text.ts";
import type { LiveReading } from "../rules/shared/live-reading.ts";
import type { ValueFormatter } from "../rules/shared/value-formatter.ts";
import { StateMark } from "./state-mark.tsx";

/** What a field's row shows around its write controls. */
interface FieldRowProps<T> {
  readonly label: string;
  readonly reading: LiveReading<T>;
  readonly text: NodeText<T>;
  readonly formatter: ValueFormatter<T>;
  /** The value being written, or `undefined` while nothing is in flight. */
  readonly target: T | undefined;
  /** Passed to the root element. */
  readonly className: string | undefined;
  /** The write controls. */
  readonly children: ReactNode;
}

/** A field's row: label, state, the write in flight, the value or the message in its place, then the write controls. */
export function FieldRow<T>({ label, reading, text, formatter, target, className, children }: FieldRowProps<T>) {
  return (
    <div className={className} data-part="field" data-state={reading.state}>
      <code data-part="label">{label}</code>
      <StateMark status={reading.status} />
      {target !== undefined && (
        <span data-part="writing">
          <span aria-hidden="true">…</span> Sending → <code>{briefOf(formatter, target)}</code>
        </span>
      )}
      <ValueLine text={text} />
      {children}
    </div>
  );
}

/** The value with its byte view and stale time, or the message in the value's place. */
function ValueLine<T>({ text }: { readonly text: NodeText<T> }) {
  if (text.message !== undefined) {
    return <p data-part="message">{text.message}</p>;
  }

  const bytes = text.bytes;

  return (
    <p data-part="value" data-stale={text.stale || undefined}>
      <code>{text.text}</code>
      {text.stale && <span data-part="as-of"> (as of {text.asOf})</span>}
      {bytes !== undefined && <code data-part="bytes"> {bytes}</code>}
    </p>
  );
}
