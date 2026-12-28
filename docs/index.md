---
layout: home
titleTemplate: Build TwinCAT HMIs in TypeScript
hero:
  name: twincat-ts
  text: Build TwinCAT HMIs in TypeScript
  tagline: Your PLC's own symbols on a web page, as typed, live objects.
  actions:
    - theme: brand
      text: Get started
      link: /getting-started
    - theme: alt
      text: Run the example
      link: /example
    - theme: alt
      text: How it works
      link: /guide/how-it-fits
features:
  - title: Types from your PLC build
    details: Structs, function blocks, enums, arrays, references and more. Rename a PLC variable, and the page stops compiling.
    link: /reference/types
  - title: Live in both directions
    details: A page gets each change of the symbols it shows, and writes back with one call.
    link: /guide/react
  - title: Atomic structs
    details: A whole struct travels in one ADS request, so neither side sees half an update.
    link: /reference/types#atomic-reads-and-writes
  - title: Checked against the running PLC
    details: After a download, the gateway finds every path whose type changed. It reconnects by itself.
    link: /guide/plc-changes
  - title: Pages that build themselves
    details: Comments, pragmas and types are there at runtime, so a page can draw a struct it has never seen.
    link: /guide/generating-types#comments-and-pragmas
  - title: Access rules on the server
    details: The gateway decides which paths may be read or written, whatever the page asks for.
    link: /guide/gateway#restricting-access
  - title: No extra license or server
    details: ADS comes with TwinCAT. There is no OPC UA server to license, and no certificates to exchange.
    link: /guide/how-it-fits#why-ads
  - title: Works with your stack
    details: React hooks, unstyled fields and a Vite plugin, or any framework over a documented websocket protocol.
    link: /guide/how-it-fits#which-packages-you-need
---

<!-- The front matter above draws the start page of the docs site. -->

```tsx
function Conveyor() {
  const speed = PLC.MAIN.Conveyor.Speed.use(); // typed, and live while on screen
  const stop = () => PLC.MAIN.Conveyor.Speed.set(0); // written to the PLC

  return <button onClick={stop}>Stop ({speed} mm/s)</button>;
}
```
