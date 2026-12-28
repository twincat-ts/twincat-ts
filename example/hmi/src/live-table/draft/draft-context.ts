import { createContext } from "react";

import type { DraftEntry, RowDraft } from "./row-draft.ts";

/** The open draft of the struct a member row sits in. */
export interface MemberDraft {
  readonly draft: RowDraft;
  /** Names a member in the draft, such as `stSub.TestREAL`, by its path in the PLC. */
  readonly keyOf: (path: string) => string;
  readonly stage: (key: string, entry: DraftEntry | undefined) => void;
}

/** Set while a struct above is being edited, so member controls fill the draft instead of writing. */
export const MemberDraftContext = createContext<MemberDraft | undefined>(undefined);
