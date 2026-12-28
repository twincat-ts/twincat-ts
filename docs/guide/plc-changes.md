# When the PLC changes

The page and the gateway recover by themselves. Nothing here needs a reload or a restart.

| What happens | What the page sees |
|---|---|
| The PLC stops | `plc` is `stop`. Values stay at their last reading and aren't `current` |
| The PLC is unreachable | `plc` is `offline`. The gateway tries again every second |
| The gateway stops, or the network drops | `state` is `disconnected`. The page tries again after 0.25 s, then less often, up to every 10 s |
| The connection returns | Every value in use is subscribed again and read once, so nothing stays stale |
| A download or an online change | The gateway checks the type of every path in use against the PLC |

## Types that no longer match

After a download or an online change, a path whose type differs from the generated one is **mismatched**. The gateway stops sending it, and refuses to read or write it, because its bytes would decode to a wrong value. Every other path keeps running, so a change in one type doesn't break a page that doesn't use it.

* A mismatched path appears in `usePlcConnection().mismatched`, and its node's `mismatched` is `true`.
* To fix it, regenerate the types and deploy the page and `layout.ts`, or download the PLC build that the types came from.
* While you develop with the [Vite plugin](generating-types.md#from-vite), a build in XAE updates the types before the PLC has them. Changed paths are mismatched until you download the build.

Changes to comments, pragmas and enum value names don't count, because they don't change the bytes. The exception is `TcEncoding`, which sets how a string is encoded.

The check covers the gateway's `layout.ts`, not the files in the browser. Always deploy the page and `layout.ts` from the same generated files.

## Paths that can't be read

A path is **unreadable** when the gateway can't subscribe to it. The usual cause is a `REFERENCE TO` that isn't set, which gives ADS error 1796. The gateway tries again every 2 seconds, so the value appears once the reference is set.
