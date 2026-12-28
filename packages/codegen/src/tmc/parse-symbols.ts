import { SymbolInstance } from "../ir/symbol-instance.ts";
import { readArrayDims, readComment, readTypeRef } from "./parse-data-types.ts";
import { parseProperties } from "./parse-properties.ts";
import type { XmlElement } from "./read-xml.ts";

const symbolPath = "Modules/Module/DataAreas/DataArea/Symbol";

/** Every symbol instance in the data areas of the `.tmc` root's modules, in document order. */
export function parseSymbols(root: XmlElement): SymbolInstance[] {
  return root.descendants(symbolPath).map(parseSymbol);
}

function parseSymbol(element: XmlElement): SymbolInstance {
  return new SymbolInstance({
    name: element.requireText("Name"),
    type: readTypeRef(element.requireChild("BaseType")),
    bitSize: element.requireInteger("BitSize"),
    bitOffset: element.requireInteger("BitOffs"),
    arrayDims: readArrayDims(element),
    comment: readComment(element),
    properties: parseProperties(element),
  });
}
