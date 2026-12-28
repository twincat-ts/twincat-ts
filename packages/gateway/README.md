# @twincat-ts/gateway

A Node process that connects to a TwinCAT PLC over ADS and serves its values to browsers over a websocket. Part of [twincat-ts](../../README.md).

> twincat-ts is an independent community project. It is not affiliated with, endorsed by, or supported by Beckhoff Automation. TwinCAT® is a registered trademark of Beckhoff Automation GmbH.

```sh
npm install @twincat-ts/gateway
npx twincat-ts-gateway gateway.config.json
```

```json
{
  "target": { "amsNetId": "192.168.1.10.1.1", "adsPort": 851 },
  "layoutPath": "src/generated/plc/layout.ts"
}
```

* One ADS notification per symbol, shared by every page that shows it.
* Reconnects by itself after a PLC restart, a download or a network drop.
* Compares the generated types with the PLC, and refuses to decode a value whose type changed.
* Connects through a TwinCAT router, or over ADS-over-MQTT without one.

**Everything on the gateway's computer can read and write every PLC variable, unless you pass an `AccessPolicy`.** By default it listens on `127.0.0.1` only, and refuses web pages from other sites.

[Running the gateway](../../docs/guide/gateway.md) covers the configuration, MQTT and restricting access. [Wire protocol](../../docs/reference/protocol.md) describes the messages.
