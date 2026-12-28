# Contributing

## Setting up

You need Node 24.2 or later and the [pnpm](https://pnpm.io) version that `packageManager` in `package.json` names.

```sh
pnpm install
pnpm typecheck
pnpm lint
pnpm test
```

CI runs the same checks on every push. Each must pass with no errors and no warnings, and none needs a PLC.

| Command | Does |
|---|---|
| `pnpm dev`, `pnpm dev:mqtt` | Runs the example's page, and its gateway through a TwinCAT router or over MQTT |
| `pnpm vitest run --project gateway` | Runs the tests of one package, by folder name |
| `pnpm build` | Builds each package into its `dist` |
| `pnpm docs:dev` | Serves the documentation site |

Inside the workspace the packages run from their TypeScript sources. Only a published package uses `dist`.

## Code

* Node runs the sources directly, so write only TypeScript that can be erased: no `enum`, `namespace`, parameter properties or decorators. Where you want an enum, use an `as const` object and a union of its values.
* Everything a package exports is public. Document a change to it in `docs/`.
* `docs/` holds what a user of twincat-ts needs to know, as it is now.
* Every README and every `description` in a `package.json` carries the note that this project isn't affiliated with Beckhoff.
* Don't edit `example/hmi/src/components/ui/`. Those are stock shadcn files.

Each package keeps to its own job:

* `.tmc` parsing lives only in `packages/codegen`.
* The gateway decodes values from the generated `layout.ts`. The ADS client below it only carries raw bytes.
* `@twincat-ts/react-ui` carries no styling: no CSS, Tailwind, Base UI or shadcn. `example/hmi` imports only its public API.
* MobX classes call `makeObservable(this, { ... })` in the constructor, without decorators.
* `pytwincat` drives `example/scripts` only. No package depends on it.

## Live tests

Tests named `*.live.test.ts` need the example PLC project in Run. They run only with `TWINCAT_TS_LIVE=1` set, against the PLC that `packages/gateway/test/live/bench.config.json` names. They write to it, so never point them at a machine.

After a change to the PLC project, run `pnpm --filter @twincat-ts/example-hmi gen` and `pnpm --filter @twincat-ts/codegen golden:update`.

## Tools for the example PLC

`example/scripts` builds the example PLC project and runs it on a PLC without opening XAE by hand. It needs Windows with TwinCAT 3 XAE, and [uv](https://docs.astral.sh/uv/). It uses [pytwincat](https://github.com/NathanRWoodward/pytwincat), pinned to a commit in `pyproject.toml`.

| Command, from the root | Does |
|---|---|
| `uv run --project example/scripts build-example` | Builds the project, activates it, restarts TwinCAT on the target, then downloads and runs the PLC |
| `uv run --project example/scripts python -m build_example.reconnect` | Stops and runs the PLC while a client checks that its subscriptions resume |
| `node example/scripts/clients/latency.ts` | Times writes through a running gateway. Start one with `pnpm dev:gateway` or `pnpm dev:mqtt-gateway` first |
| `uv run --project example/scripts ruff check example/scripts` | Checks the Python code |

Save and close `Example.sln` in XAE first, because both PLC commands open it in a hidden window of their own.

The target is a soft PLC in Docker by default. Name another with `--net-id 5.12.34.56.1.1 --platform "TwinCAT RT (x64)"`. This computer needs an ADS route to it. **Activating replaces the target's boot project and restarts TwinCAT on it, so never name a PLC that runs a machine.**

The default target expects these containers:

| Setting | Value |
|---|---|
| Runtime | Container `tc31-xar-base`, AMS NetID `15.15.15.15.1.1`, PLC port 851 |
| Platform | `TwinCAT OS (x64-E)` |
| Route | ADS-over-MQTT, through the broker in container `ads-mosquitto` on host port 1884 |
