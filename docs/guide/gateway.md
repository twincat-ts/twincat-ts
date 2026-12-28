# Running the gateway

The gateway is a Node process that connects to one PLC over ADS and serves its values to browsers over a websocket.

```sh
npx twincat-ts-gateway gateway.config.json
```

Without a file name it reads `gateway.config.json` in the current folder. `--watch-layout` makes it take each change of the generated types while it runs. Use that while you develop, and leave it out on a machine.

## Configuration

Through a TwinCAT router:

```json
{
  "target": { "amsNetId": "192.168.1.10.1.1", "adsPort": 851 },
  "layoutPath": "src/generated/plc/layout.ts"
}
```

Over MQTT:

```json
{
  "target": { "amsNetId": "192.168.1.10.1.1", "adsPort": 851 },
  "layoutPath": "src/generated/plc/layout.ts",
  "transport": "mqtt",
  "mqtt": {
    "brokerUrl": "mqtt://127.0.0.1:1883",
    "localAmsNetId": "192.168.1.100.1.20",
    "localAdsPort": 32020
  }
}
```

### Fields

| Field | | Holds | Default |
|---|---|---|---|
| `target` | | **The PLC** | |
| | `name` | A name for the PLC, which clients receive on connecting | `PLC` |
| | `amsNetId` | Its AMS NetID. The default is a PLC on this computer | `127.0.0.1.1.1` |
| | `adsPort` | ADS port of the PLC runtime | `851` |
| `layoutPath` | | The generated `layout.ts`, relative to this config file | Required |
| `cycleTimeMs` | | How often the PLC checks each subscribed value for a change, in ms | `10` |
| `listen` | | **The websocket** | |
| | `host` | Address it listens on | `127.0.0.1` |
| | `port` | Port it listens on | `8851` |
| | `allowedOrigins` | Pages from other computers that may connect | None |
| `transport` | | `tcp` or `mqtt` | `tcp` |
| `mqtt` | | **The broker**, for `mqtt` only | |
| | `brokerUrl` | Its `mqtt:`, `mqtts:`, `ws:` or `wss:` address | Required |
| | `localAmsNetId` | An AMS NetID for the gateway, which nothing else on the broker uses | Required |
| | `localAdsPort` | An ADS port for the gateway | Required |
| | `topicPrefix` | First level of the topics, as the PLC's route sets it | `AdsOverMqtt` |
| | `username`, `password` | Broker login | None |
| | `tls` | `ca`, `cert` and `key` as PEM text, and `rejectUnauthorized` | None |

The gateway doesn't start with a field it doesn't know, so a misspelled one can't go unnoticed. One gateway serves one PLC. For a second PLC, run a second gateway on another port.

### TCP or MQTT

* **`tcp`** connects to the TwinCAT router on the same computer, on `127.0.0.1:48898`. For a PLC on another computer, the router needs a route to it, as it does for XAE.
* **`mqtt`** uses ADS-over-MQTT through a broker, and needs no router on the gateway's computer. Choose it when the PLC is connected to a broker already, or when the local router closes the connection, as TwinCAT 3.1.4026 does when its runtime is installed in user mode.

## Restricting access

**By default, everything on the gateway's computer can read and write every PLC variable, and nothing outside it can.** There is no login, and the connection isn't encrypted.

| Who connects | What decides |
|---|---|
| Another computer | `listen.host`. Keep `127.0.0.1` unless others need the page |
| A web page | Its address. A page served from the gateway's own computer may connect. Any other needs an entry in `listen.allowedOrigins` |
| Any client, per path | Your own [access policy](#an-access-policy) |

For a page that another computer serves, or that you open by this computer's name or IP address, list the address as the browser shows it, without the path:

```json
"listen": { "host": "0.0.0.0", "allowedOrigins": ["http://192.168.1.50:8080"] }
```

`allowedOrigins` stops other web pages, not other programs, which can claim any address. For access from a network, put a reverse proxy in front that handles TLS and login. Never rely on the gateway for machine safety. That belongs in the PLC and the safety controller.

### An access policy

To allow only some paths, start the gateway from your own script and pass an `AccessPolicy`:

```ts
// gateway.ts, run with: node gateway.ts
import { type AccessPolicy, AdsClientAdapter, CodecAdsPort, createAdsClient, Gateway, resolveConfig } from "@twincat-ts/gateway";

import { layout } from "./src/generated/plc/layout.ts";

const writable = ["MAIN.Speed", "MAIN.Enabled"];

const policy: AccessPolicy = {
  allowRead: () => true,
  allowWrite: (path) => writable.includes(path),
};

const config = resolveConfig({ target: { amsNetId: "192.168.1.10.1.1" } });
const ads = new CodecAdsPort(new AdsClientAdapter(createAdsClient(config)), layout);

const gateway = new Gateway({ ads, config, policy, onError: console.error, onConnectFailed: console.error });
await gateway.start();
```

Both functions may return a promise. `allowWrite` also gets the value. A client whose read or subscription is refused sees the path as unreadable, and a refused write rejects.

A path names exactly what is written: a rule for `MAIN.Params.fSpeed` doesn't cover a write of the whole `MAIN.Params`. List what is allowed rather than what isn't.

## On a machine

* Copy the generated `layout.ts` with the page you built, from the same commit. The gateway needs nothing else from your project.
* Run it as a service that restarts it. It connects by itself when the PLC comes up later, and reconnects when the connection drops.
* Watch its output. It prints one line per change of the PLC connection, and names each path whose type doesn't match the PLC.
