/** Runs `read` under the app's change tracking and calls `onChange` when its result changes; returns the stop call. */
export type Observe = (read: () => unknown, onChange: () => void) => () => void;
