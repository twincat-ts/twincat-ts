import type { XmlElement } from "./read-xml.ts";

/** The `{attribute}` pragmas under `owner`'s `Properties` element by name; a flag-only pragma maps to `true`. */
export function parseProperties(owner: XmlElement): ReadonlyMap<string, string | true> {
  const properties = new Map<string, string | true>();
  for (const property of owner.descendants("Properties/Property")) {
    const name = property.requireText("Name");
    properties.set(name, property.childText("Value") ?? true);
  }

  return properties;
}
