# @twincat-ts/react

Live TwinCAT PLC values in React. A component subscribes to a PLC symbol while it uses it, and re-renders when the PLC changes it. Part of [twincat-ts](../../README.md).

> twincat-ts is an independent community project. It is not affiliated with, endorsed by, or supported by Beckhoff Automation. TwinCAT® is a registered trademark of Beckhoff Automation GmbH.

```sh
npm install @twincat-ts/react @twincat-ts/protocol
```

```tsx
import { usePlcConnection } from "@twincat-ts/react";

import { PLC } from "./generated/plc/index.ts";

export function Speed() {
  const { state } = usePlcConnection();
  const speed = PLC.MAIN.Speed.use();

  return (
    <button disabled={state !== "live"} onClick={() => void PLC.MAIN.Speed.set(0)}>
      {speed ?? "No value yet"}
    </button>
  );
}
```

It needs the types that `@twincat-ts/codegen` generates and a running `@twincat-ts/gateway`. [Getting started](../../docs/getting-started.md) sets up all three, and [Reading and writing in React](../../docs/guide/react.md) covers the rest.
