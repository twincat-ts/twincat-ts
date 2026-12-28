import type { NodeText } from "@twincat-ts/react-ui";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/** What a value cell says. */
interface LiveTextProps<T> {
  readonly text: NodeText<T>;
  /** The whole value for the hover text, when `text` cuts it short. */
  readonly full: string | undefined;
}

/** The value, grey and italic once stale; or the message that stands in for it. */
export function LiveText<T>({ text, full }: LiveTextProps<T>) {
  if (text.message !== undefined) {
    return (
      <span data-part="message" className="text-muted-foreground">
        {text.message}
      </span>
    );
  }

  return (
    <span data-part="value" className={cn(text.stale && "text-muted-foreground italic")}>
      <Tooltip disabled={full === undefined}>
        <TooltipTrigger render={<code className="font-mono font-semibold break-all" />}>{text.text}</TooltipTrigger>
        <TooltipContent className="max-w-lg font-mono wrap-anywhere">{full}</TooltipContent>
      </Tooltip>
      {text.stale && <span className="sr-only">, stale, as of {text.asOf}</span>}
    </span>
  );
}

/** What a struct or array row holds, or the message that says why it can't be read. */
export function SummaryText({ text, summary }: { readonly text: NodeText<unknown>; readonly summary: string }) {
  return (
    <span data-part={text.message === undefined ? "summary" : "message"} className="text-muted-foreground">
      {text.message ?? summary}
    </span>
  );
}
