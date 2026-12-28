#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";

import { createAdsClient } from "./ads/ads-client-factory.ts";
import { CodecAdsPort } from "./ads/codec-ads-port.ts";
import { AdsClientAdapter } from "./ads/raw/ads-client-adapter.ts";
import { parseConfigFile } from "./config-file.ts";
import { type GatewayConfig, resolveConfig } from "./config.ts";
import { GatewayLog } from "./gateway-log.ts";
import { Gateway } from "./gateway.ts";
import { LayoutFile } from "./layout-file.ts";

/** Config file read when the command line names none, relative to the working directory. */
const defaultConfigFile = "gateway.config.json";

/** Signals that stop the gateway. */
const stopSignals = ["SIGINT", "SIGTERM"] as const;

/** The gateway one config file describes, with its layout path resolved against the file's directory. */
class GatewayLaunch {
  readonly config: GatewayConfig;
  /** Absolute path of the generated `layout.ts`. */
  readonly layoutPath: string;

  constructor(config: GatewayConfig, layoutPath: string) {
    this.config = config;
    this.layoutPath = layoutPath;
  }

  /** The launch the JSON config file at `configPath` describes; throws when it cannot be used. */
  static async read(configPath: string): Promise<GatewayLaunch> {
    const text = await readFile(configPath, "utf8");
    const config = resolveConfig(parseConfigFile(text));
    if (config.layoutPath === undefined) {
      throw new Error(`${configPath} names no layoutPath, the generated layout.ts to decode with.`);
    }

    return new GatewayLaunch(config, resolve(dirname(configPath), config.layoutPath));
  }

  /** A gateway over ads-client, the adapter and the codec, not yet started; with `watchLayout` it takes each change of the layout file. */
  async gateway(watchLayout: boolean): Promise<Gateway> {
    const layoutFile = new LayoutFile(this.layoutPath);
    const layout = await layoutFile.load();
    const client = createAdsClient(this.config);
    const ads = new CodecAdsPort(new AdsClientAdapter(client), layout);
    const log = new GatewayLog(this.target, (line) => {
      console.log(line);
    });
    const gateway = new Gateway({
      ads,
      config: this.config,
      onError: (error) => {
        log.error(error);
      },
      onConnectFailed: (error) => {
        log.connectFailed(error);
      },
      onPageRefused: (origin) => {
        log.pageRefused(origin);
      },
    });
    gateway.onStatus((status) => {
      log.status(status);
    });
    if (watchLayout) {
      layoutFile.watch({
        onLayout: (changed) => {
          log.layoutChanged();
          ads.useLayout(changed);
          gateway.layoutChanged();
        },
        onError: (error) => {
          log.layoutFailed(error);
        },
      });
    }

    return gateway;
  }

  /** The PLC the gateway serves, by name and ADS address. */
  get target(): string {
    const { name, amsNetId, adsPort } = this.config.target;
    return `${name} at ${amsNetId}:${String(adsPort)}`;
  }
}

/** Stops `gateway` on the first stop signal, then exits. */
function stopOnSignals(gateway: Gateway): void {
  const stop = async (signal: string): Promise<void> => {
    console.log(`Stopping the gateway on ${signal}.`);
    try {
      await gateway.stop();
    } catch (error) {
      console.error("The gateway failed to stop cleanly.", error);
      process.exitCode = 1;
    }

    process.exit();
  };

  for (const signal of stopSignals) {
    process.once(signal, (received) => {
      void stop(received);
    });
  }
}

async function main(args: readonly string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: { "watch-layout": { type: "boolean", default: false } },
  });
  const configPath = resolve(positionals[0] ?? defaultConfigFile);
  const launch = await GatewayLaunch.read(configPath);
  const gateway = await launch.gateway(values["watch-layout"]);
  await gateway.start();
  stopOnSignals(gateway);

  console.log(`Gateway for ${launch.target} listening on port ${String(gateway.port)}.`);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error("The gateway failed to start.", error);
  process.exitCode = 1;
}
