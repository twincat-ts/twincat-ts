import type { Preset, ValueFormatter } from "@twincat-ts/react-ui";
import { ChevronDownIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

/** The values the menu offers for one path. */
interface QuickValuesProps<T> {
  readonly path: string;
  readonly formatter: ValueFormatter<T>;
  readonly presets: readonly Preset<T>[];
  /** Whether the row takes no writes; its box already says why. */
  readonly off: boolean;
  /** Writes the picked value. */
  readonly onPick: (value: T) => void;
}

/** The arrow at the end of a box and its menu of ready values; picking one writes it. */
export function QuickValues<T>({ path, formatter, presets, off, onPick }: QuickValuesProps<T>) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={off}
        render={<Button type="button" variant="ghost" className="size-5 p-0 text-muted-foreground" aria-label={`Quick values for ${path}`} />}
      >
        <ChevronDownIcon aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={6} className="w-auto min-w-48">
        {presets.map((preset) => (
          <DropdownMenuItem
            key={preset.label}
            aria-label={preset.writeName(path, formatter)}
            className="justify-between gap-6"
            onClick={() => {
              onPick(preset.value);
            }}
          >
            {preset.label}
            <code className="font-mono text-muted-foreground">{preset.detail(formatter)}</code>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
