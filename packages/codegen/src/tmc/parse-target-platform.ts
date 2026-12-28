import type { XmlElement } from "./read-xml.ts";

/** The `TargetPlatform` of the `.tmc` root's first module, such as `TwinCAT OS (x64-E)`, if stated. */
export function parseTargetPlatform(root: XmlElement): string | undefined {
  return root.descendants("Modules/Module")[0]?.attribute("TargetPlatform");
}
