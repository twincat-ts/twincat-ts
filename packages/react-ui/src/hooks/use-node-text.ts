import { useMemo } from "react";

import type { LiveReading } from "../rules/shared/live-reading.ts";
import type { ValueFormatter } from "../rules/shared/value-formatter.ts";
import { NodeText } from "./node-text.ts";

/** The text of `reading`, unchanged until the reading or `formatter` changes; a view that draws the value itself passes no `formatter`. */
export function useNodeText<T>(reading: LiveReading<T>, formatter?: ValueFormatter<T>): NodeText<T> {
  return useMemo(() => new NodeText(reading, formatter), [reading, formatter]);
}
