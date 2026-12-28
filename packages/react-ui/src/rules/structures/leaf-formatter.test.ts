import { describe, expect, it } from "vitest";

import { fakeTypes } from "../testing/fake-types.ts";
import { LeafFormatter } from "./leaf-formatter.ts";
import { LeafType } from "./leaf-type.ts";

function formatter(typeName: string): LeafFormatter {
  return new LeafFormatter(LeafType.of(typeName, fakeTypes));
}

describe("LeafFormatter", () => {
  it("shows booleans as TRUE and FALSE, and floats with their special values", () => {
    expect(formatter("BOOL").text(true)).toBe("TRUE");
    expect(formatter("LREAL").text(-0)).toBe("-0");
    expect(formatter("REAL").text(Number.NEGATIVE_INFINITY)).toBe("-Inf");
    expect(formatter("REAL").text(Number.NaN)).toBe("NaN");
  });

  it("quotes text so spaces show", () => {
    expect(formatter("STRING").text(" a ")).toBe('" a "');
  });

  it("cuts long text to its first characters and its length", () => {
    expect(formatter("STRING").brief(" a ")).toBe('" a "');
    expect(formatter("STRING(80)").brief("A".repeat(80))).toBe(`"${"A".repeat(24)}…" (len 80)`);
  });

  it("names a declared enum value and marks an undeclared one", () => {
    expect(formatter("E_Mode").text(2)).toBe("Auto (2)");
    expect(formatter("E_Mode").text(99)).toBe("Undeclared (99)");
  });

  it("shows a 64-bit address in 16# hex grouped by 4", () => {
    expect(formatter("POINTER TO UDINT").text(0x7ff6_1234_5678n)).toBe("16#0000_7FF6_1234_5678");
  });

  it("shows a reference as the value it refers to, and an unset one as unset", () => {
    const reference = formatter("REFERENCE TO ST_ComponentA");

    expect(formatter("REFERENCE TO UDINT").text(7)).toBe("7");
    expect(reference.text({ TestBOOL: true, TestREAL: 1 })).toBe("{ TestBOOL: TRUE, TestREAL: 1 }");
    expect(reference.text(undefined)).toBe("unset");
  });

  it("pre-fills a draft field with text its parser reads back", () => {
    expect(formatter("STRING").draftText("abc")).toBe("abc");
    expect(formatter("E_Mode").draftText(1)).toBe("Manual");
    expect(formatter("E_Mode").draftText(99)).toBe("99");
  });
});
