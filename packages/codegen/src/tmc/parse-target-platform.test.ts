import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { parseTargetPlatform } from "./parse-target-platform.ts";
import { readXml } from "./read-xml.ts";

const sample = readFileSync(new URL("../../fixtures/sample.tmc", import.meta.url), "utf8");

describe("parseTargetPlatform", () => {
  it("reads the module's target platform", () => {
    expect(parseTargetPlatform(readXml(sample))).toBe("TwinCAT OS (x64-E)");
  });

  it("returns undefined when no module states one", () => {
    const root = readXml("<TcModuleClass><Modules><Module><Name>PLC</Name></Module></Modules></TcModuleClass>");

    expect(parseTargetPlatform(root)).toBeUndefined();
  });
});
