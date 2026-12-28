import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { DataType } from "../../ir/data-type.ts";
import { Member } from "../../ir/member.ts";
import { Program } from "../../ir/program.ts";
import { SymbolInstance } from "../../ir/symbol-instance.ts";
import { TypeRef } from "../../ir/type-ref.ts";
import { EmitWarning } from "../types/opaque.ts";
import { plcArrayName } from "../types/type-expr.ts";
import { emitDescriptor } from "./emit-descriptor.ts";
import { emitTreeType, InterfaceSuffix, nodeApiNames, treeFileName, treeTypeName } from "./emit-tree-type.ts";
import { SymbolTree, typesNamespace } from "./symbol-tree.ts";

const sample = readFileSync(new URL("../../../fixtures/sample.tmc", import.meta.url), "utf8");
const output = emitTreeType(SymbolTree.fromProgram(Program.fromTmc(sample)));
const contents = output.file.contents;

/** Source of the struct node class, read by the compiler, never imported. */
const structNodeSource = fileURLToPath(new URL("../../../../react/src/nodes/struct-node.ts", import.meta.url));

function ref(name: string): TypeRef {
  return new TypeRef({ name, guid: undefined, namespace: undefined, pointerDepth: 0, isReference: false });
}

function member(name: string, bitOffset: number): Member {
  return new Member({
    name,
    type: ref("INT"),
    bitSize: 16,
    x64BitSize: undefined,
    bitOffset,
    isStatic: false,
    arrayDims: [],
    comment: undefined,
    properties: new Map(),
  });
}

function symbol(name: string, type: string): SymbolInstance {
  return new SymbolInstance({
    name,
    type: ref(type),
    bitSize: 16,
    bitOffset: 0,
    arrayDims: [],
    comment: undefined,
    properties: new Map(),
  });
}

/** A struct type named `name` with INT members named `names`. */
function structType(name: string, names: readonly string[]): DataType {
  return new DataType({
    name,
    guid: undefined,
    namespace: undefined,
    bitSize: 16 * names.length,
    baseType: undefined,
    extendsType: undefined,
    arrayDims: [],
    members: names.map((memberName, index) => member(memberName, 16 * index)),
    enumValues: [],
    comment: undefined,
    properties: new Map(),
  });
}

/** A program whose struct `ST_Node` has INT members named `names`, and whose namespace has one named `meta`. */
function shadowingProgram(names: readonly string[] = ["value", "Value", "path"]): Program {
  const node = structType("ST_Node", names);
  return new Program([node], [symbol("MAIN.node", "ST_Node"), symbol("MAIN.meta", "INT")]);
}

/** A program with one INT symbol in each top-level namespace named `namespaces`. */
function namespacesProgram(namespaces: readonly string[]): Program {
  const symbols = namespaces.map((namespace) => symbol(`${namespace}.x`, "INT"));
  return new Program([], symbols);
}

/** Every name `contents` binds at module level: its imports and its declared interfaces. */
function boundNames(text: string): string[] {
  const imported = [...text.matchAll(/^import type \{ ([^}]+) \}/gm)].flatMap((match) => (match[1] ?? "").split(", "));
  const namespaces = [...text.matchAll(/^import type \* as (\w+)/gm)].map((match) => match[1] ?? "");
  const declared = [...text.matchAll(/^export interface (\w+)/gm)].map((match) => match[1] ?? "");
  return [...imported, ...namespaces, ...declared];
}

/** Public and protected member names of a `StructNode` instance, as the compiler reads them from the react sources. */
function structNodeApi(): string[] {
  const configPath = ts.findConfigFile(dirname(structNodeSource), (path) => ts.sys.fileExists(path));
  if (configPath === undefined) {
    throw new Error(`No tsconfig.json above ${structNodeSource}.`);
  }

  const config: unknown = ts.readConfigFile(configPath, (path) => ts.sys.readFile(path)).config;
  const options = ts.parseJsonConfigFileContent(config, ts.sys, dirname(configPath)).options;
  const program = ts.createProgram({ rootNames: [structNodeSource], options });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(structNodeSource);
  const moduleSymbol = source === undefined ? undefined : checker.getSymbolAtLocation(source);
  const exported = moduleSymbol === undefined ? [] : checker.getExportsOfModule(moduleSymbol);
  const structNode = exported.find((entry) => entry.name === "StructNode");
  if (structNode === undefined) {
    throw new Error(`${structNodeSource} exports no StructNode.`);
  }

  const constructors = checker.getTypeOfSymbol(structNode).getConstructSignatures();
  const instance = constructors[0]?.getReturnType();
  const properties = instance === undefined ? [] : checker.getPropertiesOfType(instance);
  return properties.filter(isReachableFromSubclass).map((property) => property.name);
}

