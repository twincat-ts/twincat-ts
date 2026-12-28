import { globSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const packageDir = resolve(import.meta.dirname, "..");
const protocolEntry = resolve(packageDir, "../protocol/src/index.ts");

/** What the rules' closure may import beyond its own files: the protocol package, and the codec library it uses. */
const rulesPackages = ["@twincat-ts/protocol", "@msgpack/msgpack"];

/** What the public API may import beyond its own files: what the rules may, plus React and the bindings. */
const publicApiPackages = [...rulesPackages, "react", "@twincat-ts/react"];

const importPatterns = [
  /\bfrom\s+"([^"]+)"/g,
  /\bimport\s+"([^"]+)"/g,
  /\bimport\(\s*"([^"]+)"\s*\)/g,
  /\brequire\(\s*"([^"]+)"\s*\)/g,
];

/** Every module `source` names, in value, type-only and side-effect imports and exports alike. */
function specifiersIn(source: string): string[] {
  return importPatterns.flatMap((pattern) => [...source.matchAll(pattern)].map((match) => match[1] ?? ""));
}

/** Whether the walker reads `specifier` as one of the package's own source files; a relative stylesheet is not one. */
function namesSourceFile(specifier: string): boolean {
  return specifier.startsWith(".") && (specifier.endsWith(".ts") || specifier.endsWith(".tsx"));
}

/** Every package and non-TypeScript file reachable from `entries`, following relative imports. */
function closureOf(entries: readonly string[]): { readonly files: Set<string>; readonly outside: Set<string> } {
  const files = new Set<string>();
  const outside = new Set<string>();
  const pending = [...entries];

  for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
    if (files.has(file)) {
      continue;
    }

    files.add(file);
    for (const specifier of specifiersIn(readFileSync(file, "utf8"))) {
      if (namesSourceFile(specifier)) {
        pending.push(join(dirname(file), specifier));
      } else if (specifier === "@twincat-ts/protocol") {
        pending.push(protocolEntry);
      } else {
        outside.add(specifier);
      }
    }
  }

  return { files, outside };
}

/** Every rules module an app can reach, without its tests and test doubles. */
function ruleSources(): string[] {
  const sources = globSync("src/rules/**/*.{ts,tsx}", { cwd: packageDir }).map((file) => file.replaceAll("\\", "/"));
  const shipped = sources.filter((file) => !file.includes("/testing/") && !isTestFile(file));
  return shipped.map((file) => join(packageDir, file));
}

function isTestFile(file: string): boolean {
  return file.endsWith(".test.ts") || file.endsWith(".test.tsx");
}

function slashed(files: Set<string>): string[] {
  return [...files].map((file) => file.replaceAll("\\", "/"));
}

describe("specifiersIn", () => {
  it("sees every way a module can be named, type-only ones included", () => {
    const source = [
      'import type { ReactNode } from "react";',
      'import "./sections.css";',
      'export * from "mobx";',
      'export type { Ref } from "react-dom";',
      'type Lazy = import("@base-ui/react").Lazy;',
      "import {",
      "  a,",
      '} from "./a.ts";',
    ].join("\n");

    expect(specifiersIn(source)).toEqual(
      expect.arrayContaining(["react", "./sections.css", "mobx", "react-dom", "@base-ui/react", "./a.ts"]),
    );
  });
});

describe("namesSourceFile", () => {
  it("follows relative TypeScript of both kinds, and nothing else", () => {
    expect(namesSourceFile("./a.ts")).toBe(true);
    expect(namesSourceFile("../b/c.tsx")).toBe(true);
    expect(namesSourceFile("./sections.css")).toBe(false);
    expect(namesSourceFile("react")).toBe(false);
  });
});

describe("the rules", () => {
  const { files, outside } = closureOf(ruleSources());

  it("reach no package but the protocol and its codec library, transitively", () => {
    expect([...outside].filter((specifier) => !rulesPackages.includes(specifier))).toEqual([]);
  });

  it("walk the rules, through the protocol package", () => {
    const names = slashed(files);

    expect(names.some((name) => name.endsWith("rules/shared/write-model.ts"))).toBe(true);
    expect(names.some((name) => name.endsWith("protocol/src/codec.ts"))).toBe(true);
    expect(names.filter((name) => name.includes("/hooks/"))).toEqual([]);
  });
});

describe("the public API", () => {
  const { files, outside } = closureOf([join(packageDir, "src/index.ts")]);

  it("reaches no package but the protocol, its codec library, React and the bindings, transitively", () => {
    expect([...outside].filter((specifier) => !publicApiPackages.includes(specifier))).toEqual([]);
  });

  it("walks the rules and the hooks, through the protocol package", () => {
    const names = slashed(files);

    expect(names.some((name) => name.endsWith("rules/shared/write-model.ts"))).toBe(true);
    expect(names.some((name) => name.endsWith("hooks/use-write.ts"))).toBe(true);
    expect(names.some((name) => name.endsWith("protocol/src/codec.ts"))).toBe(true);
  });

  it("holds no test double", () => {
    const names = slashed(files);

    expect(names.filter((name) => name.includes("/testing/") || isTestFile(name))).toEqual([]);
  });
});

describe("the package manifest", () => {
  const manifest = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8")) as {
    readonly dependencies: Record<string, string>;
    readonly peerDependencies?: Record<string, string>;
    readonly description: string;
  };

  it("depends only on the protocol and react packages", () => {
    expect(Object.keys(manifest.dependencies).toSorted()).toEqual(["@twincat-ts/protocol", "@twincat-ts/react"]);
  });

  it("allows only React as a peer", () => {
    expect(Object.keys(manifest.peerDependencies ?? {})).toEqual(["react"]);
  });

  it("carries the disclosure in its description and README", () => {
    const disclosure =
      "twincat-ts is an independent community project. It is not affiliated with, endorsed by, or supported by Beckhoff Automation. TwinCAT® is a registered trademark of Beckhoff Automation GmbH.";
    const readme = readFileSync(join(packageDir, "README.md"), "utf8");

    expect(manifest.description).toContain(disclosure);
    expect(readme).toContain(disclosure);
  });
});
