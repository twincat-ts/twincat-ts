import { useWrite, type WritableNode, type WriteHandle } from "@twincat-ts/react-ui";

import { UNCONFIRMED_AFTER_MS } from "../round-trip-meter.ts";
import { useMeter } from "./meter-context.ts";

/** Writes to `node`, timed on the page's round-trip meter. */
export function useMeteredWrite<T>(node: WritableNode<T>): WriteHandle<T> {
  const meter = useMeter();
  return useWrite(node, { timer: meter, unconfirmedAfterMs: UNCONFIRMED_AFTER_MS });
}
