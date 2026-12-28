import { describe, expect, it } from "vitest";

import { parseProperties } from "./parse-properties.ts";
import { readXml } from "./read-xml.ts";

describe("parseProperties", () => {
  it("maps a flag-only pragma to true and keeps a valued pragma's text", () => {
    const owner = readXml(`<SubItem><Properties>
      <Property><Name>hide</Name></Property>
      <Property><Name>unit</Name><Value>mm/s</Value></Property>
    </Properties></SubItem>`);

    const properties = parseProperties(owner);

    expect([...properties]).toEqual([
      ["hide", true],
      ["unit", "mm/s"],
    ]);
  });

  it("keeps a numeric value as text", () => {
    const owner = readXml(`<DataType><Properties>
      <Property><Name>signature_flag</Name><Value>256</Value></Property>
    </Properties></DataType>`);

    expect(parseProperties(owner).get("signature_flag")).toBe("256");
  });

  it("returns an empty map when there are no properties", () => {
    expect(parseProperties(readXml("<SubItem><Name>x</Name></SubItem>")).size).toBe(0);
  });
});
