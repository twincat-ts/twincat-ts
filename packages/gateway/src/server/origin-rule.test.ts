import { describe, expect, it } from "vitest";

import { OriginRule } from "./origin-rule.ts";

describe("OriginRule", () => {
  it.each(["http://localhost:5173", "https://localhost", "http://127.0.0.1:8080", "http://[::1]:5173"])(
    "allows %s, a page from the same computer",
    (origin) => {
      expect(new OriginRule().allows(origin)).toBe(true);
    },
  );

  it("allows a client that sends no origin", () => {
    expect(new OriginRule().allows(undefined)).toBe(true);
  });

  it.each([
    "https://evil.example",
    "http://localhost.evil.example",
    "http://127.0.0.1.evil.example",
    "http://192.168.1.50:8080",
    "file://",
    "null",
    "",
  ])("refuses %j", (origin) => {
    expect(new OriginRule().allows(origin)).toBe(false);
  });

  it("allows a listed origin, and no other port or scheme of it", () => {
    const rule = new OriginRule(["http://192.168.1.50:8080"]);

    expect(rule.allows("http://192.168.1.50:8080")).toBe(true);
    expect(rule.allows("http://192.168.1.50")).toBe(false);
    expect(rule.allows("https://192.168.1.50:8080")).toBe(false);
  });

  it.each(["https://hmi.example/", "https://hmi.example:443", "https://HMI.example"])(
    "takes %s as the origin a browser sends",
    (listed) => {
      expect(new OriginRule([listed]).allows("https://hmi.example")).toBe(true);
    },
  );

  it.each(["", "*", "192.168.1.50", "hmi.example:8080", "ws://hmi.example", "http://hmi.example/page"])(
    "rejects the entry %j",
    (listed) => {
      expect(() => new OriginRule([listed])).toThrow("is not a page's address");
    },
  );
});
