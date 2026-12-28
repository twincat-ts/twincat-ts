import { ConnectionState, PlcConnection, type PlcRunState } from "@twincat-ts/react";

import type { LinkReader } from "../rules/shared/link-reader.ts";

/** The link of the connection `connect` opened; `disconnected` with no PLC state when none is open. */
export class AppLink implements LinkReader {
  get state(): ConnectionState {
    return PlcConnection.currentState;
  }

  get plc(): PlcRunState | undefined {
    return PlcConnection.current?.store.plcState;
  }
}
