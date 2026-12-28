# Generating types

`@twincat-ts/codegen` reads the `.tmc` file that a PLC build writes and generates TypeScript from it. It needs neither a PLC nor TwinCAT, so it also runs in CI.

## From the command line

```sh
npx twincat-ts gen --tmc ../plc/MyPlc/MyPlc.tmc --out src/generated/plc
```

| Option | Holds |
|---|---|
| `--tmc` | Path of the `.tmc` file |
| `--out` | Folder for the generated files |
| `--root` | Name the symbol tree is exported under, `PLC` by default |

It writes only the files whose content changed. It exits with 0 on success, 1 when the `.tmc` can't be used and 2 when the arguments are wrong. A warning doesn't fail the run.

## From Vite

`@twincat-ts/vite` runs the same generator inside the dev server:

```ts
import { twincat } from "@twincat-ts/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [twincat({ tmc: "../plc/MyPlc/MyPlc.tmc", out: "src/generated/plc" })],
});
```

| Option | Holds |
|---|---|
| `tmc` | Path of the `.tmc` file, relative to the Vite root |
| `out` | Folder for the generated files, relative to the Vite root |
| `root` | Name the symbol tree is exported under, `PLC` by default |

* It generates when the dev server starts and after each PLC build, then reloads the page.
* A production build and Vitest use the generated files as they are, so commit them.
* When it can't use a `.tmc`, it keeps the last good files and shows the reason in the terminal and the browser.
* Start the gateway with `--watch-layout`, so that it takes the new types too.

## What it generates

| File | Holds | Used by |
|---|---|---|
| `index.ts` | The symbol tree, exported as `PLC` | Your page |
| `types.ts` | An interface per struct and function block, a constant object per enum, and `typeInfo` with each alias, subrange and enum's base type and bounds | Your page |
| `tree.ts` | The type of the symbol tree | `index.ts` |
| `descriptor.ts` | The structure, comments and pragmas of every symbol | `index.ts` |
| `layout.ts` | The memory layout of every type | Gateway |

`layout.ts` and `tree.ts` never reach the browser.

## Comments and pragmas

PLC comments become the text your editor shows on hover. Comments and `{attribute ...}` pragmas are also there at runtime, on each node's `meta`:

```ts
PLC.MAIN.Params.fSpeed.meta;
// {
//   comment: "Conveyor speed setpoint",
//   attributes: { unit: "mm/s", hmiEditable: true },
//   type: { name: "LREAL", comment: undefined, attributes: {} },
// }
```

A pragma without a value, such as `{attribute 'hmiEditable'}`, is `true`. The comment and pragmas of a variable stay separate from those of its type.

## Types it can't represent

A type it can't represent, such as `WSTRING`, becomes `Opaque`: its raw bytes, with no fields. The generator prints a warning and carries on, and code that reaches into such a type fails to compile.
