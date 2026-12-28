import { createContext, useContext } from "react";

import type { RoundTripMeter } from "../round-trip-meter.ts";

/** The meter the sections' writes feed; `CaseSections` provides it. */
export const MeterContext = createContext<RoundTripMeter | undefined>(undefined);

/** The page's round-trip meter; throws outside `CaseSections`. */
export function useMeter(): RoundTripMeter {
  const meter = useContext(MeterContext);
  if (meter === undefined) {
    throw new Error("useWrite needs the round-trip meter that CaseSections provides.");
  }

  return meter;
}
