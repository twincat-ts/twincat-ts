# @twincat-ts/codegen

Generates typed TypeScript from the `.tmc` file that a TwinCAT PLC build writes. It needs neither a PLC nor TwinCAT, so it also runs in CI. Part of [twincat-ts](../../README.md).

> twincat-ts is an independent community project. It is not affiliated with, endorsed by, or supported by Beckhoff Automation. TwinCAT® is a registered trademark of Beckhoff Automation GmbH.

```sh
npm install --save-dev @twincat-ts/codegen
npx twincat-ts gen --tmc ../plc/MyPlc/MyPlc.tmc --out src/generated/plc
```

A PLC struct such as

```iecst
TYPE ST_Motor : STRUCT
  Speed : LREAL; // Actual speed in mm/s
  Mode : E_Mode;
END_STRUCT END_TYPE
```

becomes

```ts
export interface ST_Motor {
  /** Actual speed in mm/s */
  readonly Speed: number;
  readonly Mode: E_Mode;
}
```

The generated folder also holds the symbol tree your page uses, and the memory layout that `@twincat-ts/gateway` decodes with.

To run it from a script, call `generate({ tmcPath, outDir })`.

[Generating types](../../docs/guide/generating-types.md) covers the options and the output. [PLC types in TypeScript](../../docs/reference/types.md) lists every type.
