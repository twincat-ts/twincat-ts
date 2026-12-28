import { type LiveReading, useWriteOff, type WriteHandle } from "@twincat-ts/react-ui";

import { GuardedButton } from "@/components/guarded-controls";

import { WriteFeedback } from "../shared/index.ts";

/** What one `Toggle` button writes. */
interface ToggleControlProps<T> {
  readonly path: string;
  readonly reading: LiveReading<T>;
  readonly toggled: (value: T) => T;
  readonly handle: WriteHandle<T>;
}

/** A button that writes the opposite of the shown value, with the write's result beside it. */
export function ToggleControl<T>({ path, reading, toggled, handle }: ToggleControlProps<T>) {
  const off = useWriteOff(reading.disabledReason, handle.status).reason;
  const shown = reading.shown;

  const toggle = () => {
    if (shown === undefined) {
      return;
    }

    void handle.write(toggled(shown));
  };

  return (
    <div className="flex items-center gap-3">
      <GuardedButton name={`Toggle ${path}`} offReason={off} variant="secondary" onPress={toggle}>
        Toggle
      </GuardedButton>
      <WriteFeedback status={handle.status} onDismiss={handle.dismiss} />
    </div>
  );
}
