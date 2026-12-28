import { reaction } from "mobx";
import { useCallback, useSyncExternalStore } from "react";

/** Anything with an observable live value, such as a node of the generated tree. */
export interface ObservedValue<T> {
  /** The latest value, or `undefined` before one arrives. */
  readonly value: T | undefined;
}

/** The live value of `node`, re-rendering on each change; `undefined` until the gateway delivers one. */
export function useNode<T>(node: ObservedValue<T>): T | undefined {
  // The reaction observes `node.value`, which subscribes the path while the component is mounted.
  const subscribe = useCallback(
    (onChange: () => void) =>
      reaction(
        () => node.value,
        () => {
          onChange();
        },
      ),
    [node],
  );

  return useSyncExternalStore(subscribe, () => node.value);
}
