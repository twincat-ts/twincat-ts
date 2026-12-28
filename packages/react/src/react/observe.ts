import { reaction } from "mobx";

/** Keeps what `read` touches observed and calls `onChange` when its result changes; returns the stop call. */
export function observe(read: () => unknown, onChange: () => void): () => void {
  return reaction(read, () => {
    onChange();
  });
}
