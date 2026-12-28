import { type FSWatcher, watch } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, dirname } from "node:path";
import { pathToFileURL } from "node:url";

import type { ProgramLayout } from "@twincat-ts/protocol";

/** Quiet time after the last write of the file before it is read again. */
const settleMs = 100;

/** Whom a watched `LayoutFile` tells. */
export interface LayoutFileListener {
  /** Takes each layout that differs from the one before. */
  readonly onLayout: (layout: ProgramLayout) => void;
  /** Receives why a changed file cannot be used; the next change tries again. */
  readonly onError: (error: unknown) => void;
}

/** The generated `layout.ts` on disk, loaded at start and, when watched, again on each change. */
export class LayoutFile {
  /** Absolute path of the file. */
  readonly path: string;
  #source: string | undefined;
  #loads = 0;
  #watcher: FSWatcher | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(path: string) {
    this.path = path;
  }

  /** The layout table the file exports as `layout`; throws when it exports none. */
  async load(): Promise<ProgramLayout> {
    const source = await readFile(this.path, "utf8");
    this.#loads += 1;
    // Node keeps each module it has imported under its URL, so every load needs its own.
    const url = `${pathToFileURL(this.path).href}?load=${String(this.#loads)}`;
    const generated: unknown = await import(url);
    const layout: unknown =
      typeof generated === "object" && generated !== null ? Reflect.get(generated, "layout") : undefined;
    if (!isProgramLayout(layout)) {
      throw new Error(`${this.path} exports no generated layout table named layout.`);
    }

    this.#source = source;
    return layout;
  }

  /** Loads the file again after each change of its content, until `close`. */
  watch(listener: LayoutFileListener): void {
    // The folder is watched because a file that is replaced takes its own watcher with it.
    this.#watcher = watch(dirname(this.path), (_event, name) => {
      if (name !== basename(this.path)) {
        return;
      }

      clearTimeout(this.#timer);
      this.#timer = setTimeout(() => {
        void this.#reload(listener);
      }, settleMs);
    });
    this.#watcher.on("error", listener.onError);
  }

  /** Stops watching. */
  close(): void {
    clearTimeout(this.#timer);
    this.#watcher?.close();
    this.#watcher = undefined;
  }

  async #reload({ onLayout, onError }: LayoutFileListener): Promise<void> {
    try {
      if ((await readFile(this.path, "utf8")) === this.#source) {
        return;
      }

      onLayout(await this.load());
    } catch (error) {
      onError(error);
    }
  }
}

function isProgramLayout(value: unknown): value is ProgramLayout {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const types: unknown = Reflect.get(value, "types");
  const symbols: unknown = Reflect.get(value, "symbols");
  return typeof types === "object" && types !== null && typeof symbols === "object" && symbols !== null;
}
