import { observe } from "@twincat-ts/react";
import { useEffect, useMemo, useSyncExternalStore } from "react";

import { type WritableNode, WriteModel, WriteOutcome, type WriteTimer } from "../rules/shared/write-model.ts";
import type { WriteStatus } from "../rules/shared/write-status.ts";
import { WriteOrigin } from "./write-origin.ts";

/** A row's write API: the latest write's state, the write call, and the dismiss call. */
export interface WriteHandle<T> {
  /** The latest write's phase, the target in flight, and the line to show under the row. */
  readonly status: WriteStatus<T>;
  /** Writes `value`, or does nothing while the last write is in flight; never rejects, and reports failures in `status`. */
  readonly write: (value: T) => Promise<void>;
  /** Clears the failure or unconfirmed note and focuses the control that started the write; false when that control is gone. */
  readonly dismiss: () => boolean;
}

/** How an app times a node's writes, which lets a write with no change notified read as unconfirmed. */
export interface WriteTiming {
  readonly timer: WriteTimer;
  /** How long the timer waits for a notification before a write counts as unconfirmed. */
  readonly unconfirmedAfterMs: number;
}

/** Times nothing, so a write never reads as unconfirmed. */
const untimed: WriteTiming = {
  timer: {
    time: () => ({
      markSent: () => undefined,
      cancel: () => undefined,
      result: Promise.resolve({ outcome: WriteOutcome.cancelled }),
    }),
  },
  unconfirmedAfterMs: 0,
};

/** Writes to `node` through `.set()`, timed on `timing` when given; keeps the path subscribed while mounted. */
export function useWrite<T>(node: WritableNode<T>, timing: WriteTiming = untimed): WriteHandle<T> {
  const { timer, unconfirmedAfterMs } = timing;
  const model = useMemo(
    () => new WriteModel(node, timer, { observe, unconfirmedAfterMs }),
    [node, timer, unconfirmedAfterMs],
  );
  const origin = useMemo(() => new WriteOrigin(), []);

  useEffect(() => model.watch(), [model]);

  const status = useSyncExternalStore(model.subscribe, model.readStatus);

  const write = (value: T) => {
    if (model.status.isWriting) {
      return Promise.resolve();
    }

    origin.capture();
    return model.write(value);
  };

  const dismiss = () => {
    model.dismiss();
    return origin.restore();
  };

  return { status, write, dismiss };
}