/** Whether `property` is public or protected: neither `#private` nor declared `private`. */
function isReachableFromSubclass(property: ts.Symbol): boolean {
  const declaration = property.declarations?.[0];
  if (declaration === undefined) {
    return true;
  }

  const name = ts.getNameOfDeclaration(declaration);
  const isPrivate = (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Private) !== 0;
  return !isPrivate && !(name !== undefined && ts.isPrivateIdentifier(name));
}

describe("emitTreeType", () => {
  it("writes tree.ts importing the node types, PlcArray and the types module", () => {
    const lines = contents.split("\n");

    expect(output.file.path).toBe(treeFileName);
    expect(lines.slice(0, 7)).toEqual([
      "// Generated by twincat-ts from a TwinCAT .tmc file. Do not edit; regenerate instead.",
      "",
      'import type { PlcArray } from "@twincat-ts/protocol";',
      'import type { ArrayNode, LeafNode, StructNode } from "@twincat-ts/react";',
      "",
      'import type * as types from "./types.ts";',
      "",
    ]);
  });

  it("types each namespace as a struct node of its symbols' values and nodes", () => {
    expect(contents).toContain(
      [
        "  readonly MAIN: StructNode<",
        "    {",
        "      readonly X: types.FB_Axis;",
        "      readonly i: number;",
        "      readonly MyNewTest17: number;",
        "    },",
        "    {",
        "      readonly X: StructNode<types.FB_Axis, FB_AxisMembers>;",
        "      readonly i: LeafNode<number>;",
        "      readonly MyNewTest17: LeafNode<number>;",
        "    }",
        "  >;",
      ].join("\n"),
    );
  });

  it("declares one members interface per struct type, in order of their names", () => {
    const declared = [...contents.matchAll(/^export interface (\w+)/gm)].map((match) => match[1] ?? "");
    const members = declared.slice(1);

    expect(declared[0]).toBe("PlcTree");
    expect(members).toEqual([...new Set(members)].toSorted());
    expect(members).toEqual(expect.arrayContaining(["FB_AxisMembers", "ST_ComponentAMembers", "AXIS_REFMembers"]));
  });

  it("types arrays by their elements' nodes, with base members first and comments as JSDoc", () => {
    expect(contents).toContain(
      "  readonly StructArray1D_StartNDX3: ArrayNode<PlcArray<types.ST_ComponentA>, " +
        "StructNode<types.ST_ComponentA, ST_ComponentAMembers>>;",
    );
    expect(contents).toContain(
      ["export interface ST_ComponentCMembers {", "  /** 1 byte */", "  readonly TestBOOL: LeafNode<boolean>;"].join("\n"),
    );
    expect(contents).toContain("  readonly PointerToStruct: LeafNode<bigint>;");
    expect(contents).toContain("  readonly ReferenceToStruct: LeafNode<types.ST_ComponentB>;");
  });

  it("returns the tree's opaque warnings", () => {
    const subjects = output.warnings.map((warning) => warning.subject);

    expect(subjects).toEqual(expect.arrayContaining(["PlcAppSystemInfo.TComSrvPtr"]));
  });

  it("types members named like node API only through member, warning once for each", () => {
    const tree = SymbolTree.fromProgram(shadowingProgram());
    const shadowing = emitTreeType(tree);
    const omitted = shadowing.warnings.filter((warning) => warning.reason.includes("node API"));

    expect(omitted.map((warning) => warning.subject)).toEqual(["MAIN.meta", "ST_Node.value", "ST_Node.path"]);
    expect(omitted.every((warning) => warning instanceof EmitWarning)).toBe(true);
    expect(String(omitted[1])).toBe(
      'ST_Node.value is reachable only through member(): the node API has a property named "value".',
    );
    expect(shadowing.file.contents).toContain(
      ["export interface ST_NodeMembers {", "  readonly Value: LeafNode<number>;", "}"].join("\n"),
    );
    expect(shadowing.file.contents).toContain(
      [
        "export interface ST_NodeShadowed {",
        "  readonly value: LeafNode<number>;",
        "  readonly path: LeafNode<number>;",
        "}",
      ].join("\n"),
    );
    expect(emitDescriptor(tree).contents).toContain('segment: "value",');
  });

  it("passes the shadowed members as the third struct node type argument, inline for a namespace", () => {
    const shadowing = emitTreeType(SymbolTree.fromProgram(shadowingProgram()));

    expect(shadowing.file.contents).toContain(
      [
        "    {",
        "      readonly node: StructNode<types.ST_Node, ST_NodeMembers, ST_NodeShadowed>;",
        "    },",
        "    {",
        "      readonly meta: LeafNode<number>;",
        "    }",
        "  >;",
      ].join("\n"),
    );
  });

  it("types members named like a node method or an Object.prototype property only through member", () => {
    const shadowing = emitTreeType(SymbolTree.fromProgram(shadowingProgram(["use", "toString", "Speed"])));
    const omitted = shadowing.warnings.filter((warning) => warning.reason.includes("node API"));

    expect(omitted.map((warning) => warning.subject)).toEqual(["MAIN.meta", "ST_Node.use", "ST_Node.toString"]);
    expect(shadowing.file.contents).toContain(
      ["export interface ST_NodeMembers {", "  readonly Speed: LeafNode<number>;", "}"].join("\n"),
    );
    expect(shadowing.file.contents).toContain(
      "export interface ST_NodeShadowed {\n  readonly use: LeafNode<number>;\n  readonly toString: LeafNode<number>;\n}",
    );
  });

  it("leaves a top-level namespace named like an Object.prototype property out of PlcTree, warning once", () => {
    const tree = SymbolTree.fromProgram(namespacesProgram(["MAIN", "constructor", "GVL"]));
    const hiding = emitTreeType(tree);
    const omitted = hiding.warnings.filter((warning) => warning.subject === "constructor");

    expect(omitted.map(String)).toEqual([
      'constructor is left out of PlcTree and cannot be reached: every object has a property named "constructor".',
    ]);
    expect(hiding.warnings).toHaveLength(1);
    expect(hiding.file.contents).not.toContain("readonly constructor");
    expect(hiding.file.contents).toContain("  readonly MAIN: StructNode<");
    expect(hiding.file.contents).toContain("  readonly GVL: StructNode<");
    expect(emitDescriptor(tree).contents).toContain('segment: "constructor",');
  });

  it("types a top-level namespace named like a node API property on PlcTree, without a warning", () => {
    const typed = emitTreeType(SymbolTree.fromProgram(namespacesProgram(["MAIN", "value"])));

    expect(typed.warnings).toEqual([]);
    expect(typed.file.contents).toContain("  readonly value: StructNode<");
    expect(typed.file.contents).toContain("  readonly MAIN: StructNode<");
  });

  it("writes no shadowed interface or type argument for a struct without shadowed members", () => {
    expect(contents).not.toMatch(/Shadowed/);
  });

  it("binds every name in tree.ts once, even when PLC type names end in a suffix", () => {
    const names = ["ST_Node", "ST_NodeShadowed", "ST_NodeMembers", "ST_NodeShadowedMembers"];
    const types = names.map((name) => structType(name, ["value", "x"]));
    const symbols = names.map((name) => symbol(`MAIN.${name}`, name));
    const text = emitTreeType(SymbolTree.fromProgram(new Program(types, symbols))).file.contents;
    const bound = boundNames(text);
    const suffixes: readonly string[] = Object.values(InterfaceSuffix);
    const fixedNames = [treeTypeName, plcArrayName, typesNamespace, "ArrayNode", "LeafNode", "StructNode"];

    expect(bound).toEqual([...new Set(bound)]);
    expect(bound).toEqual(expect.arrayContaining(["ST_NodeShadowed", "ST_NodeShadowedShadowed", "ST_NodeMembersShadowed"]));
    expect(fixedNames.filter((name) => suffixes.some((suffix) => name.endsWith(suffix)))).toEqual([]);
    expect(suffixes.filter((suffix) => suffixes.some((other) => other !== suffix && other.endsWith(suffix)))).toEqual([]);
  });

  it("names exactly the public and protected members of the react struct node", { timeout: 60_000 }, () => {
    const objectNames = new Set(Object.getOwnPropertyNames(Object.prototype));
    const ownNames = [...nodeApiNames].filter((name) => !objectNames.has(name));

    expect(ownNames.toSorted()).toEqual(structNodeApi().toSorted());
  });
});
