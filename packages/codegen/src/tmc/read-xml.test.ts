import { describe, expect, it } from "vitest";

import { parseInteger, readXml } from "./read-xml.ts";

const document = `﻿<?xml version="1.0" encoding="utf-8"?>
<Root Hash="abc">
  <Item Kind="a"><Name>  first  </Name><Size>8</Size></Item>
  <Item><Name>second</Name><Note><![CDATA[ two words ]]></Note><Size>x</Size></Item>
  <Group><Item><Name>nested</Name></Item></Group>
</Root>`;

const root = readXml(document);

describe("readXml", () => {
  it("returns the root element past the BOM and declaration", () => {
    expect(root.tag).toBe("Root");
    expect(root.attribute("Hash")).toBe("abc");
  });

  it("keeps repeated children in document order", () => {
    const names = root.children("Item").map((item) => item.childText("Name"));

    expect(names).toEqual(["first", "second"]);
  });

  it("trims text and CDATA", () => {
    expect(root.child("Item")?.childText("Name")).toBe("first");
    expect(root.children("Item")[1]?.childText("Note")).toBe("two words");
  });

  it("walks a path of child tags", () => {
    expect(root.descendants("Group/Item/Name").map((name) => name.text)).toEqual(["nested"]);
    expect(root.descendants("Missing/Item")).toEqual([]);
  });

  it("returns undefined for a missing attribute, child or text", () => {
    const first = root.child("Item");

    expect(first?.attribute("Missing")).toBeUndefined();
    expect(first?.child("Missing")).toBeUndefined();
    expect(first?.childText("Missing")).toBeUndefined();
    expect(first?.childInteger("Missing")).toBeUndefined();
  });

  it("reads integers and rejects anything else", () => {
    expect(root.child("Item")?.requireInteger("Size")).toBe(8);
    expect(() => root.children("Item")[1]?.requireInteger("Size")).toThrow(/<Item>\/<Size>/);
  });

  it("names the parent when a required child is missing", () => {
    expect(() => root.requireChild("Missing")).toThrow("<Root> has no <Missing> child.");
  });

  it("rejects a document with no root element", () => {
    expect(() => readXml(`<?xml version="1.0"?>`)).toThrow();
  });

  it("rejects a document cut off before its root closes", () => {
    expect(() => readXml("<Root><Item><Name>first</Name></Item>")).toThrow("The XML document ends before </Root>.");
  });
});

describe("parseInteger", () => {
  it("accepts negative integers", () => {
    expect(parseInteger("-3", "here")).toBe(-3);
  });

  it("rejects empty text, fractions and unsafe integers", () => {
    expect(() => parseInteger("", "here")).toThrow();
    expect(() => parseInteger("1.5", "here")).toThrow();
    expect(() => parseInteger("18446744073709551615", "here")).toThrow();
  });
});
