import { useState } from "react";

import { TableBody, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { BaseSwitch } from "./base-switch.tsx";
import { EntryRows } from "./entry-rows.tsx";
import { NumberBase } from "./number-base.ts";
import { arrayRows, booleanRows, enumRows, floatRows, integerRows, pointerRows, stringRows, structRows, timeRows } from "./rows/symbols.ts";
import type { TableEntry } from "./rows/table-entry.ts";

/** Keeps the header in view while the rows scroll; the inset shadow stands in for the border, which a sticky cell loses. */
const headerCell = "sticky top-0 z-10 bg-background text-center shadow-[inset_0_-1px_0_var(--border)]";

/** The base the column shows, and what changes it. */
interface HeaderProps {
  readonly base: NumberBase;
  readonly onBaseChange: (base: NumberBase) => void;
}

function Header({ base, onBaseChange }: HeaderProps) {
  return (
    <TableHeader>
      <TableRow>
        <TableHead className={headerCell}>Category</TableHead>
        <TableHead className={headerCell}>Datatype</TableHead>
        <TableHead className={headerCell}>Symbol</TableHead>
        <TableHead className={headerCell}>
          <span className="inline-flex items-center gap-2">
            Live value
            <BaseSwitch base={base} onChange={onBaseChange} />
          </span>
        </TableHead>
        <TableHead className={`${headerCell} pl-4`}>
          {/* As wide as the controls it names. */}
          <span className="block w-61">Edit</span>
        </TableHead>
      </TableRow>
    </TableHeader>
  );
}

/** One category's name and entries, and the base its numbers show in. */
interface CategoryProps {
  readonly label: string;
  readonly entries: readonly TableEntry[];
  readonly base: NumberBase;
}

/** One category's rows, its name in a cell that spans them. */
function Category({ label, entries, base }: CategoryProps) {
  return (
    <TableBody className="border-b">
      {entries.map((entry, index) => {
        const { path } = entry.node;
        return <EntryRows key={path} entry={entry} place={{ label: path, depth: 0, category: index === 0 ? label : undefined }} base={base} />;
      })}
    </TableBody>
  );
}

/** Every example symbol in one table, with its live value and a control that writes it; structs and arrays open in place. */
export function LiveValues() {
  const [base, setBase] = useState<NumberBase>(NumberBase.decimal);

  return (
    <table className="w-full min-w-332 table-fixed text-xs">
      <caption className="sr-only">Live PLC values</caption>
      {/* Fixed widths, so no value, opened row or message ever moves a column. */}
      <colgroup>
        <col className="w-18" />
        <col className="w-58" />
        <col className="w-80" />
        <col className="w-88" />
        <col />
      </colgroup>
      <Header base={base} onBaseChange={setBase} />
      <Category label="Integer" entries={integerRows} base={base} />
      <Category label="Float" entries={floatRows} base={base} />
      <Category label="Boolean" entries={booleanRows} base={base} />
      <Category label="Time" entries={timeRows} base={base} />
      <Category label="String" entries={stringRows} base={base} />
      <Category label="Enum" entries={enumRows} base={base} />
      <Category label="Struct" entries={structRows} base={base} />
      <Category label="Array" entries={arrayRows} base={base} />
      <Category label="Pointer" entries={pointerRows} base={base} />
    </table>
  );
}
