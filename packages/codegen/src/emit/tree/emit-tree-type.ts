import type { DataType } from "../../ir/data-type.ts";
import { CodeWriter } from "../code-writer.ts";
import { propertyKey, stringLiteral } from "../identifiers.ts";
import { type EmittedFile, typesFileName } from "../types/emit-types.ts";
import { EmitWarning } from "../types/opaque.ts";
import { plcArrayName } from "../types/type-expr.ts";
import {
  generatedHeader,
  type MemberShape,
  type NamespaceShape,
  protocolPackage,
  reactPackage,
  type StructShape,
  type SymbolTree,
  typesNamespace,
  type ValueShape,
} from "./symbol-tree.ts";

/** Path of the tree type file, relative to the output directory. */
export const treeFileName = "tree.ts";

/** Name of the generated interface that types the whole tree. */
export const treeTypeName = "PlcTree";

/** Suffixes of the interfaces declared for each struct type, appended to its unique declared name. */
export const InterfaceSuffix = {
  // No other name in the tree file ends in a suffix, and neither suffix ends the other, so no two names collide.
  /** The member nodes a struct node exposes as properties. */
  members: "Members",
  /** The member nodes the node API shadows, reachable only through `member`. */
  shadowed: "Shadowed",
} as const;

/** A suffix of a per-struct interface name. */
export type InterfaceSuffix = (typeof InterfaceSuffix)[keyof typeof InterfaceSuffix];

/** Names every object inherits from `Object.prototype`, so the root exposes no namespace property of that name. */
const rootReservedNames: ReadonlySet<string> = new Set(Object.getOwnPropertyNames(Object.prototype));

/** Names a struct node already has, so the runtime exposes no member property of that name. */
export const nodeApiNames: ReadonlySet<string> = new Set([
  // Mirrors the public and protected members of `NodeBase` and `StructNode` in `@twincat-ts/react`.
  "value",
  "lastUpdate",
  "path",
  "meta",
  "use",
  "set",
  "read",
  "mismatched",
  "unreadable",
  "buildChild",
  "members",
  "member",
  ...rootReservedNames,
]);

/** What the tree type emitter produced: its file and every warning about the tree. */
export interface TreeTypeOutput {
  /** The tree type file. */
  readonly file: EmittedFile;
  /** The tree's opaque values, then the namespaces and members the root or node API hides. */
  readonly warnings: readonly EmitWarning[];
}

/** A top-level namespace left out of the tree type, because the root has no property or `member` that reaches it. */
class UnreachableNamespaceWarning extends EmitWarning {
  override toString(): string {
    return `${this.subject} is left out of ${treeTypeName} and cannot be reached: ${this.reason}`;
  }
}

/** A struct member typed only through `member`, because a node API name shadows its property. */
class ShadowedMemberWarning extends EmitWarning {
  override toString(): string {
    return `${this.subject} is reachable only through member(): ${this.reason}`;
  }
}

/** A struct's or namespace's members, split by whether a node API name shadows them; each part keeps declaration order. */
interface MemberSplit {
  /** Members typed as properties of the node. */
  readonly visible: readonly MemberShape[];
  /** Members typed only through `member`. */
  readonly shadowed: readonly MemberShape[];
}

/** The tree type file: `PlcTree`, plus the member interfaces of every struct type the tree reaches. */
export function emitTreeType(tree: SymbolTree): TreeTypeOutput {
  return new TreeTypeWriter(tree).emit();
}

/** Writes the tree type, collecting the node classes and struct types it refers to. */
class TreeTypeWriter {
  readonly #tree: SymbolTree;
  readonly #structs = new Map<DataType, StructShape>();
  readonly #nodeClasses = new Set<string>();
  readonly #hidden: EmitWarning[] = [];

  constructor(tree: SymbolTree) {
    this.#tree = tree;
  }

