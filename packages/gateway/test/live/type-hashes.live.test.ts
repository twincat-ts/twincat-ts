import { LayoutKind, TypeHasher, type TypeLayout } from "@twincat-ts/protocol";
import { beforeAll, describe, expect, it } from "vitest";

import { createAdsClient } from "../../src/ads/ads-client-factory.ts";
import { LiveTypeLayouts } from "../../src/ads/raw/live-type-layout.ts";
import { BenchClient, benchConfig, isLive } from "./bench.ts";
import { layout } from "./example-plc/layout.ts";

const typeNames = Object.keys(layout.types);

/** The types `held` holds by value, which its type hash covers. */
function heldTypes(held: TypeLayout): string[] {
  switch (held.kind) {
    case LayoutKind.struct:
    case LayoutKind.union: {
      return held.members.map((member) => member.type);
    }
    case LayoutKind.array: {
      return [held.elementType];
    }
    case LayoutKind.alias: {
      return [held.baseType];
    }
    default: {
      return [];
    }
  }
}

/** Every generated type and every type it holds, as the PLC reports them; a name the PLC has no layout for is left out. */
function liveClosure(layouts: LiveTypeLayouts): Record<string, TypeLayout> {
  const live: Record<string, TypeLayout> = {};
  const visited = new Set<string>();
  const pending = [...typeNames];
  for (let name = pending.pop(); name !== undefined; name = pending.pop()) {
    if (visited.has(name)) {
      continue;
    }

    visited.add(name);
    const found = layouts.get(name);
    if (found !== undefined) {
      live[name] = found;
      pending.push(...heldTypes(found));
    }
  }

  return live;
}

describe.skipIf(!isLive)("the example PLC's live data types", () => {
  let live: Record<string, TypeLayout> = {};
  let hasher = new TypeHasher(live);

  beforeAll(async () => {
    const config = benchConfig(BenchClient.typeHashes);
    const client = createAdsClient(config);
    await client.connect();
    try {
      live = liveClosure(await LiveTypeLayouts.read(client));
      hasher = new TypeHasher(live);
    } finally {
      await client.disconnect();
    }
  }, 30_000);

  it.each(typeNames)("%s hashes live as it was generated", (name) => {
    expect(Object.hasOwn(live, name), `the PLC reports ${name}`).toBe(true);
    expect(hasher.hash(name)).toBe(layout.types[name as keyof typeof layout.types].hash);
  });
});
