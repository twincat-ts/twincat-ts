import { useMemo } from "react";

import type { WriteStatus } from "../rules/shared/write-status.ts";

/** Whether a node's write controls are off right now and why, as plain data for any control. */
export type WriteOff =
  | { readonly off: false; readonly reason: undefined }
  | { readonly off: true; readonly reason: string };

/** Why a node's write controls are off while its own slow write is in flight, unless a view words it for what it writes. */
const inFlightSentence = "Disabled until the result returns.";

/**
 * Writes are off for `disabledReason`, or while `status` has a slow write in flight; a fast one leaves the controls alone, so they don't flicker.
 * @param disabledReason Why the node takes no writes, as `LiveReading.disabledReason` states it.
 * @param status The latest write's state, from `useWrite`.
 * @param inFlightReason The sentence for a write in flight, when a view words it for what it writes.
 */
export function useWriteOff(
  disabledReason: string | undefined,
  status: WriteStatus<unknown>,
  inFlightReason: string = inFlightSentence,
): WriteOff {
  const reason = disabledReason ?? (status.isSlow ? inFlightReason : undefined);
  return useMemo(() => (reason === undefined ? { off: false, reason } : { off: true, reason }), [reason]);
}
