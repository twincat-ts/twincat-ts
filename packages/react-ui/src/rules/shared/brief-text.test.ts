import { describe, expect, it } from "vitest";

import { briefLength, briefOf, briefQuoted, briefText } from "./brief-text.ts";
import type { ValueFormatter } from "./value-formatter.ts";

const long = "A".repeat(1000);

describe("briefText", () => {
  it("keeps a short text whole", () => {
    expect(briefText("-128")).toBe("-128");
  });

  it("cuts a long text to its first characters and its length", () => {
    expect(briefText(long)).toBe(`${"A".repeat(briefLength)}… (len 1000)`);
  });
});

describe("briefQuoted", () => {
  it("quotes a short value whole", () => {
    expect(briefQuoted(" padded ", 8)).toBe('" padded "');
  });

  it("quotes the first characters of a long value and states the given length", () => {
    expect(briefQuoted(long, 1000)).toBe(`"${"A".repeat(briefLength)}…" (len 1000)`);
  });
});

describe("briefOf", () => {
  it("uses the formatter's own brief form when it has one", () => {
    const formatter: ValueFormatter<string> = { text: (value) => value, brief: () => "short" };

    expect(briefOf(formatter, long)).toBe("short");
  });

  it("shortens the formatter's text otherwise", () => {
    const formatter: ValueFormatter<string> = { text: (value) => value };

    expect(briefOf(formatter, long)).toBe(`${"A".repeat(briefLength)}… (len 1000)`);
  });
});
