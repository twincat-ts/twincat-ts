import { type GridCell, useFocusReturn } from "@twincat-ts/react-ui";
import { type RefObject, useState } from "react";

import { GuardedButton, GuardedInput } from "@/components/guarded-controls";
import { cn } from "@/lib/utils";

import { DraftEntry } from "../draft/row-draft.ts";
import { NumberBase } from "../number-base.ts";
import type { ArrayRow } from "../rows/array-row.ts";
import { entryOf } from "../rows/row-model.ts";
import type { ElementGridProps } from "./element-grid.tsx";

/** Which element the cell holds, and the grid it sits in. */
interface ElementCellProps {
  readonly cell: GridCell;
  readonly grid: ElementGridProps;
}

/** One element: a click opens it for typing, or flips it on a type with two values. */
export function ElementCell({ cell, grid }: ElementCellProps) {
  const { array, value, draft, onStage, onWrite, onEntryError } = grid;
  const { element: model } = array;
  const [opened, setOpened] = useState<string | undefined>(undefined);
  const button = useFocusReturn<HTMLButtonElement>();
  const label = array.label(cell);
  const live = array.elementOf(value, cell);
  const staged = draft?.entries.get(label);

  /** Keeps `entry` in the open draft, or writes it at once; returns why it can't be written. */
  const change = (entry: DraftEntry): string | undefined => {
    if (draft !== undefined) {
      const sameAsLive = entry.parsed.ok && Object.is(entry.parsed.value, live);
      onStage(label, sameAsLive ? undefined : entry);
      return undefined;
    }

    if (entry.parsed.ok) {
      onWrite(cell, entry.parsed.value);
    }

    return entry.error;
  };

  if (opened !== undefined) {
    return (
      <ElementInput
        name={`New value for ${array.node.path}${label}`}
        opened={opened}
        className={cellWidth(array)}
        offReason={grid.offReason}
        keepsOnLeave={draft !== undefined}
        onChange={(text) => change(typedEntry(grid, text))}
        onError={(error) => {
          onEntryError(error === undefined ? undefined : `${label}: ${error}`);
        }}
        onClose={(byKeyboard) => {
          setOpened(undefined);
          if (byKeyboard) {
            button.restore();
          }
        }}
      />
    );
  }

  const press = () => {
    if (model.toggled === undefined) {
      setOpened(staged?.text ?? entryOf(model, live));
      return;
    }

    const before = staged?.parsed.ok === true ? staged.parsed.value : live;
    change(DraftEntry.picked(model.toggled(before), model));
  };

  return <ElementButton buttonRef={button.ref} label={label} grid={grid} live={live} staged={staged} onPress={press} />;
}

/** What the typed `text` stands for; an emptied cell stands for the type's empty value where it has one. */
function typedEntry({ array }: ElementGridProps, text: string): DraftEntry {
  const { element: model } = array;
  return text === "" && model.cleared !== undefined ? DraftEntry.picked(model.cleared, model) : DraftEntry.typed(text, model);
}

/** One element's box while open. */
interface ElementInputProps {
  readonly name: string;
  /** The text the box opens with. */
  readonly opened: string;
  /** Keeps the cell as wide as while closed. */
  readonly className: string;
  readonly offReason: string | undefined;
  /** Whether leaving the box keeps the text, as an open draft does; otherwise only Enter does. */
  readonly keepsOnLeave: boolean;
  /** Takes the text, or returns why it can't. */
  readonly onChange: (text: string) => string | undefined;
  /** Takes the error to show, or `undefined` to clear it. */
  readonly onError: (error: string | undefined) => void;
  /** Closes the box; `byKeyboard` when focus should go back to the cell. */
  readonly onClose: (byKeyboard: boolean) => void;
}

/** An element's box: Enter takes the text, and Escape drops it. */
function ElementInput({ name, opened, className, offReason, keepsOnLeave, onChange, onError, onClose }: ElementInputProps) {
  const [text, setText] = useState(opened);
  const [invalid, setInvalid] = useState(false);

  const close = (byKeyboard: boolean) => {
    onError(undefined);
    onClose(byKeyboard);
  };

  const leave = () => {
    // An untouched box changes nothing, so looking into a cell never fills the draft.
    if (keepsOnLeave && text !== opened) {
      onChange(text);
    }

    close(false);
  };

  return (
    <div
      className={cn("relative h-7", className)}
      onBlur={leave}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          close(true);
        }
      }}
    >
      {/* The box takes no width of its own; the text it opened with holds the cell's. */}
      <span aria-hidden="true" className="invisible px-2 font-mono font-semibold whitespace-pre">
        {opened}
      </span>
      <GuardedInput
        ref={selectOnOpen}
        name={name}
        text={text}
        invalid={invalid}
        offReason={offReason}
        className="absolute inset-0 h-7 w-full rounded-none border-0 px-2 text-right font-mono"
        onText={(next) => {
          setText(next);
          setInvalid(false);
          onError(undefined);
        }}
        onEnter={() => {
          const error = onChange(text);
          if (error === undefined) {
            close(true);
            return;
          }

          setInvalid(true);
          onError(error);
        }}
      />
    </div>
  );
}

/** One element while closed. */
interface ElementButtonProps {
  readonly buttonRef: RefObject<HTMLButtonElement | null>;
  /** The element's indices, such as `[1, 2]`. */
  readonly label: string;
  readonly grid: ElementGridProps;
  readonly live: unknown;
  /** The element's change in the open draft, which shows in place of the live value. */
  readonly staged: DraftEntry | undefined;
  readonly onPress: () => void;
}

/** The element's value as a cell-sized button, tinted while the draft changes it. */
function ElementButton({ buttonRef, label, grid, live, staged, onPress }: ElementButtonProps) {
  const { array, base, stale, offReason } = grid;
  const { element: model, node } = array;
  const formatter = base === NumberBase.hex ? (model.hex ?? model.formatter) : model.formatter;
  const held = staged?.parsed.ok === true ? staged.parsed.value : live;
  const shown = staged?.error === undefined ? textOf(held) : staged.text;
  const verb = model.toggled === undefined ? "Edit" : "Toggle";

  function textOf(value: unknown): string {
    return value === undefined ? "" : formatter.text(value);
  }

  return (
    <GuardedButton
      ref={buttonRef}
      name={`${verb} ${node.path}${label}: ${shown}${staged === undefined ? "" : ", changed"}`}
      offReason={offReason}
      variant="ghost"
      dim={false}
      className={cn(
        "h-7 w-full justify-end rounded-none px-2 font-mono font-semibold",
        cellWidth(array),
        stale && "text-muted-foreground italic",
        staged !== undefined && "bg-primary/10 ring-1 ring-primary ring-inset",
        staged?.error !== undefined && "bg-destructive/10 text-destructive ring-destructive",
      )}
      onPress={onPress}
    >
      {shown}
    </GuardedButton>
  );
}

/** The least width of a cell: room to type a text, or a number. */
function cellWidth({ element }: ArrayRow): string {
  return element.cleared === undefined ? "min-w-18.5" : "min-w-42";
}

/** Puts the caret in a box as it opens, with its text selected so typing replaces it. */
function selectOnOpen(input: HTMLInputElement | null): void {
  input?.select();
}
