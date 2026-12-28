# Reading and writing in React

## Connect once

```ts
import { connect } from "@twincat-ts/react";

import { PLC } from "./generated/plc/index.ts";

connect(PLC, { url: "ws://127.0.0.1:8851" });
```

Call it before the first render. It returns the connection, whose `close()` ends it. The socket reconnects by itself, and every value on the page catches up without a reload.

| Option | Holds | Default |
|---|---|---|
| `url` | Address of the gateway | Required |
| `requestTimeoutMs` | How long a read or write waits for its answer | `5000` |
| `heartbeatIntervalMs` | Time between pings | `2000` |
| `heartbeatTimeoutMs` | Silence after which the connection counts as lost | `5000` |

## Live values

`PLC` is a tree of nodes with the PLC's own names. Every node, from one `BOOL` to a whole struct, works the same way:

```tsx
function Conveyor() {
  const status = PLC.MAIN.Conveyor.Status.use();

  return <p>Velocity: {status?.fVelocity ?? "no value yet"} mm/s</p>;
}
```

* `.use()` is a hook. It subscribes while the component is mounted and re-renders on each change.
* It returns `undefined` until the first value arrives, so a default never looks like a PLC value.
* The path you use is the path you subscribe to. Using `Status.fVelocity` doesn't fetch the rest of `Status`.

## Read once and write

```ts
const recipe = await PLC.MAIN.Recipe.read();

await PLC.MAIN.Speed.set(12.5);
```

* `.read()` reads without subscribing.
* `.set()` writes exactly the node you call it on. On a struct it takes the whole struct and writes it [at once](../reference/types.md#atomic-reads-and-writes).
* The value on the page changes when the PLC reports it, not when you write it.
* Both reject when the gateway refuses, the PLC reports an error or no answer comes in time. [PLC types in TypeScript](../reference/types.md#what-a-write-accepts) lists what a write accepts.

## Arrays

Array elements use the PLC's indices. For `Levels : ARRAY[5..10] OF INT`:

```ts
PLC.MAIN.Levels.at(5).use(); // one element, subscribed on its own

const levels = PLC.MAIN.Levels.use(); // the whole array, a PlcArray
levels?.at(5);
for (const [[index], value] of levels?.entries() ?? []) {
  console.log(index, value);
}
```

* An array whose bounds all start at 0 gives a plain JavaScript array. Any other gives a `PlcArray`, on which `levels[0]` is a compile error.
* `.at(i, j)` takes one index per dimension.

## Connection state

```tsx
const { state, plc, mismatched } = usePlcConnection();
```

| Field | Values |
|---|---|
| `state` | `connecting`, `live` or `disconnected`: the link to the gateway |
| `plc` | `run`, `stop`, `offline`, or `undefined` before the gateway reports it |
| `mismatched` | Paths whose generated type doesn't match the PLC |

After a disconnect, `.use()` keeps returning the last value. Show that it's old, or hide it. Each node says more about its own value:

| Property | Says |
|---|---|
| `lastUpdate` | When the value arrived (`at`), and whether it is still `current` |
| `unreadable` | Why the gateway can't read the path, such as a reference that isn't set |
| `mismatched` | Whether this path's type doesn't match the PLC |

## MobX

The values live in a [MobX](https://mobx.js.org) store. Inside a component wrapped in `observer()` from `mobx-react-lite`, read `.value`, `.lastUpdate`, `.unreadable` and `.mismatched` directly. That suits a component that walks a struct of unknown shape. Your project must resolve to the same MobX version as `@twincat-ts/react`.

Outside React, `observe` keeps a value subscribed:

```ts
import { observe } from "@twincat-ts/react";

const stop = observe(
  () => PLC.MAIN.Speed.value,
  () => console.log(PLC.MAIN.Speed.value),
);
```

## Walking a struct

A struct node lists its members in the PLC's order, each with its [comment and pragmas](generating-types.md#comments-and-pragmas). A parameter page can build itself from that:

```tsx
{PLC.MAIN.Params.members.map((member) => (
  <label key={member.path}>{member.meta.comment ?? member.path}</label>
))}
```

A PLC variable named like something every node has, such as `value` or `path`, isn't a property. Reach it with `node.member("value")`. The generator warns about each one.
