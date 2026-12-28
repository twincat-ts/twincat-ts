# Wire protocol

This page describes the messages between the gateway and a client. You need it to write a client without `@twincat-ts/react`.

## Connection

* A plain websocket, on `ws://127.0.0.1:8851` by default. A browser page from another computer gets HTTP 403, unless the gateway [allows its address](../guide/gateway.md#restricting-access). There is no subprotocol, login or version number yet. Until 1.0, a release may change the messages.
* Each message is one binary frame that holds one [MessagePack](https://msgpack.org) map. Its `op` key names the message.
* The gateway drops a frame that it can't read, and doesn't answer it.

`encode` and `decode` in `@twincat-ts/protocol` handle the frames, and `ClientMessage` and `GatewayMessage` are their types. A client in another language needs these rules:

| Value | In MessagePack |
|---|---|
| Integers up to 32 bits, `REAL`, `LREAL` | The gateway always sends a 64-bit float. It takes a float, or an integer format of up to 32 bits |
| 64-bit types | The gateway sends `int 64` or `uint 64`. It takes those, and any other number that is whole and below 2^53 |
| `STRING` | `str` |
| Opaque types | `bin` |
| Struct, union | `map` with the member names as keys |
| Array | `array`, nested per dimension, from the lowest index up |
| An unset reference in a struct | Its key is left out |

[PLC types in TypeScript](types.md) lists the value of each PLC type.

## Symbol paths

A path is the symbol's full name in the PLC's own spelling: `MAIN.Speed`, `GVL.Axes[3].Position`, `MAIN.Matrix[1,2]`. Indices are the PLC's, separated by commas without spaces. `formatPath` and `parsePath` convert between a path and its parts.

## Client to gateway

| `op` | Fields | Effect |
|---|---|---|
| `subscribe` | `paths: string[]` | Sends the current value of each path as it arrives, then every change |
| `unsubscribe` | `paths: string[]` | Ends those subscriptions |
| `read` | `id: number`, `path: string` | Reads once. Answered by `result` |
| `write` | `id: number`, `path: string`, `value` | Writes once. Answered by `result` |
| `ping` | `t: number` | Answered at once by `pong` with the same `t` |

* You choose `id`, and the answer carries it back. Use a new one for each request.
* The gateway handles one client's messages in the order they arrive, one at a time. Only `ping` skips the queue.
* A path has one subscription per client. Subscribing to it again changes nothing, and one `unsubscribe` ends it.

## Gateway to client

| `op` | Fields | When |
|---|---|---|
| `hello` | `target: string`, `symbolVersion: number`, `typesHash: string` | First, on every connection. `typesHash` is reserved and empty |
| `status` | `plc: "run" \| "stop" \| "offline"`, `mismatched: string[]` | After `hello`, and on each change |
| `values` | `updates: { path, seq, value }[]` | When subscribed values change |
| `result` | `id: number`, and `value` or `error: string` | Once per `read` and `write`. An `error` means that it failed |
| `unreadable` | `path: string`, `reason: string`, `adsError?: number` | A subscribed path can't be read. `adsError` is the ADS error code, if there is one |
| `readable` | `path: string` | A path that was `unreadable` works again |
| `pong` | `t: number` | The answer to `ping` |

* `values` gathers the changes of one cycle, 10 ms by default. A path that changes twice in a cycle is sent once, with its latest value.
* `seq` counts the updates of one path, starting at 1. It rises for as long as the gateway runs, and starts over when the gateway restarts. It orders the updates only. A `write` isn't checked against it, so the last write wins.
* `status.mismatched` names subscribed paths whose [type no longer matches the PLC](../guide/plc-changes.md#types-that-no-longer-match). They get no values until they match again.
* A successful `write` has a `result` with no `value`. The new value arrives through `values`.
* The gateway doesn't send `unreadable` while the PLC is `offline`. It subscribes again by itself when the PLC returns.

## A session

```mermaid
sequenceDiagram
  participant C as Client
  participant G as Gateway
  C->>G: connect
  G->>C: hello { target: "PLC", … }
  G->>C: status { plc: "run", mismatched: [] }
  C->>G: subscribe { paths: ["MAIN.Speed"] }
  G->>C: values { updates: [{ path: "MAIN.Speed", seq: 1, value: 10 }] }
  C->>G: write { id: 1, path: "MAIN.Speed", value: 12.5 }
  G->>C: result { id: 1 }
  G->>C: values { updates: [{ path: "MAIN.Speed", seq: 2, value: 12.5 }] }
```

## Writing a client

* **Reconnect yourself.** The gateway keeps nothing about a client that left. On each new connection, forget every `seq`, subscribe again, and read each path once.
* **Prefer the live update.** A `read` can be answered after a newer `values` arrived. Treat a value you read as older than any update on the same connection.
* **Read again after `readable`.** The value may have changed while the path couldn't be read, and the PLC sends an update only on a change.
* **Send `ping`.** A browser can't see that a network cable was pulled. Treat a few seconds without any message as a lost connection.
* **Treat values as old** while the socket is closed, or while `plc` is `stop` or `offline`.
