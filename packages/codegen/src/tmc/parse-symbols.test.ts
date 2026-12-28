import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { SymbolInstance } from "../ir/symbol-instance.ts";
import { parseSymbols } from "./parse-symbols.ts";
import { readXml } from "./read-xml.ts";

const sample = readFileSync(new URL("../../fixtures/sample.tmc", import.meta.url), "utf8");
const symbols = parseSymbols(readXml(sample));

function symbol(name: string): SymbolInstance {
  const found = symbols.find((candidate) => candidate.name === name);
  if (found === undefined) {
    throw new Error(`The sample has no symbol ${name}.`);
  }

  return found;
}

describe("parseSymbols", () => {
  it("reads symbols from every data area in document order", () => {
    expect(symbols).toHaveLength(171);
    expect(symbols[0]?.name).toBe("MAIN.X.Axis.NcToPlc");
    expect(symbols[1]?.name).toBe("MAIN.X.Axis.PlcToNc");
  });

  it("reads the base type and absolute offset", () => {
    const axis = symbol("MAIN.X");

    expect(axis.type.name).toBe("FB_Axis");
    expect(axis.bitSize).toBe(9152);
    expect(axis.bitOffset).toBe(3109312);
  });

  it("reads a library base type with its GUID and namespace", () => {
    const ncToPlc = symbol("MAIN.X.Axis.NcToPlc").type;

    expect(ncToPlc.name).toBe("NCTOPLC_AXIS_REF");
    expect(ncToPlc.guid).toBe("{25521FAA-EA5F-4C7F-8864-BBCCDACD2E98}");
    expect(ncToPlc.namespace).toBe("MC");
  });

  it("reads trimmed comments and flag-only pragmas", () => {
    const logger = symbol("Global_Variables.AMSPORT_LOGGER");

    expect(logger.comment).toBe("Logger");
    expect(logger.properties.get("TcVarGlobal")).toBe(true);
  });

  it("reads the array dimensions of an array symbol", () => {
    const taskInfo = symbol("TwinCAT_SystemInfoVarList._TaskInfo");

    expect(taskInfo.arrayDims).toEqual([expect.objectContaining({ lowerBound: 1, elements: 1 })]);
  });

  it("returns no symbols when the document has no modules", () => {
    expect(parseSymbols(readXml("<TcModuleClass><DataTypes /></TcModuleClass>"))).toEqual([]);
  });
});
