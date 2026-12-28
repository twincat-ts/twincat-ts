import { formatPath, LayoutKind, parsePath, type ProgramLayout, TypeHasher, type TypeLayout } from "@twincat-ts/protocol";

import { CodecError } from "../codec/base-coders.ts";
import { LayoutTable } from "../codec/layout-table.ts";
import type { DriftCheck } from "./ads-port.ts";
import { DriftError } from "./drift-error.ts";
import type { RawAds } from "./raw/raw-ads.ts";

/** The PLC's live layouts and type hashes during one check, each type fetched at most once. */
class LiveTypes {
  readonly #raw: RawAds;
  readonly #fetches = new Map<string, Promise<TypeLayout | undefined>>();
  readonly #layouts: Record<string, TypeLayout> = {};
  // The hasher reads `#layouts` as it fills, so a type is hashed only once every type it holds has arrived.
  readonly #hasher = new TypeHasher(this.#layouts);

  constructor(raw: RawAds) {
    this.#raw = raw;
  }

  /** The live hash of `typeName`, or undefined when the PLC has no layout for it. */
  async hash(typeName: string): Promise<string | undefined> {
    await this.#fetchHeld(typeName);
    if (!Object.hasOwn(this.#layouts, typeName)) {
      return undefined;
    }

    return this.#hasher.hash(typeName);
  }

  /** `typeName` as its live layout spells it, so two builds' names for one array compare equal. */
  async spelling(typeName: string): Promise<string> {
    await this.#fetchHeld(typeName);
    return this.#hasher.spelling(typeName);
  }

  /** Fetches `typeName` and every type it holds by value, which its hash covers. */
  async #fetchHeld(typeName: string): Promise<void> {
    const visited = new Set<string>();
    let pending = [typeName];
    while (pending.length > 0) {
      for (const name of pending) {
        visited.add(name);
      }

      const layouts = await Promise.all(pending.map((name) => this.#layout(name)));
      const held = new Set(layouts.flatMap(heldTypes));
      pending = [...held].filter((name) => !visited.has(name));
    }
  }

  #layout(typeName: string): Promise<TypeLayout | undefined> {
    const known = this.#fetches.get(typeName);
    if (known !== undefined) {
      return known;
    }

    const fetching = this.#raw.typeLayout(typeName).then((layout) => {
      if (layout !== undefined) {
        this.#layouts[typeName] = layout;
      }

      return layout;
    });
    this.#fetches.set(typeName, fetching);
    return fetching;
  }
}

/**
 * Whether each path still matches the generated layout table, kept per path until `reset`.
 * A path matches when the PLC reports its symbol under the generated type name, or a reference's target, and each type it decodes through hashes the same live.
 */
export class PathDrift {
  readonly #raw: RawAds;
  readonly #program: ProgramLayout;
  readonly #table: LayoutTable;
  readonly #generated: TypeHasher;
  readonly #verdicts = new Map<string, boolean>();
  #epoch = 0;

  constructor(raw: RawAds, program: ProgramLayout) {
    this.#raw = raw;
    this.#program = program;
    this.#table = new LayoutTable(program);
    this.#generated = new TypeHasher(program.types);
  }

