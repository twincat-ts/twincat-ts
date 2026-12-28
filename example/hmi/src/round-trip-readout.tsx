import { useSyncExternalStore } from "react";

import type { RoundTripMeter } from "./round-trip-meter.ts";

/** The header readout of the page's write round trips; it never announces its updates. */
export function RoundTripReadout({ meter }: { meter: RoundTripMeter }) {
  const report = useSyncExternalStore(meter.subscribe, meter.readReport);

  return (
    <div className="text-right">
      <p>
        Round trip: <span className="font-mono">{report.figures}</span>
      </p>
      <p className="font-mono text-muted-foreground">{report.context}</p>
    </div>
  );
}
