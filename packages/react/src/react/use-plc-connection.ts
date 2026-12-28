import { reaction } from "mobx";
import { useSyncExternalStore } from "react";

import type { PlcRunState } from "../store/plc-store.ts";
import type { ConnectionState } from "../transport/connection-state.ts";
import { PlcConnection } from "./connect.ts";

/** The app's gateway connection as a component sees it. */
export interface PlcConnectionView {
  /** Values are current PLC values only while this is `live`. */
  readonly state: ConnectionState;
  /** The PLC's run state from the current session's `status`; `undefined` until one arrives and while no socket is open. */
  readonly plc: PlcRunState | undefined;
  /** The paths the current session's `status` names as not matching the generated types; empty while no socket is open. */
  readonly mismatched: readonly string[];
}

const noPaths: readonly string[] = [];

/** The state of the connection `connect` opened, re-rendering on each change; `disconnected` when none is open. */
export function usePlcConnection(): PlcConnectionView {
  const state = useSyncExternalStore(subscribe, readState);
  const plc = useSyncExternalStore(subscribe, readPlc);
  const mismatched = useSyncExternalStore(subscribe, readMismatched);
  return { state, plc, mismatched };
}

function subscribe(onChange: () => void): () => void {
  return reaction(
    () => [readState(), readPlc(), readMismatched()],
    () => {
      onChange();
    },
  );
}

function readState(): ConnectionState {
  return PlcConnection.currentState;
}

function readPlc(): PlcRunState | undefined {
  return PlcConnection.current?.store.plcState;
}

function readMismatched(): readonly string[] {
  return PlcConnection.current?.store.mismatchedPaths ?? noPaths;
}
