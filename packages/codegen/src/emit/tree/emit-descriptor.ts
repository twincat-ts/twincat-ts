import { CodeWriter } from "../code-writer.ts";
import { stringLiteral } from "../identifiers.ts";
import type { EmittedFile } from "../types/emit-types.ts";
import { metaLiteral } from "./emit-meta.ts";
import { generatedHeader, type MemberShape, type NodeShape, protocolPackage, type SymbolTree } from "./symbol-tree.ts";

/** Path of the descriptor file, relative to the output directory. */
export const descriptorFileName = "descriptor.ts";

/** Name the descriptor file exports the root descriptor under. */
export const descriptorName = "descriptor";

/** The descriptor file: an `as const` root descriptor whose members are the tree's namespaces. */
export function emitDescriptor(tree: SymbolTree): EmittedFile {
  const writer = new CodeWriter();
  writer.line(generatedHeader);
  writer.blank();
  writer.line(`import type { NodeDescriptor } from ${stringLiteral(protocolPackage)};`);
  writer.blank();
  writer.docComment("Structure and static metadata of every PLC symbol, for `createRoot`.");
  const closer = "} as const satisfies { readonly members: readonly NodeDescriptor[] };";
  writer.block(
    `export const ${descriptorName} = {`,
    () => {
      writeMembers(writer, tree.roots);
    },
    closer,
  );
  return { path: descriptorFileName, contents: writer.toString() };
}

/** Appends the descriptor of `node` as an object literal opened by `opener`; an array element has no `segment`. */
function writeNode(writer: CodeWriter, opener: string, node: NodeShape, segment: string | undefined): void {
  writer.block(
    opener,
    () => {
      writer.line(`kind: ${stringLiteral(node.kind === "namespace" ? "struct" : node.kind)},`);
      if (segment !== undefined) {
        writer.line(`segment: ${stringLiteral(segment)},`);
      }

      writer.line(`meta: ${metaLiteral(node.meta)},`);
      writeStructure(writer, node);
    },
    "},",
  );
}

function writeStructure(writer: CodeWriter, node: NodeShape): void {
  switch (node.kind) {
    case "leaf": {
      return;
    }
    case "array": {
      const bounds = node.bounds.map(({ lower, upper }) => `{ lower: ${String(lower)}, upper: ${String(upper)} }`);
      writer.line(`bounds: [${bounds.join(", ")}],`);
      writeNode(writer, "element: {", node.element, undefined);
      return;
    }
    default: {
      writeMembers(writer, node.members);
    }
  }
}

function writeMembers(writer: CodeWriter, members: readonly MemberShape[]): void {
  writer.block(
    "members: [",
    () => {
      for (const member of members) {
        writeNode(writer, "{", member.node, member.name);
      }
    },
    "],",
  );
}
