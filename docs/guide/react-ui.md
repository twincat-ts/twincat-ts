# Ready-made fields

`@twincat-ts/react-ui` holds the rules for showing and editing live PLC values: formatting, parsing, range checks, when a value is old, why a write is off, and how a write is going. It has no styling and brings no CSS or component library, so it takes on the look of your app.

```sh
npm install @twincat-ts/react-ui
```

Use as much of it as you like:

| Layer | Gives you | You write |
|---|---|---|
| Fields | Finished rows for a value or an enum | Nothing, or your own `Input`, `Button` and `Select` |
| Hooks | The state of one node, and a write call | The markup |
| Rules | Classes for parsing, formatting, arrays and struct edits, with no React | Everything else |

## A first field

```tsx
import { integerRangeOf, IntegerFormatter, IntegerParser, TypeTable, ValueField } from "@twincat-ts/react-ui";

import { PLC } from "./generated/plc/index.ts";
import * as generatedTypes from "./generated/plc/types.ts";

const types = new TypeTable(generatedTypes);
const count = PLC.MAIN.Count;
const range = integerRangeOf(count.meta.type.name, types);

export function CountField() {
  if (range === undefined) {
    return null;
  }

  return <ValueField node={count} formatter={new IntegerFormatter(range)} parser={new IntegerParser(range)} />;
}
```

The field shows the live value, takes `42` or `16#2A`, rejects what the type can't hold, and turns itself off with a reason while the PLC isn't in Run. Without a `parser` it only shows the value.

`TypeTable` wraps the generated `types.ts`. It resolves an alias, a subrange or an enum to its base type and bounds.

| PLC type | Formatter | Parser |
|---|---|---|
| Integers up to 32 bits | `IntegerFormatter` | `IntegerParser` |
| `REAL`, `LREAL` | `FloatFormatter` | `FloatParser` |
| 64-bit integers and times | `Int64Formatter` | `Int64Parser` |
| `TIME`, `TOD`, `DATE`, `DT` | `Time32Formatter` | `Time32Parser` |
| `STRING(n)` | `StringFormatter` | `StringParser` |
| Enums | `EnumFormatter` | `EnumRawParser`, or `EnumField` for both |
| Any single value, by its type name | `LeafFormatter` | `LeafParser` |

## Fields

| Export | Draws |
|---|---|
| `ValueField` | One value: label, state, value, its bytes, the write in flight, and `WriteControl` when it has a `parser` |
| `EnumField` | One enum: the same row, with `EnumWriteControl` |
| `WriteControl` | Presets, a free entry, `Write`, and the error or hint. It takes a `handle` from `useWrite`, for a row you draw yourself |
| `EnumWriteControl` | A button per member, or a dropdown from four members up, beside a raw entry |
| `PlainArrayGrid` | A read-only table of one `ArrayCase`, on the PLC's indices |
| `PlainStructTree` | A read-only nested list of one `StructTree` |

`PlainArrayGrid` and `PlainStructTree` have no replaceable parts. To draw arrays and structs your own way, read `ArrayCase` and `StructTree` directly.

## Hooks

```tsx
import { LeafFormatter, LeafType, RowState, TypeTable, useLiveValue, useWrite } from "@twincat-ts/react-ui";

const speed = PLC.MAIN.Speed;
const formatter = new LeafFormatter(LeafType.of(speed.meta.type.name, new TypeTable(generatedTypes)));

export function Speed() {
  const reading = useLiveValue(speed);
  const { status, write } = useWrite(speed);

  return (
    <button disabled={reading.state !== RowState.live || status.isWriting} onClick={() => void write(0)}>
      Reset {reading.value === undefined ? "" : formatter.text(reading.value)}
    </button>
  );
}
```

`reading.state` is `waiting`, `live`, `stale`, `mismatch` or `unreadable`. `write` never rejects. It reports a failure in `status`.

## Marking values read-only

A PLC variable with `{attribute 'hmiReadOnly'}`, or inside something that has it, gets no write control in `ValueField` and `EnumField`. This only shapes the page. To refuse the write, use the gateway's [access policy](gateway.md#restricting-access).

