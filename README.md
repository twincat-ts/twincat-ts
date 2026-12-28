# Build TwinCAT HMIs in TypeScript

**twincat-ts** puts your PLC's own symbols on a web page as typed, live objects.

```tsx
function Conveyor() {
  const speed = PLC.MAIN.Conveyor.Speed.use(); // typed, and live while on screen
  const stop = () => PLC.MAIN.Conveyor.Speed.set(0); // written to the PLC

  return <button onClick={stop}>Stop ({speed} mm/s)</button>;
}
```

* **Types from your PLC build.** Structs, function blocks, enums, unions, arrays, aliases, pointers, references, strings, dates and 64-bit integers all [have a TypeScript type](docs/reference/types.md). Rename a PLC variable, and the page stops compiling.
* **Live in both directions.** A page gets each change of the symbols it shows, and writes back with `.set()`.
* **Atomic structs.** A whole struct travels in one ADS request, so [neither side sees half an update](docs/reference/types.md#atomic-reads-and-writes).
* **Checked against the running PLC.** After a download, the gateway [finds every path whose type changed](docs/guide/plc-changes.md). While you develop, a PLC build updates the types and reloads the page.
* **Pages that build themselves.** [Comments, pragmas and types](docs/guide/generating-types.md#comments-and-pragmas) are there at runtime, so a page can draw a struct it has never seen.
* **Access rules on the server.** The gateway [decides which paths may be read or written](docs/guide/gateway.md#restricting-access), whatever the page asks for.
* **No extra license or server.** [ADS comes with TwinCAT](docs/guide/how-it-fits.md#why-ads). Connect through a TwinCAT router, or over MQTT without one.

> twincat-ts is an independent community project. It is not affiliated with, endorsed by, or supported by Beckhoff Automation. TwinCAT® is a registered trademark of Beckhoff Automation GmbH.

## How it works

```mermaid
flowchart LR
  xae["TwinCAT XAE"] -- "a build writes .tmc" --> codegen["<b>codegen</b><br/>generates types"]
  codegen -- "typed symbol tree" --> page
  codegen -- "memory layout" --> gateway
  plc["TwinCAT PLC"] <-- "ADS" --> gateway["<b>gateway</b><br/>Node process"]
  gateway <-- "websocket" --> page["<b>your page</b><br/>react, react-ui"]
```

A browser can't speak ADS, so a small gateway sits between the page and the PLC. Both use types from the same PLC build.

## Try it

The [example](docs/example.md) is a TwinCAT project and a page that shows and writes every supported type:

```sh
git clone https://github.com/twincat-ts/twincat-ts.git
cd twincat-ts
pnpm install
pnpm dev
```

It needs `example/plc/Example.sln` running on a PLC. [Run the example](docs/example.md) has the steps.

## Use it in your project

> [!NOTE]
> The packages aren't on npm yet.

You need Node 24.2 or later, a TwinCAT 3 PLC project, and a React project built with Vite.

```sh
npm install @twincat-ts/react @twincat-ts/protocol
npm install --save-dev @twincat-ts/codegen @twincat-ts/vite @twincat-ts/gateway

# Generate the types from your PLC build
npx twincat-ts gen --tmc ../plc/MyPlc/MyPlc.tmc --out src/generated/plc

# Connect to the PLC that gateway.config.json names
npx twincat-ts-gateway gateway.config.json
```

[**Getting started**](docs/getting-started.md) goes from here to your first live value.

## Use only what you need

Each package is published as `@twincat-ts/` and its name.

| Package | What it does | Do you need it? |
|---|---|---|
| [`codegen`](packages/codegen) | Generates the types from your PLC build | Yes |
| [`gateway`](packages/gateway) | Connects browsers to the PLC over ADS | Yes |
| [`protocol`](packages/protocol) | The messages and types the others share | Yes. Enough on its own for a client in Vue, Svelte or plain TypeScript |
| [`react`](packages/react) | Live values, reads and writes in React | For React |
| [`react-ui`](packages/react-ui) | Unstyled fields that parse, format and check PLC values | Optional |
| [`vite`](packages/vite) | Regenerates the types on every PLC build | Optional |

## Documentation

* [Getting started](docs/getting-started.md) and [the example](docs/example.md)
* Guides: [how the pieces fit](docs/guide/how-it-fits.md), [generating types](docs/guide/generating-types.md), [the gateway](docs/guide/gateway.md), [React](docs/guide/react.md), [ready-made fields](docs/guide/react-ui.md), [PLC changes](docs/guide/plc-changes.md)
* Reference: [PLC types](docs/reference/types.md), [wire protocol](docs/reference/protocol.md)
* [Contributing](.github/CONTRIBUTING.md)

## Good to know

* **It isn't a safety system.** Machine safety belongs in the PLC and the safety controller.
* **By default, everything on the gateway's computer can write to the PLC.** Other computers and other web sites can't reach it, until you allow them. See [Restricting access](docs/guide/gateway.md#restricting-access).
* One gateway serves one PLC. `WSTRING` and PLC method calls aren't supported.

## License

[MIT](LICENSE)
