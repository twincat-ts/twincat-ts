import { WritePhase, type WriteHandle } from "@twincat-ts/react-ui";
import { useState } from "react";

import { type DraftEntry, RowDraft } from "./row-draft.ts";

/** One row's `Edit`: its draft while open, and what opens, fills, sends and closes it. */
export interface RowDrafting<T> {
  /** The changes so far, or `undefined` while closed. */
  readonly draft: RowDraft | undefined;
  readonly start: () => void;
  /** Closes the draft and drops its changes. */
  readonly cancel: () => void;
  /** Changes `key` to `entry`, or back to the live value when `entry` is `undefined`. */
  readonly stage: (key: string, entry: DraftEntry | undefined) => void;
  /** Writes `target`; the draft closes once the PLC accepts it, and stays open when it doesn't. */
  readonly send: (target: T) => void;
}

/** The `Edit` of a row that writes through `handle`. */
export function useRowDraft<T>(handle: WriteHandle<T>): RowDrafting<T> {
  const [draft, setDraft] = useState<RowDraft | undefined>(undefined);
  const [sent, setSent] = useState(false);
  const { status } = handle;

  if (sent && !status.isWriting) {
    setSent(false);
    if (status.phase !== WritePhase.failed) {
      setDraft(undefined);
    }
  }

  return {
    draft,
    start: () => {
      setDraft(RowDraft.empty);
    },
    cancel: () => {
      setDraft(undefined);
    },
    stage: (key, entry) => {
      setDraft((current) => current?.with(key, entry));
    },
    send: (target) => {
      if (status.isWriting) {
        return;
      }

      setSent(true);
      void handle.write(target);
    },
  };
}
