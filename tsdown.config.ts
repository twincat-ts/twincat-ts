import { defineConfig } from "tsdown";

/** The entry files of each published package, relative to its `src`. */
const entries = {
  protocol: ["index"],
  codegen: ["index", "cli"],
  gateway: ["index", "main"],
  react: ["index"],
  "react-ui": ["index"],
  vite: ["index"],
};

export default defineConfig(
  Object.entries(entries).map(([folder, names]) => ({
    name: folder,
    cwd: `packages/${folder}`,
    entry: names.map((name) => `src/${name}.ts`),
    dts: true,
    platform: folder.startsWith("react") || folder === "protocol" ? ("neutral" as const) : ("node" as const),
    target: "es2024",
    fixedExtension: false,
  })),
);
