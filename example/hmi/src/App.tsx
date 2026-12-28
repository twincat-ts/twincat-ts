import { ModeToggle } from "@/components/theme";

import type { BannerState } from "./banner-state.ts";
import { ConnectionStatus } from "./connection-status.tsx";
import { LiveValues } from "./live-table/index.ts";
import type { RoundTripMeter } from "./round-trip-meter.ts";
import { RoundTripReadout } from "./round-trip-readout.tsx";
import { MeterContext } from "./shared/index.ts";

/** The page's models, built once at load. */
export interface AppProps {
  /** Root name of the generated tree, as the header names the target. */
  readonly target: string;
  readonly banner: BannerState;
  /** Times the page's writes; each row's writes feed it. */
  readonly meter: RoundTripMeter;
}

function TopAppBar({ target }: Pick<AppProps, "target">) {
  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b px-3">
      <h1 className="font-bold">@twincat-ts</h1>
      <span className="text-sm text-muted-foreground">
        Target: <code className="font-mono">{target}</code>
      </span>
      <div className="ml-auto">
        <ModeToggle />
      </div>
    </header>
  );
}

/** The footer: the connection state on the left, the write round trips on the right. */
function BottomAppBar({ banner, meter }: Pick<AppProps, "banner" | "meter">) {
  return (
    <footer className="flex min-h-12 shrink-0 items-center justify-between gap-6 border-t px-3 text-xs">
      <ConnectionStatus banner={banner} />
      <RoundTripReadout meter={meter} />
    </footer>
  );
}

/** The example page: a table of live values that scrolls between a top bar and a status footer. */
export function App({ target, banner, meter }: AppProps) {
  return (
    <MeterContext value={meter}>
      <div className="flex h-dvh flex-col">
        <TopAppBar target={target} />
        {/* `relative` keeps the rows' visually hidden text inside this scroll area, so the page itself never scrolls. */}
        <main className="relative min-h-0 flex-1 overflow-auto">
          <LiveValues />
        </main>
        <BottomAppBar banner={banner} meter={meter} />
      </div>
    </MeterContext>
  );
}
