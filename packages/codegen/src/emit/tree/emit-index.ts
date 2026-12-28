import { CodeWriter } from "../code-writer.ts";
import { isIdentifierName, isReservedWord, stringLiteral } from "../identifiers.ts";
import type { EmittedFile } from "../types/emit-types.ts";
import { descriptorFileName, descriptorName } from "./emit-descriptor.ts";
import { treeFileName, treeTypeName } from "./emit-tree-type.ts";
import { generatedHeader, reactPackage } from "./symbol-tree.ts";

/** Path of the index file, relative to the output directory. */
export const indexFileName = "index.ts";

/** Name the index file exports the tree under unless the caller names it. */
export const defaultRootName = "PLC";

/** Name of the runtime function that builds the tree from the descriptor. */
const createRootName = "createRoot";

/** The index file, which exports the node tree as `rootName`; throws when `rootName` cannot name a constant there. */
export function emitIndex(rootName: string = defaultRootName): EmittedFile {
  const imported = [createRootName, descriptorName, treeTypeName];
  if (!isIdentifierName(rootName) || isReservedWord(rootName) || imported.includes(rootName)) {
    throw new Error(`"${rootName}" cannot name the generated root.`);
  }

  const writer = new CodeWriter();
  writer.line(generatedHeader);
  writer.blank();
  writer.line(`import { ${createRootName} } from ${stringLiteral(reactPackage)};`);
  writer.blank();
  writer.line(`import { ${descriptorName} } from ${stringLiteral(`./${descriptorFileName}`)};`);
  writer.line(`import type { ${treeTypeName} } from ${stringLiteral(`./${treeFileName}`)};`);
  writer.blank();
  writer.docComment("The PLC's symbol tree; nodes are built as it is walked, and walking sends nothing.");
  writer.line(`export const ${rootName} = ${createRootName}<${treeTypeName}>(${descriptorName});`);
  return { path: indexFileName, contents: writer.toString() };
}
