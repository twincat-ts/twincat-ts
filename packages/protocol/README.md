# @twincat-ts/protocol

The messages between the [twincat-ts](../../README.md) gateway and its clients, and the types they share. Use it directly to write a client without React.

> twincat-ts is an independent community project. It is not affiliated with, endorsed by, or supported by Beckhoff Automation. TwinCAT® is a registered trademark of Beckhoff Automation GmbH.

```sh
npm install @twincat-ts/protocol
```

```ts
import { decode, encode, type GatewayMessage } from "@twincat-ts/protocol";

const socket = new WebSocket("ws://127.0.0.1:8851");
socket.binaryType = "arraybuffer";
socket.onopen = () => socket.send(encode({ op: "subscribe", paths: ["MAIN.Speed"] }));
socket.onmessage = ({ data }) => console.log(decode(data) as GatewayMessage);
```

| Export | Holds |
|---|---|
| `encode`, `decode` | Messages to and from MessagePack frames, with 64-bit integers as `bigint` |
| `ClientMessage`, `GatewayMessage` | The type of every message |
| `formatPath`, `parsePath` | Symbol paths such as `GVL.m[1,2].x`, to and from their parts |
| `PlcArray` | An array addressed by the PLC's own indices |
| `NodeMeta` | The comment and pragmas of a symbol |

[Wire protocol](../../docs/reference/protocol.md) describes each message and what a client has to take care of.
