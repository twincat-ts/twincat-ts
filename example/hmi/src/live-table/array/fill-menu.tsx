import { ChevronDownIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

import { DraftEntry } from "../draft/row-draft.ts";
import type { ArrayRow } from "../rows/array-row.ts";

/** Which array the menu fills, and where the values go. */
interface FillMenuProps {
  readonly array: ArrayRow;
  readonly onStage: (key: string, entry: DraftEntry) => void;
}

/** The menu that puts one value, or each element's position, in every cell of an open draft; it writes nothing itself. */
export function FillMenu({ array, onStage }: FillMenuProps) {
  const { element, grid } = array;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button type="button" variant="outline" aria-label={`Fill every element of ${array.node.path}`} />}>
        Fill
        <ChevronDownIcon aria-hidden="true" className="text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={6} className="w-auto min-w-48">
        {array.countable && (
          <DropdownMenuItem
            className="justify-between gap-6"
            onClick={() => {
              for (const cell of grid.cells) {
                onStage(array.label(cell), DraftEntry.typed(String(cell.flatIndex), element));
              }
            }}
          >
            Position
            <code className="font-mono text-muted-foreground">0, 1, 2, …</code>
          </DropdownMenuItem>
        )}
        {element.presets.map((preset) => (
          <DropdownMenuItem
            key={preset.label}
            className="justify-between gap-6"
            onClick={() => {
              for (const cell of grid.cells) {
                onStage(array.label(cell), DraftEntry.picked(preset.value, element));
              }
            }}
          >
            {preset.label}
            <code className="font-mono text-muted-foreground">{preset.detail(element.formatter)}</code>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
