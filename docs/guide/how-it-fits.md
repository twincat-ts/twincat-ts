# How the pieces fit

```mermaid
flowchart LR
  xae["TwinCAT XAE"] -- ".tmc file" --> codegen["codegen"]
  codegen -- "layout.ts" --> gateway["gateway, in Node"]
  codegen -- "types and symbol tree" --> page["your page, in the browser"]
  plc["TwinCAT PLC"] <-- "ADS" --> gateway
  gateway <-- "websocket" --> page
```

1. A PLC build writes a `.tmc` file that describes every type and symbol.
2. `codegen` turns it into TypeScript: the types and symbol tree your page uses, and `layout.ts`, which tells the gateway where each value sits in PLC memory.
3. The gateway subscribes to the symbols your page shows, decodes their bytes and sends the values to the browser. Pages that show the same symbol share one ADS notification.
4. A component that uses a symbol re-renders when that symbol changes. When the last component using it goes away, the subscription ends.

Your page and the gateway read from the same generated files, so they agree on every type. The gateway also compares those types with the PLC, and [says so](plc-changes.md) when they differ.

## Which packages you need

Each package is published as `@twincat-ts/` and its name.

| Package | You need it | Leave it out when |
|---|---|---|
| `codegen` | Always, while you develop | |
| `gateway` | Always, as a Node process next to the PLC or your web server | |
| `protocol` | Always. The generated files take types from it | |
| `react` | For React pages | You use another framework |
| `react-ui` | Never required | You draw values and inputs yourself |
| `vite` | Never required | You don't use Vite, or you prefer to run the generator by hand |

## Without React

The gateway speaks a small [websocket protocol](../reference/protocol.md) that any client can use. `types.ts`, `descriptor.ts` and `layout.ts` in the generated folder don't depend on React. `index.ts` and `tree.ts` do: they build the tree of `.use()`, `.set()` and `.read()` nodes from `@twincat-ts/react`.

A client in another framework sends symbol paths as text and takes the value types from `types.ts`:

```ts
import { decode, encode, type GatewayMessage } from "@twincat-ts/protocol";

const socket = new WebSocket("ws://127.0.0.1:8851");
socket.binaryType = "arraybuffer";

socket.onopen = () => {
  socket.send(encode({ op: "subscribe", paths: ["MAIN.Speed"] }));
};

socket.onmessage = ({ data }) => {
  const message = decode(data) as GatewayMessage;
  if (message.op === "values") {
    for (const { path, value } of message.updates) {
      console.log(path, value);
    }
  }
};
```

This is the whole client for one page load. Reconnecting and resubscribing are up to you, and [the protocol page](../reference/protocol.md#writing-a-client) says what to take care of.

## Why ADS

* **No extra license.** ADS comes with TwinCAT. Beckhoff's OPC UA server, TF6100, is licensed separately. Nothing is counted or licensed per variable either.
* **No list of variables.** ADS reaches every symbol in the PLC. OPC UA needs each one marked for export.
* **Nothing else to run.** The gateway is one Node process beside your web server. There is no OPC UA server or broker to set up, and no certificates to exchange with one. If your plant already has an MQTT broker, [the gateway can use it](gateway.md#tcp-or-mqtt).
