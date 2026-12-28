/** Whether the PLC program runs, is stopped, or cannot be reached. */
export const PlcState = {
  /** The program runs and values change. */
  run: "run",
  /** The runtime answers but the program is stopped. */
  stop: "stop",
  /** The gateway cannot reach the runtime. */
  offline: "offline",
} as const;

export type PlcState = (typeof PlcState)[keyof typeof PlcState];

/** A transition between two PLC states, as `AdsPort.onPlcState` reports it. */
export class PlcStateChange {
  /** State before the transition. */
  readonly previous: PlcState;
  /** State after the transition. */
  readonly current: PlcState;

  constructor(previous: PlcState, current: PlcState) {
    this.previous = previous;
    this.current = current;
  }

  /** True when the program enters Run from Stop or offline. */
  get enteredRun(): boolean {
    return this.current === PlcState.run && this.previous !== PlcState.run;
  }

  /** True when the program leaves Run. */
  get leftRun(): boolean {
    return this.previous === PlcState.run && this.current !== PlcState.run;
  }
}

/** Receives each PLC-state transition. */
export type PlcStateListener = (change: PlcStateChange) => void;