  /** Checks each of `paths`, fetching each live type once, and keeps every verdict until `reset`. */
  async check(paths: readonly string[]): Promise<DriftCheck> {
    const epoch = this.#epoch;
    const live = new LiveTypes(this.#raw);
    const verdicts = await Promise.all(paths.map((path) => this.#matches(path, live)));
    const matched = paths.filter((_, index) => verdicts[index] === true);
    const mismatched = paths.filter((_, index) => verdicts[index] !== true);
    // A reset while the check ran makes its verdicts stale, so they are returned but not kept.
    if (epoch === this.#epoch) {
      for (const path of paths) {
        this.#verdicts.set(path, matched.includes(path));
      }
    }

    return { matched, mismatched };
  }

  /** Resolves when `path` matches, checking it first when no verdict is kept; rejects with a `DriftError` otherwise. */
  async require(path: string): Promise<void> {
    const kept = this.#verdicts.get(path);
    const matches = kept ?? (await this.check([path])).mismatched.length === 0;
    if (!matches) {
      throw new DriftError(path);
    }
  }

  /** Forgets every verdict, as a connect or an online change does. */
  reset(): void {
    this.#verdicts.clear();
    this.#epoch += 1;
  }

  async #matches(path: string, live: LiveTypes): Promise<boolean> {
    const declared = this.#declaredType(path);
    if (declared === undefined) {
      return false;
    }

    const reported = this.#reportedType(declared);
    const symbol = await this.#raw.symbolInfo(path);
    if (symbol === undefined || !(await this.#sameType(reported, symbol.typeName, live))) {
      return false;
    }

    const types = this.#decodedTypes(reported);
    const hashes = await Promise.all(types.map((type) => live.hash(type === reported ? symbol.typeName : type)));
    return types.every((type, index) => hashes[index] === this.#program.types[type]?.hash);
  }

  /** Whether the PLC's name for a type means the generated one; only an array of an alias can go by two names. */
  async #sameType(generated: string, reported: string, live: LiveTypes): Promise<boolean> {
    return reported === generated || (await live.spelling(reported)) === this.#generated.spelling(generated);
  }

  /** The generated type name of `path` before any `REFERENCE TO` is followed; undefined for a path the table lacks. */
  #declaredType(path: string): string | undefined {
    if (Object.hasOwn(this.#program.symbols, path)) {
      return this.#program.symbols[path];
    }

    try {
      return this.#memberType(path);
    } catch (error) {
      if (error instanceof CodecError || error instanceof SyntaxError) {
        return undefined;
      }

      throw error;
    }
  }

  /** The type name ADS reports for a path declared as `declared`, which for a `REFERENCE TO X` symbol or member is `X`. */
  #reportedType(declared: string): string {
    const layout = this.#layoutOf(declared);
    return layout?.kind === LayoutKind.pointer && layout.reference ? layout.target : declared;
  }

  /** The declared type of the member or element `path` names inside its holder. */
  #memberType(path: string): string | undefined {
    const segments = parsePath(path);
    const last = segments.at(-1);
    if (segments.length < 2 || last === undefined) {
      return undefined;
    }

    const holderPath = formatPath(segments.slice(0, -1));
    const holder = this.#table.unwrap(this.#table.resolve(holderPath).type, holderPath).layout;
    if (typeof last !== "string") {
      return holder?.kind === LayoutKind.array ? holder.elementType : undefined;
    }

    if (holder?.kind !== LayoutKind.struct && holder?.kind !== LayoutKind.union) {
      return undefined;
    }

    return holder.members.find((member) => member.name === last)?.type;
  }

  /** The generated types a value of `declared` decodes through: itself, a `REFERENCE TO`'s target, and each reference member's target. */
  #decodedTypes(declared: string): string[] {
    const decoded = this.#referenceTarget(declared) ?? declared;
    const types = new Set([declared, decoded, ...this.#referenceMemberTargets(decoded)]);
    return [...types].filter((type) => Object.hasOwn(this.#program.types, type));
  }

  /** The target of `typeName` when it is a `REFERENCE TO`, through any aliases. */
  #referenceTarget(typeName: string): string | undefined {
    let layout = this.#layoutOf(typeName);
    while (layout?.kind === LayoutKind.alias) {
      layout = this.#layoutOf(layout.baseType);
    }

    return layout?.kind === LayoutKind.pointer && layout.reference ? layout.target : undefined;
  }

  /** The target of each `REFERENCE TO` held by value inside `typeName`, which the gateway reads through its own handle. */
  #referenceMemberTargets(typeName: string): string[] {
    const targets: string[] = [];
    const visited = new Set<string>();
    const pending = heldTypes(this.#layoutOf(typeName));
    for (let name = pending.pop(); name !== undefined; name = pending.pop()) {
      if (visited.has(name)) {
        continue;
      }

      visited.add(name);
      const target = this.#referenceTarget(name);
      if (target !== undefined) {
        targets.push(target);
        continue;
      }

      pending.push(...heldTypes(this.#layoutOf(name)));
    }

    return targets;
  }

  #layoutOf(typeName: string): TypeLayout | undefined {
    return Object.hasOwn(this.#program.types, typeName) ? this.#program.types[typeName] : undefined;
  }
}

/** The types `layout` holds by value, which its type hash covers. */
function heldTypes(layout: TypeLayout | undefined): string[] {
  switch (layout?.kind) {
    case LayoutKind.struct:
    case LayoutKind.union: {
      return layout.members.map((member) => member.type);
    }
    case LayoutKind.array: {
      return [layout.elementType];
    }
    case LayoutKind.alias: {
      return [layout.baseType];
    }
    default: {
      return [];
    }
  }
}
