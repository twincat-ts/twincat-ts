import { LayoutKind, type ProgramLayout } from "@twincat-ts/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createAdsClient } from "../../src/ads/ads-client-factory.ts";
import { CodecAdsPort } from "../../src/ads/codec-ads-port.ts";
import { PlcState, type PlcStateChange } from "../../src/ads/plc-state.ts";
import { AdsClientAdapter } from "../../src/ads/raw/ads-client-adapter.ts";
import { ArrayShape } from "../../src/codec/layout-table.ts";
import { BenchClient, benchConfig, isLive } from "./bench.ts";
import { layout } from "./example-plc/layout.ts";
import { within } from "./within.ts";

/** [ms] How long the whole batch may take to open and deliver its first values over the bench broker. */
const BATCH_TIMEOUT_MS = 30_000;

/** Cycle time the gateway sets on every subscription. */
const CYCLE_TIME_MS = 10;

const rootPath = "MAIN.LinearAxis";

/** Every leaf path under `path` of type `typeName`: struct and union members and array elements, down to values with no members. */
function leafPaths(path: string, typeName: string): string[] {
  const types: ProgramLayout["types"] = layout.types;
  const type = Object.hasOwn(types, typeName) ? types[typeName] : undefined;
  switch (type?.kind) {
    case LayoutKind.alias: {
      return leafPaths(path, type.baseType);
    }
    case LayoutKind.struct:
    case LayoutKind.union: {
      return type.members.flatMap((member) => leafPaths(`${path}.${member.name}`, member.type));
    }
    case LayoutKind.array: {
      const shape = new ArrayShape(type);
      const elements = Array.from({ length: shape.count }, (_, flat) => shape.elementPath(path, flat));
      return elements.flatMap((element) => leafPaths(element, type.elementType));
    }
    default: {
      return [path];
    }
  }
}

/** A path whose subscribe rejected, with the reason. */
interface OpenFailure {
  readonly path: string;
  readonly reason: string;
}

describe.skipIf(!isLive)("CodecAdsPort over AdsClientAdapter under one subscribe batch of every MAIN.LinearAxis leaf", () => {
  const config = benchConfig(BenchClient.gateway);
  const port = new CodecAdsPort(new AdsClientAdapter(createAdsClient(config)), layout);
  const paths = leafPaths(rootPath, layout.symbols[rootPath]);
  const changes: PlcStateChange[] = [];

  beforeAll(async () => {
    const connection = await port.connect();
    expect(connection.plcState, "the PLC in Run before the batch").toBe(PlcState.run);
    port.onPlcState((change) => changes.push(change));
  });

  afterAll(async () => {
    await port.disconnect();
  });

  it(
    "opens every leaf, delivers a value for each, and leaves the PLC in Run",
    async () => {
      const valued = new Set<string>();
      const allValued = Promise.withResolvers<undefined>();
      const openings = paths.map((path) =>
        port.subscribe(path, CYCLE_TIME_MS, () => {
          valued.add(path);
          if (valued.size === paths.length) {
            allValued.resolve(undefined);
          }
        }),
      );

      const batch = Promise.all([Promise.allSettled(openings), port.checkPaths(paths)]);
      const [opened, check] = await within(batch, BATCH_TIMEOUT_MS, `the ${String(paths.length)} subscriptions`);
      const failures = paths.flatMap((path, index): OpenFailure[] => {
        const outcome = opened[index];
        return outcome?.status === "rejected" ? [{ path, reason: String(outcome.reason) }] : [];
      });

      expect(paths.length).toBeGreaterThan(300);
      expect(failures).toEqual([]);
      expect(check.mismatched).toEqual([]);

      // A timeout here leaves the unvalued paths for the assert below to name.
      await within(allValued.promise, BATCH_TIMEOUT_MS, "a value of every leaf").catch(() => undefined);
      const waiting = paths.filter((path) => !valued.has(path));

      expect(waiting).toEqual([]);
      expect(changes).toEqual([]);

      await port.disconnect();
      const reconnected = await port.connect();

      expect(reconnected.plcState, "the PLC in Run after the batch").toBe(PlcState.run);
    },
    3 * BATCH_TIMEOUT_MS,
  );
});
