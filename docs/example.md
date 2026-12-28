# Run the example

A TwinCAT project with one variable of every supported type, and a page that shows them all live and writes them back.

You need TwinCAT 3 XAE, [Node](https://nodejs.org) 24.2 or later, and [pnpm](https://pnpm.io/installation).

1. **Get the code**

   ```sh
   git clone https://github.com/twincat-ts/twincat-ts.git
   cd twincat-ts
   pnpm install
   ```

2. **Start the PLC**

   Open `example/plc/Example.sln` in XAE, choose your target, then **Activate → Login → Run**.

3. **Start the page**

   ```sh
   pnpm dev
   ```

   Open the address it prints.

That is all for a PLC on this computer.

## A PLC on another computer

Set its AMS NetID in `example/hmi/gateway.config.json`. This computer needs an ADS route to it, as XAE does.

```json
{
  "target": { "amsNetId": "192.168.1.10.1.1", "adsPort": 851 },
  "layoutPath": "src/generated/plc/layout.ts"
}
```

## Over MQTT

Set your broker and AMS NetIDs in `example/hmi/gateway.mqtt.config.json`, and start the page with `pnpm dev:mqtt` instead.

```json
{
  "target": { "amsNetId": "192.168.1.10.1.1", "adsPort": 851 },
  "layoutPath": "src/generated/plc/layout.ts",
  "transport": "mqtt",
  "mqtt": {
    "brokerUrl": "mqtt://127.0.0.1:1883",
    "localAmsNetId": "192.168.1.100.1.20",
    "localAdsPort": 32020
  }
}
```

[Running the gateway](guide/gateway.md) explains every field, and [when to choose MQTT](guide/gateway.md#tcp-or-mqtt).

## Change something

Add a variable to the PLC project and build it. The page reloads with the new types. [The example's folder](https://github.com/twincat-ts/twincat-ts/tree/main/example) says which files are worth copying.
