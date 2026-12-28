import type { ProgramLayout } from "@twincat-ts/protocol";

import { CodeWriter } from "../code-writer.ts";
import { propertyKey, stringLiteral } from "../identifiers.ts";
import { generatedHeader, protocolPackage } from "../tree/symbol-tree.ts";
import type { EmittedFile } from "../types/emit-types.ts";

/** Path of the layout file, relative to the output directory. */
export const layoutFileName = "layout.ts";

/** Name the layout file exports the layout table under. */
export const layoutName = "layout";

/** One value of a layout entry: a scalar, a flat row object, or an array of either. */
type LiteralValue = string | number | boolean | object;

/** The layout file: `layout` as `as const` data that imports only types, so Node loads it through type stripping. */
export function emitLayout(layout: ProgramLayout): EmittedFile {
  const writer = new CodeWriter();
  writer.line(generatedHeader);
  writer.blank();
  writer.line(`import type { ProgramLayout } from ${stringLiteral(protocolPackage)};`);
  writer.blank();
  writer.docComment("Bit layout of every PLC type the symbols reach and the type of each root symbol, for the gateway's codec.");
  writer.block(
    `export const ${layoutName} = {`,
    () => {
      writeTypes(writer, layout);
      writeSymbols(writer, layout);
    },
    "} as const satisfies ProgramLayout;",
  );
  return { path: layoutFileName, contents: writer.toString() };
}

function writeTypes(writer: CodeWriter, layout: ProgramLayout): void {
  writer.block(
    "types: {",
    () => {
      for (const [name, entry] of Object.entries(layout.types)) {
        writer.block(
          `${propertyKey(name)}: {`,
          () => {
            for (const [key, value] of Object.entries(entry)) {
              writeProperty(writer, key, value as LiteralValue);
            }
          },
          "},",
        );
      }
    },
    "},",
  );
}

function writeSymbols(writer: CodeWriter, layout: ProgramLayout): void {
  writer.block(
    "symbols: {",
    () => {
      for (const [path, type] of Object.entries(layout.symbols)) {
        writer.line(`${propertyKey(path)}: ${stringLiteral(type)},`);
      }
    },
    "},",
  );
}

/** Appends `key: value,`, with each element of a non-empty array on its own line. */
function writeProperty(writer: CodeWriter, key: string, value: LiteralValue): void {
  if (!Array.isArray(value) || value.length === 0) {
    writer.line(`${propertyKey(key)}: ${inlineLiteral(value)},`);
    return;
  }

  writer.block(
    `${propertyKey(key)}: [`,
    () => {
      for (const element of value as LiteralValue[]) {
        writer.line(`${inlineLiteral(element)},`);
      }
    },
    "],",
  );
}

/** `value` as a one-line TypeScript literal. */
function inlineLiteral(value: LiteralValue): string {
  if (typeof value === "string") {
    return stringLiteral(value);
  }

  if (typeof value !== "object") {
    return String(value);
  }

  if (Array.isArray(value)) {
    return `[${(value as LiteralValue[]).map(inlineLiteral).join(", ")}]`;
  }

  const fields = Object.entries(value).map(([key, field]) => `${propertyKey(key)}: ${inlineLiteral(field as LiteralValue)}`);
  return `{ ${fields.join(", ")} }`;
}
