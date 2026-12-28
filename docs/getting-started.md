# Getting started

This page puts one live PLC value on a React page and writes it back. To look at a finished project first, [run the example](example.md).

## What you need

* A TwinCAT 3 PLC project that you can build in XAE, on a PLC or a local runtime in Run.
* [Node](https://nodejs.org) 24.2 or later.
* An ADS connection from the computer that runs the gateway to the PLC. The usual one is a TwinCAT router on that computer with a route to the PLC. [Running the gateway](guide/gateway.md#tcp-or-mqtt) covers the other one, MQTT.
* A React 19 project built with Vite. `npm create vite@latest my-hmi -- --template react-ts` makes one.

## 1. Install

```sh
npm install @twincat-ts/react @twincat-ts/protocol
npm install --save-dev @twincat-ts/codegen @twincat-ts/vite @twincat-ts/gateway
```

The generated files import each other with their `.ts` extension. Set `"allowImportingTsExtensions": true` and `"noEmit": true` in your `tsconfig.json`. The Vite template already does.

## 2. Generate the types

Building a PLC project in XAE writes a `.tmc` file next to its `.plcproj`. It describes every type and symbol, so generating from it needs no PLC.

```sh
npx twincat-ts gen --tmc ../plc/MyPlc/MyPlc.tmc --out src/generated/plc
```

Commit the generated folder. A PLC change then shows up as a diff, and a renamed variable becomes a type error in your page.

## 3. Start the gateway

A browser can't speak ADS, so a small Node process sits between the page and the PLC. Create `gateway.config.json`:

```json
{
  "target": { "amsNetId": "127.0.0.1.1.1", "adsPort": 851 },
  "layoutPath": "src/generated/plc/layout.ts"
}
```

`127.0.0.1.1.1` is a PLC on this computer. For any other, set its AMS NetID. Then start the gateway:

```sh
npx twincat-ts-gateway gateway.config.json
```

It prints `Connected to PLC at 127.0.0.1.1.1:851, in Run.` once it reaches the PLC. Until then it prints why it can't and keeps trying.

> [!WARNING]
> The gateway lets every program and page on this computer read and write every PLC variable. Other computers can't reach it, until you change that. Read [Restricting access](guide/gateway.md#restricting-access) before you connect a real machine.

## 4. Connect the page

Call `connect` once, before the first render:

```tsx
// src/main.tsx
import { connect } from "@twincat-ts/react";
import { createRoot } from "react-dom/client";

import { App } from "./App.tsx";
import { PLC } from "./generated/plc/index.ts";

connect(PLC, { url: "ws://127.0.0.1:8851" });

const container = document.getElementById("root");
if (container) {
  createRoot(container).render(<App />);
}
```

## 5. Show and write a value

`PLC` mirrors your PLC's symbol tree, so your editor completes the path. This example expects a `Speed : LREAL` in `MAIN`:

```tsx
// src/App.tsx
import { usePlcConnection } from "@twincat-ts/react";

import { PLC } from "./generated/plc/index.ts";

export function App() {
  const { state, plc } = usePlcConnection();
  const speed = PLC.MAIN.Speed.use();

  if (state !== "live" || plc !== "run") {
    return <p>Waiting for the PLC…</p>;
  }

  return (
    <button onClick={() => void PLC.MAIN.Speed.set((speed ?? 0) + 1)}>
      Speed: {speed ?? "no value yet"}
    </button>
  );
}
```

Run `npx vite` and open the page. The number follows the PLC, and a click writes to it.

## 6. Regenerate on every PLC build

Add the plugin to `vite.config.ts`:

```ts
import { twincat } from "@twincat-ts/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), twincat({ tmc: "../plc/MyPlc/MyPlc.tmc", out: "src/generated/plc" })],
});
```

Start the gateway with `--watch-layout` while you develop. A build in XAE now updates the types and reloads the page.
