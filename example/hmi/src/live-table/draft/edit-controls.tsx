import { useWriteOff, type WriteHandle } from "@twincat-ts/react-ui";
import { type ReactNode, useRef } from "react";

import { GuardedButton } from "@/components/guarded-controls";
import { Button } from "@/components/ui/button";

import { WriteFeedback } from "../../shared/index.ts";
import type { RowDrafting } from "./use-row-draft.ts";

/** Why `Write` is off before anything changed. */
const nothingChanged = "Change a value first.";

/** What `Edit` edits, and how its changes are sent. */
interface EditControlsProps<T> {
  readonly path: string;
  /** Why the row takes no writes, from its live reading; `undefined` while it does. */
  readonly disabledReason: string | undefined;
  readonly handle: WriteHandle<T>;
  readonly drafting: RowDrafting<T>;
  /** Runs when the draft opens, so the row can open too. */
  readonly onStart: () => void;
  /** What one write of the draft's values sends. */
  readonly targetOf: (values: ReadonlyMap<string, unknown>) => T;
  /** Further controls beside `Cancel` while the draft is open. */
  readonly extra?: ReactNode;
}

/** `Edit`, which turns into `Write` and `Cancel` while its draft is open, with the write's result beside it. */
export function EditControls<T>(props: EditControlsProps<T>) {
  const { path, disabledReason, handle, drafting, onStart, targetOf, extra } = props;
  const first = useRef<HTMLButtonElement>(null);
  const rowOff = useWriteOff(disabledReason, handle.status).reason;
  const { draft } = drafting;
  const count = draft?.entries.size ?? 0;
  const draftOff = draft?.error ?? (count === 0 ? nothingChanged : undefined);

  const press = () => {
    if (draft !== undefined) {
      drafting.send(targetOf(draft.values));
      return;
    }

    onStart();
    drafting.start();
  };

  return (
    <div className="flex items-center gap-1.5">
      <GuardedButton
        ref={first}
        name={draft === undefined ? `Edit ${path}` : `Write ${String(count)} changed to ${path}`}
        offReason={draft === undefined ? rowOff : (rowOff ?? draftOff)}
        variant={draft === undefined ? "secondary" : "default"}
        className="w-14"
        onPress={press}
      >
        {draft === undefined ? "Edit" : "Write"}
      </GuardedButton>
      {draft !== undefined && (
        <>
          {extra}
          <Button
            type="button"
            variant="ghost"
            aria-label={`Cancel the changes to ${path}`}
            onClick={() => {
              first.current?.focus();
              drafting.cancel();
            }}
          >
            Cancel
          </Button>
          <span className="whitespace-nowrap text-muted-foreground tabular-nums">{count} changed</span>
        </>
      )}
      <WriteFeedback status={handle.status} onDismiss={handle.dismiss} />
    </div>
  );
}
