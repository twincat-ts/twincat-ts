import { XMLParser } from "fast-xml-parser";

/** An element as fast-xml-parser yields it: child arrays by tag, `@_` attributes, `#text` and `#cdata`. */
type RawElement = Record<string, unknown>;

const attributePrefix = "@_";
const textKey = "#text";
const cdataKey = "#cdata";
const byteOrderMark = /^﻿/;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: attributePrefix,
  cdataPropName: cdataKey,
  textNodeName: textKey,
  alwaysCreateTextNode: true,
  parseTagValue: false,
  parseAttributeValue: false,
  isArray: (_name, _path, _isLeaf, isAttribute) => !isAttribute,
});

/** A read-only view of one parsed XML element, with typed access to children, attributes and text. */
export class XmlElement {
  /** Element tag name. */
  readonly tag: string;
  readonly #raw: RawElement;

  constructor(tag: string, raw: RawElement) {
    this.tag = tag;
    this.#raw = raw;
  }

  /** Distinct tags of the child elements; processing instructions such as `?xml` included. */
  get childTags(): string[] {
    return Object.keys(this.#raw).filter((key) => !key.startsWith(attributePrefix) && !key.startsWith("#"));
  }

  /** Child elements named `tag`, in document order. */
  children(tag: string): XmlElement[] {
    const value = this.#raw[tag];
    if (!Array.isArray(value)) {
      return [];
    }

    return value.filter(isRawElement).map((raw) => new XmlElement(tag, raw));
  }

  /** The first child element named `tag`, if any. */
  child(tag: string): XmlElement | undefined {
    return this.children(tag)[0];
  }

  /** Every element at a `/`-separated path of child tags, such as `DataTypes/DataType`. */
  descendants(path: string): XmlElement[] {
    let level: XmlElement[] = [this];
    for (const tag of path.split("/")) {
      level = level.flatMap((element) => element.children(tag));
    }

    return level;
  }

  /** The attribute named `name`, if present. */
  attribute(name: string): string | undefined {
    const value = this.#raw[attributePrefix + name];
    return typeof value === "string" ? value : undefined;
  }

  /** Text and CDATA content joined, with leading and trailing whitespace trimmed. */
  get text(): string {
    const cdata = this.#raw[cdataKey];
    const sections = Array.isArray(cdata) ? cdata.filter(isRawElement) : [];
    const pieces = [this.#raw[textKey], ...sections.map((section) => section[textKey])];
    return pieces
      .filter((piece) => typeof piece === "string")
      .join("")
      .trim();
  }

  /** Trimmed text of the first child named `tag`, if that child exists. */
  childText(tag: string): string | undefined {
    return this.child(tag)?.text;
  }

  /** The first child named `tag`; throws when it is missing. */
  requireChild(tag: string): XmlElement {
    const element = this.child(tag);
    if (element === undefined) {
      throw new Error(`<${this.tag}> has no <${tag}> child.`);
    }

    return element;
  }

  /** Trimmed text of the first child named `tag`; throws when it is missing. */
  requireText(tag: string): string {
    return this.requireChild(tag).text;
  }

  /** The integer in the first child named `tag`, if that child exists; throws when it is not an integer. */
  childInteger(tag: string): number | undefined {
    const text = this.childText(tag);
    return text === undefined ? undefined : parseInteger(text, `<${this.tag}>/<${tag}>`);
  }

  /** The integer in the first child named `tag`; throws when it is missing or not an integer. */
  requireInteger(tag: string): number {
    return parseInteger(this.requireText(tag), `<${this.tag}>/<${tag}>`);
  }
}

/** The root element of an XML document; throws when the document has none or ends before the root is closed. */
export function readXml(source: string): XmlElement {
  const document = new XmlElement("", parser.parse(source.replace(byteOrderMark, "")) as RawElement);
  const rootTag = document.childTags.find((tag) => !tag.startsWith("?"));
  const root = rootTag === undefined ? undefined : document.child(rootTag);
  if (root === undefined) {
    throw new Error("The XML document has no root element.");
  }

  // The parser accepts a document cut off inside its root, such as one a build is still writing.
  if (!source.trimEnd().endsWith(`</${root.tag}>`)) {
    throw new Error(`The XML document ends before </${root.tag}>.`);
  }

  return root;
}

/** The integer `text` holds; throws naming `where` when it holds anything else. */
export function parseInteger(text: string, where: string): number {
  const value = Number(text);
  if (text === "" || !Number.isSafeInteger(value)) {
    throw new Error(`${where} holds "${text}", which is not an integer.`);
  }

  return value;
}

function isRawElement(value: unknown): value is RawElement {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
