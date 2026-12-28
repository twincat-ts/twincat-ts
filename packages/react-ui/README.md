# @twincat-ts/react-ui

Unstyled React fields and hooks for showing and editing live TwinCAT PLC values. It formats and parses every PLC type, checks ranges, tells old values from live ones and says why a write is off. It brings no CSS and no component library. Part of [twincat-ts](../../README.md), and optional.

> twincat-ts is an independent community project. It is not affiliated with, endorsed by, or supported by Beckhoff Automation. TwinCAT® is a registered trademark of Beckhoff Automation GmbH.

```sh
npm install @twincat-ts/react-ui
```

```tsx
<FieldComponentsProvider Input={Input} Button={Button} Select={Select}>
  <ValueField node={PLC.MAIN.Speed} formatter={formatter} parser={parser} />
</FieldComponentsProvider>
```

Fields draw plain HTML until you pass your own components.

[Ready-made fields](../../docs/guide/react-ui.md) covers the fields, the hooks, what your components must support, and the attributes to style by.