With `WriteControl` or `EnumWriteControl` you decide: pass `ReadOnlyMarks.valueNote` as `readOnlyNote` when `new ReadOnlyMarks(carriesAttribute).covers(node)` is true, and `undefined` otherwise. `carriesAttribute` comes from `@twincat-ts/react`.

## Supplying components

```tsx
<FieldComponentsProvider Input={Input} Button={Button} Select={Select}>
  <ValueField node={plc.MAIN.speed} formatter={formatter} parser={parser} />
</FieldComponentsProvider>
```

The provider takes only these three, and each is optional: one left out draws as plain HTML. The nearest provider wins, with no merging. Define the components outside render, because a new component identity remounts its controls. Any component library works. The example page uses [shadcn](https://ui.shadcn.com).

### Button

**A supplied button must stay focusable and hoverable while off, so it can state why: it passes attributes through to a native `<button>`, and doesn't use native `disabled`.** Many design-system buttons can't do this once they are `disabled`, so don't map `aria-disabled` to their `disabled` prop unless it keeps focus and hover. A component that only spreads its props onto `<button>` already complies.

| Attribute | Value |
|---|---|
| `type` | Always `button`. Pass it through, because the controls sit inside a `<form>` |
| `data-intent` | `preset`, `write` or `dismiss`, as `ButtonIntent` holds them, so an app can draw each kind apart |
| `aria-label` | The full name, such as `Write -128 to MAIN.ints.s8` |
| `aria-pressed` | On an enum member's button, once the PLC's value is known |
| `aria-disabled` | `true` while off |
| `aria-describedby` | While off, the `hidden` element the field renders with the reason |
| `title` | The reason while off, unless it already shows on screen |
| `onClick` | Does nothing while off |
| `children` | The visible text |

### Input

A supplied input also passes attributes through, and stays focusable while off.

| Attribute | Value |
|---|---|
| `value`, `onChange` | The controlled text. Edits are ignored while off |
| `placeholder` | What the empty input takes, such as `-128..127`, from the parser's `placeholder` |
| `aria-label` | The full name, such as `New value for MAIN.ints.s8` |
| `aria-invalid` | `true` while the text doesn't parse |
| `aria-disabled`, `readOnly` | `true` while off |
| `aria-describedby` | The elements the field renders with the inline note and the reason |
| `title` | The reason while off, unless it already shows on screen |
| `autoComplete`, `spellCheck` | `off`, `false` |

The field holds the accessible reason and drops clicks, edits and Enter while off, whatever the supplied control does. A control may replace `title` with its own tooltip. No supplied control needs a `ref`.

### Select

A dropdown's own API rarely matches a native `<select>`, so `Select` is a small adapter. It may be natively disabled while off, because it only fills the `Raw` input, and the input and `Write` beside it state the same reason.

| Prop | Value |
|---|---|
| `value` | The selected option's value. The empty text selects none |
| `onValueChange` | Called with the chosen option's value, or the empty text for none |
| `options` | Each with a `value` and a `label` |
| `placeholder` | What shows while nothing is selected |
| `aria-label`, `aria-describedby` | The full name, and while off the `hidden` element with the reason |
| `offReason` | Why the dropdown is off, or `undefined` while it works |

## Styling

Every field and plain default takes a `className` on its root. Everything else is reachable through these attributes, which are public API.

| Attribute | Values |
|---|---|
| `data-part` | `field`, `label`, `state`, `writing`, `value`, `as-of`, `bytes`, `message`, `write-control`, `write-line`, `entry-note`, `read-only-note`, `write-feedback`, `feedback-line`, `enum-writes`, `enum-segments`, `enum-raw`, `enum-raw-label`, `array-grid`, `type`, `array-slice`, `struct-tree`, `tree-lines`, `tree-branch`, `tree-leaf`, `read-only-label` |
| `data-state` | The row state: `waiting`, `live`, `stale`, `mismatch` or `unreadable` |
| `data-stale` | On a value shown while Stale |
| `data-error` | On an entry note that is an error |
| `data-phase` | On the feedback line: `failed` or `unconfirmed` |
