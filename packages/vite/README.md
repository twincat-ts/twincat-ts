# @twincat-ts/vite

A Vite plugin that regenerates the PLC's types when you build in XAE, and reloads the page. Part of [twincat-ts](../../README.md), and optional: `npx twincat-ts gen` does the same by hand.

> twincat-ts is an independent community project. It is not affiliated with, endorsed by, or supported by Beckhoff Automation. TwinCAT® is a registered trademark of Beckhoff Automation GmbH.

```sh
npm install --save-dev @twincat-ts/vite
```

```ts
import { twincat } from "@twincat-ts/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [twincat({ tmc: "../plc/MyPlc/MyPlc.tmc", out: "src/generated/plc" })],
});
```

It works in the dev server only. A production build uses the generated files as they are, so commit them. [Generating types](../../docs/guide/generating-types.md#from-vite) covers the options.
