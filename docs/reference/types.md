# PLC types in TypeScript

| PLC type | TypeScript type | Notes |
|---|---|---|
| `BOOL`, `BIT` | `boolean` | |
| `SINT`, `INT`, `DINT`, `USINT`, `UINT`, `UDINT`, `BYTE`, `WORD`, `DWORD` | `number` | |
| `LINT`, `ULINT`, `LWORD` | `bigint` | A `number` is exact only up to 2^53 |
| `REAL`, `LREAL` | `number` | A `REAL` keeps its exact 32-bit value, so 0.1 reads as 0.10000000149011612 |
| `TIME`, `TOD` | `number` | Milliseconds |
| `DATE`, `DT` | `number` | Seconds since 1970 |
| `LTIME`, `LDATE`, `LDT`, `LTOD` | `bigint` | Nanoseconds |
| `XINT`, `UXINT`, `XWORD`, `PVOID` | `number` or `bigint` | By the PLC's platform, 32 or 64 bits |
| `STRING(n)` | `string` | Windows-1252, or UTF-8 with the pragma `TcEncoding` |
| `WSTRING` | `Opaque` | Not supported |
| Enum | A constant object, and a union of its values | A value the enum doesn't declare passes through unchanged |
| Alias, subrange | A type of the same name | `typeInfo` holds a subrange's bounds |
| Struct, function block | An interface of its members | With `EXTENDS`, inherited members come first |
| `UNION` | An interface of its members | Each member is decoded from the same bytes |
| `ARRAY` with every lower bound 0 | `readonly T[]` | Several dimensions give nested arrays |
| `ARRAY` with another lower bound | `PlcArray` | Uses the PLC's indices, see [Arrays](../guide/react.md#arrays) |
| `POINTER TO` | `bigint` or `number` | The address, by the PLC's platform. The target isn't read |
| `REFERENCE TO T` | `T` | The target's value. Inside a struct it is `undefined` while unset |

An enum is a plain object, so its names work as values:

```ts
export const E_Mode = { Off: 0, Auto: 1, Manual: 2 } as const;
export type E_Mode = (typeof E_Mode)[keyof typeof E_Mode];

await PLC.MAIN.Mode.set(E_Mode.Auto);
```

## What a write accepts

A write must fit the PLC type exactly. The gateway rejects anything else with a message that names the path, and never shortens a value or fills one in.

| Write | Rule |
|---|---|
| Number | An integer type takes whole numbers within its range. 64-bit types take a `bigint` |
| `STRING(n)` | At most `n` bytes, and only characters its encoding has |
| Struct | Every member, and no others |
| Array | Exactly the declared number of elements |
| `UNION` | One member. The rest of the union's bytes become 0. In a write of a struct that holds the union, its largest member counts |
| Function block, or anything that holds one | Rejected, because it would overwrite the block's internal data. Write its members by path |
| Struct with a `REFERENCE TO` member | Rejected. Write its other members by path |
| `REFERENCE TO`, by its own path | Writes the target |

## Atomic reads and writes

**A value travels in one ADS request, however large it is. A struct or array never arrives half updated, on the page or in the PLC.**

* This holds for a struct that one PLC task uses.
* Two paths are two requests, and can come from different PLC cycles. To change two members together, write the struct that holds them.
* The last write wins. Writing a struct also overwrites what the PLC changed in it since you read it.
* A `REFERENCE TO` member is read by itself, so its value can be a cycle apart from the rest of its struct.
