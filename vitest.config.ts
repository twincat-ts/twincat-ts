import { existsSync, globSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { defineConfig, type TestProjectInlineConfiguration } from "vitest/config";

const memberManifests = "{packages/*,example/hmi}/package.json";
const memberConfigNames = ["vitest.config.ts", "vite.config.ts"];

/** A workspace member as a Vitest project named after its folder, so `--project gateway` selects it. */
function memberProject(dir: string): TestProjectInlineConfiguration {
  const configPaths = memberConfigNames.map((name) => join(dir, name));
  const configFile = configPaths.find((path) => existsSync(path));
  return {
    extends: configFile ?? true,
    test: { name: basename(dir), root: dir },
  };
}

const memberDirs = globSync(memberManifests, { cwd: import.meta.dirname }).map((manifest) =>
  join(import.meta.dirname, dirname(manifest)),
);

/** True when the live tests run, which share one bench PLC and so run one file at a time. */
const isLive = process.env.TWINCAT_TS_LIVE === "1";

export default defineConfig({
  test: {
    passWithNoTests: true,
    fileParallelism: !isLive,
    projects: memberDirs.map(memberProject),
  },
});
