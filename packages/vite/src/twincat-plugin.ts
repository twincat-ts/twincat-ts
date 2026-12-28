import { relative, resolve } from "node:path";

import { normalizePath, type Plugin } from "vite";

import { TypeRefresh } from "./type-refresh.ts";

/** Where `twincat` reads the PLC's types and writes the generated files. */
export interface TwincatOptions {
  /** Path of the `.tmc` the PLC build writes, relative to the Vite root. */
  readonly tmc: string;
  /** Directory of the generated files, relative to the Vite root. */
  readonly out: string;
  /** Name the index file exports the node tree under; the same default as `twincat-ts gen`. */
  readonly root?: string;
}

const pluginName = "twincat-ts";

/**
 * Regenerates the types when the dev server starts and each time the PLC build writes the `.tmc`, then reloads the page.
 * A production build and Vitest use the committed files as they are.
 */
export function twincat(options: TwincatOptions): Plugin {
  let generatedFolder = "";
  let refresh: TypeRefresh | undefined;

  return {
    name: pluginName,
    apply: (_config, { command, mode, isPreview }) => command === "serve" && mode !== "test" && isPreview !== true,

    configResolved(config) {
      generatedFolder = `${normalizePath(resolve(config.root, options.out))}/`;
    },

    async configureServer(server) {
      const { root, logger } = server.config;
      const { hot } = server.environments.client;
      const tmcPath = normalizePath(resolve(root, options.tmc));
      const types = new TypeRefresh({
        generation: { tmcPath, outDir: resolve(root, options.out), rootName: options.root },
        tmcName: normalizePath(relative(root, tmcPath)),
        logger,
        onFailed: (message) => {
          hot.send({ type: "error", err: { message, stack: "", plugin: pluginName, id: tmcPath } });
        },
        onRecovered: () => {
          hot.send({ type: "full-reload" });
        },
      });
      refresh = types;

      server.watcher.add(tmcPath);
      server.watcher.on("all", (event, file) => {
        if (event !== "unlink" && normalizePath(file) === tmcPath) {
          types.schedule();
        }
      });
      await types.run();
    },

    // A hot update would hand components a new node tree that nothing has connected, so the page starts over instead.
    hotUpdate({ file, modules }) {
      if (this.environment.name !== "client" || !file.startsWith(generatedFolder)) {
        return undefined;
      }

      if (modules.some((module) => module.type === "js")) {
        this.environment.hot.send({ type: "full-reload" });
      }

      return [];
    },

    buildEnd() {
      refresh?.cancel();
    },
  };
}
