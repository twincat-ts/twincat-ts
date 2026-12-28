import { ADS } from "@twincat-ts/ads-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { layout } from "../../../test/live/example-plc/layout.ts";
import { LayoutTable } from "../../codec/layout-table.ts";
import { ValueCodec } from "../../codec/value-codec.ts";
import { resolveConfig } from "../../config.ts";
import { createAdsClient } from "../ads-client-factory.ts";
import type { DataTypeDeclaration } from "./live-type-layout.ts";

const config = resolveConfig({
  target: { name: "PLC", amsNetId: "15.15.15.15.1.1", adsPort: 851 },
  transport: "mqtt",
  mqtt: { brokerUrl: "mqtt://127.0.0.1:1884", localAmsNetId: "192.168.1.100.1.21", localAdsPort: 32021 },
});

const utf8 = [{ name: "TcEncoding", value: "UTF-8" }];
const flags = ADS.ADS_DATA_TYPE_FLAGS;
const codec = new ValueCodec(new LayoutTable(layout));
const aliasPath = "TestGlobals.TestStrings.Utf8Alias";
const memberPath = "TestGlobals.TestStrings.Utf8Member";

/** The fields of `declaration` that say how ADS describes a string. */
function stringFacts(declaration: DataTypeDeclaration | undefined): Partial<DataTypeDeclaration> | undefined {
  if (declaration === undefined) {
    return undefined;
  }

  const { name, type, size, adsDataType, flags: declared, attributes } = declaration;
  return { name, type, size, adsDataType, flags: declared, attributes };
}

describe.skipIf(process.env.TWINCAT_TS_LIVE !== "1")("the soft-PLC's UTF-8 strings", () => {
  const client = createAdsClient(config);
  let declarations: Readonly<Record<string, DataTypeDeclaration>> = {};

  beforeAll(async () => {
    await client.connect();
    declarations = await client.getDataTypes(false);
  }, 20_000);

  afterAll(async () => {
    await client.disconnect();
  });

  function stringsMember(name: string): DataTypeDeclaration | undefined {
    return declarations.st_strings?.subItems.find((item) => item.name === name);
  }

  /** The raw bytes of `path` up to its first zero byte. */
  async function storedBytes(path: string): Promise<number[]> {
    const raw = await client.readRawByPath(path);
    const end = raw.indexOf(0);
    return [...raw.subarray(0, end === -1 ? raw.length : end)];
  }

  it("holds each start value 'é€' in the encoding codegen gives it, and the codec decodes both", async () => {
    expect(await storedBytes(aliasPath)).toEqual([0xe9, 0x80]);
    expect(await storedBytes(memberPath)).toEqual([0xc3, 0xa9, 0xe2, 0x82, 0xac]);
    expect(codec.decode(aliasPath, await client.readRawByPath(aliasPath))).toBe("é€");
    expect(codec.decode(memberPath, await client.readRawByPath(memberPath))).toBe("é€");
  });

  it("stores a codec write of the UTF-8 member as UTF-8 bytes", async () => {
    const sample = "Grüße ±°é€";
    const utf8Bytes = Buffer.from(sample, "utf8");
    const original = await client.readRawByPath(memberPath);
    const written = codec.encode(memberPath, sample);
    try {
      await client.writeRawByPath(written.path, Buffer.from(written.bytes));
      const stored = await client.readRawByPath(memberPath);

      expect([...stored]).toEqual([...written.bytes]);
      expect([...stored.subarray(0, utf8Bytes.length)]).toEqual([...utf8Bytes]);
      expect(codec.decode(memberPath, stored)).toBe(sample);
    } finally {
      await client.writeRawByPath(memberPath, original);
    }
  });

  it("reports the pragma on a string alias as the alias type's attribute", () => {
    expect(stringFacts(declarations.t_utf8name)).toEqual({
      name: "T_Utf8Name",
      type: "STRING(20)",
      size: 21,
      adsDataType: ADS.ADS_DATA_TYPES.ADST_STRING,
      flags: flags.DataType | flags.TypeGuid | flags.Attributes,
      attributes: utf8,
    });
    expect(stringFacts(stringsMember("Utf8Alias"))).toEqual({
      name: "Utf8Alias",
      type: "T_Utf8Name",
      size: 21,
      adsDataType: ADS.ADS_DATA_TYPES.ADST_STRING,
      flags: flags.DataItem | flags.TypeGuid,
      attributes: [],
    });
  });

  it("reports the pragma on a STRING(n) member as the member's attribute only", () => {
    expect(stringFacts(stringsMember("Utf8Member"))).toEqual({
      name: "Utf8Member",
      type: "STRING(20)",
      size: 21,
      adsDataType: ADS.ADS_DATA_TYPES.ADST_STRING,
      flags: flags.DataItem | flags.TypeGuid | flags.Attributes,
      attributes: utf8,
    });
    expect(stringFacts(declarations["string(20)"])).toEqual({
      name: "STRING(20)",
      type: "",
      size: 21,
      adsDataType: ADS.ADS_DATA_TYPES.ADST_STRING,
      flags: flags.DataType | flags.TypeGuid,
      attributes: [],
    });
  });
});
