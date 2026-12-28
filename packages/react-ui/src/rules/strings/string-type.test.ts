import type { Attributes, NodeMeta } from "@twincat-ts/protocol";
import { describe, expect, it } from "vitest";

import { fakeTypes } from "../testing/fake-types.ts";
import { StringType } from "./string-type.ts";

/** Node metadata of a member typed `typeName`, with pragmas on the member and on its type. */
function metaOf(typeName: string, attributes: Attributes = {}, typeAttributes: Attributes = {}): NodeMeta {
  return { comment: undefined, attributes, type: { name: typeName, comment: undefined, attributes: typeAttributes } };
}

describe("StringType", () => {
  it("reads n from the type name, 80 for a bare STRING", () => {
    expect(StringType.of(metaOf("STRING(23)"), fakeTypes)?.length).toBe(23);
    expect(StringType.of(metaOf("STRING"), fakeTypes)?.length).toBe(80);
    expect(StringType.of(metaOf("INT"), fakeTypes)).toBeUndefined();
  });

  it("follows a string alias to its base", () => {
    const type = StringType.of(metaOf("T_Name"), fakeTypes);

    expect(type?.name).toBe("STRING(32)");
    expect(type?.utf8).toBe(false);
  });

  it("takes UTF-8 from the member's pragma and ignores the alias type's, as TwinCAT does", () => {
    const member = StringType.of(metaOf("STRING(20)", { TcEncoding: "UTF-8" }), fakeTypes);
    const alias = StringType.of(metaOf("T_Utf8Name", {}, { TcEncoding: "utf-8" }), fakeTypes);

    expect(member?.label).toBe("STRING(20) UTF-8");
    expect(alias?.label).toBe("STRING(20)");
  });

  it("measures characters in the code page and bytes in UTF-8", () => {
    const codePage = StringType.of(metaOf("STRING(20)"), fakeTypes);
    const utf8 = StringType.of(metaOf("STRING(20)", { TcEncoding: "UTF-8" }), fakeTypes);

    expect(codePage?.size("Grüße € ±°µ")).toBe("len 11 / 20");
    expect(utf8?.size("Grüße € ±°µ")).toBe("len 18 / 20 bytes");
    expect(utf8?.fill("Grüße € ±°µ")).toBe("18 / 20 bytes");
  });

  it("fits a text up to n and no further", () => {
    const type = StringType.of(metaOf("STRING(3)"), fakeTypes);

    expect(type?.fits("abc")).toBe(true);
    expect(type?.fits("abcd")).toBe(false);
    expect(type?.leadingFit("abcd")).toBe("abc");
  });

  it("counts characters above 127", () => {
    expect(StringType.nonAscii("Grüße € ±°µ")).toBe(6);
    expect(StringType.nonAscii("plain")).toBe(0);
  });
});