  emit(): TreeTypeOutput {
    const body = new CodeWriter();
    body.docComment("Node types of every PLC symbol, grouped by namespace such as `MAIN`.");
    const roots = this.#reachableRoots();
    body.block(`export interface ${treeTypeName} {`, () => {
      this.#writeMembers(body, roots, undefined);
    });
    const interfaces = new Map<string, string>();
    // Writing one interface can reach new struct types; a Map iteration visits entries added during it.
    for (const struct of this.#structs.values()) {
      for (const [name, text] of this.#structInterfaces(struct)) {
        interfaces.set(name, text);
      }
    }

    const ordered = [...interfaces].toSorted(([left], [right]) => (left < right ? -1 : 1));
    const sections = [this.#header(), body.toString(), ...ordered.map(([, text]) => text)];
    const file = { path: treeFileName, contents: sections.join("\n") };
    return { file, warnings: [...this.#tree.warnings, ...this.#hidden] };
  }

  #header(): string {
    const writer = new CodeWriter();
    writer.line(generatedHeader);
    writer.blank();
    if (this.#tree.expressions.usesPlcArray) {
      writer.line(`import type { ${plcArrayName} } from ${stringLiteral(protocolPackage)};`);
    }

    if (this.#nodeClasses.size > 0) {
      const names = [...this.#nodeClasses].toSorted().join(", ");
      writer.line(`import type { ${names} } from ${stringLiteral(reactPackage)};`);
    }

    writer.blank();
    writer.line(`import type * as ${typesNamespace} from ${stringLiteral(`./${typesFileName}`)};`);
    return writer.toString();
  }

  /** The members interface of `struct`, plus its shadowed interface when it has shadowed members, keyed by name. */
  #structInterfaces(struct: StructShape): Map<string, string> {
    const { dataType } = struct;
    const typeName = dataType.name;
    const { visible, shadowed } = this.#split(struct.members, typeName);
    const membersName = this.#interfaceName(dataType, InterfaceSuffix.members);
    const membersDoc = `Member nodes of a \`${typeName}\`, in declaration order.`;
    const interfaces = new Map([[membersName, this.#interface(membersName, membersDoc, visible, typeName)]]);
    if (shadowed.length === 0) {
      return interfaces;
    }

    const shadowedName = this.#interfaceName(dataType, InterfaceSuffix.shadowed);
    const shadowedDoc = `Member nodes of a \`${typeName}\` whose names the node API takes; reach them through \`member\`.`;
    interfaces.set(shadowedName, this.#interface(shadowedName, shadowedDoc, shadowed, typeName));
    return interfaces;
  }

  #interface(name: string, doc: string, members: readonly MemberShape[], owner: string): string {
    const writer = new CodeWriter();
    writer.docComment(doc);
    writer.block(`export interface ${name} {`, () => {
      this.#writeMembers(writer, members, owner);
    });
    return writer.toString();
  }

  /** The top-level namespaces the root exposes, warning once for each one a built-in object name hides. */
  #reachableRoots(): readonly MemberShape[] {
    const roots = this.#tree.roots;
    const hidden = roots.filter((root) => rootReservedNames.has(root.name));
    for (const { name } of hidden) {
      const reason = `every object has a property named ${stringLiteral(name)}.`;
      this.#hidden.push(new UnreachableNamespaceWarning(name, reason));
    }

    return roots.filter((root) => !rootReservedNames.has(root.name));
  }

  /** Splits the members of the struct or namespace `owner` by shadowing, warning once for each shadowed member. */
  #split(members: readonly MemberShape[], owner: string): MemberSplit {
    const shadowed = members.filter((member) => nodeApiNames.has(member.name));
    for (const { name } of shadowed) {
      const reason = `the node API has a property named ${stringLiteral(name)}.`;
      this.#hidden.push(new ShadowedMemberWarning(`${owner}.${name}`, reason));
    }

    const visible = members.filter((member) => !nodeApiNames.has(member.name));
    return { visible, shadowed };
  }

  /** Appends one property per member; `owner` is the dotted subject of the enclosing struct, undefined at the root. */
  #writeMembers(writer: CodeWriter, members: readonly MemberShape[], owner: string | undefined): void {
    for (const { name, node } of members) {
      writer.docComment(node.meta.comment);
      if (node.kind === "namespace") {
        const subject = owner === undefined ? name : `${owner}.${name}`;
        this.#writeNamespace(writer, name, node, subject);
        continue;
      }

      writer.line(`readonly ${propertyKey(name)}: ${this.#nodeType(node)};`);
    }
  }

  /** Appends the namespace's struct node type, with its value, member and shadowed member types inline. */
  #writeNamespace(writer: CodeWriter, name: string, node: NamespaceShape, subject: string): void {
    this.#nodeClasses.add("StructNode");
    const { visible, shadowed } = this.#split(node.members, subject);
    const membersCloser = shadowed.length === 0 ? "}" : "},";
    const opener = `readonly ${propertyKey(name)}: StructNode<`;
    writer.block(
      opener,
      () => {
        writer.block(
          "{",
          () => {
            writeValues(writer, node.members);
          },
          "},",
        );
        writer.block(
          "{",
          () => {
            this.#writeMembers(writer, visible, subject);
          },
          membersCloser,
        );
        if (shadowed.length > 0) {
          writer.block("{", () => {
            this.#writeMembers(writer, shadowed, subject);
          });
        }
      },
      ">;",
    );
  }

  #nodeType(node: ValueShape): string {
    switch (node.kind) {
      case "leaf": {
        this.#nodeClasses.add("LeafNode");
        return `LeafNode<${node.valueType}>`;
      }
      case "struct": {
        return this.#structNodeType(node);
      }
      case "array": {
        this.#nodeClasses.add("ArrayNode");
        return `ArrayNode<${node.valueType}, ${this.#nodeType(node.element)}>`;
      }
    }
  }

  /** `StructNode` of the struct's value and members interface, plus its shadowed interface when it has one. */
  #structNodeType(node: StructShape): string {
    this.#nodeClasses.add("StructNode");
    if (!this.#structs.has(node.dataType)) {
      this.#structs.set(node.dataType, node);
    }

    const typeArguments = [node.valueType, this.#interfaceName(node.dataType, InterfaceSuffix.members)];
    if (node.members.some((member) => nodeApiNames.has(member.name))) {
      typeArguments.push(this.#interfaceName(node.dataType, InterfaceSuffix.shadowed));
    }

    return `StructNode<${typeArguments.join(", ")}>`;
  }

  /** The `suffix` interface of `dataType`; declared names are unique per program, so this name is too. */
  #interfaceName(dataType: DataType, suffix: InterfaceSuffix): string {
    return `${this.#tree.expressions.declaredName(dataType)}${suffix}`;
  }
}

/** Appends the value type of each member: its TypeScript type, or an object type for a nested namespace. */
function writeValues(writer: CodeWriter, members: readonly MemberShape[]): void {
  for (const { name, node } of members) {
    const key = propertyKey(name);
    if (node.kind !== "namespace") {
      writer.line(`readonly ${key}: ${node.valueType};`);
      continue;
    }

    writer.block(
      `readonly ${key}: {`,
      () => {
        writeValues(writer, node.members);
      },
      "};",
    );
  }
}
