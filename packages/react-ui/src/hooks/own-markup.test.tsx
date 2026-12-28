// @vitest-environment jsdom
import { ConnectionState, type LeafNode, PlcConnection } from "@twincat-ts/react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { rowStateMarks, useLiveValue, useNodeText, useWrite, useWriteOff, type ValueFormatter } from "../index.ts";
import { connectFakeGateway } from "./testing/fake-gateway.ts";

const decimal: ValueFormatter<number> = { text: (value) => String(value) };

/** A row an app writes itself, from nothing but the package's public API. */
function OwnRow({ node }: { readonly node: LeafNode<number> }) {
  const reading = useLiveValue(node);
  const text = useNodeText(reading, decimal);
  const handle = useWrite(node);
  const writeOff = useWriteOff(reading.disabledReason, handle.status);

  return (
    <article>
      <h1>{rowStateMarks[reading.state].word}</h1>
      <p>{text.message ?? text.text}</p>
      <button
        type="button"
        aria-disabled={writeOff.off}
        title={writeOff.reason}
        onClick={() => {
          void handle.write(9);
        }}
      >
        write
      </button>
    </article>
  );
}

describe("a row in an app's own markup", () => {
  afterEach(() => {
    cleanup();
    PlcConnection.current?.close();
  });

  it("answers its state, its text, why it can't be written, and how to write it", async () => {
    const { plc, gateway } = connectFakeGateway();
    const view = render(<OwnRow node={plc.MAIN.speed} />);
    const heading = () => view.getByRole("heading").textContent;
    const line = () => view.getByRole("article").querySelector("p")?.textContent;
    const button = view.getByRole("button");

    expect(heading()).toBe(rowStateMarks.waiting.word);
    expect(line()).toBe("No value yet");
    expect(button.getAttribute("title")).toBe("Disabled until the first reading arrives.");

    act(() => {
      gateway.startSession();
      gateway.deliver("MAIN.speed", 3);
    });
    expect(heading()).toBe(rowStateMarks.live.word);
    expect(line()).toBe("3");
    expect(button.getAttribute("aria-disabled")).toBe("false");
    expect(button.getAttribute("title")).toBeNull();

    await act(async () => {
      button.click();
      await Promise.resolve();
    });
    expect(gateway.writes).toEqual([9]);

    act(() => {
      gateway.moveTo(ConnectionState.disconnected);
    });
    expect(heading()).toBe(rowStateMarks.stale.word);
    expect(button.getAttribute("title")).toBe("Disabled while the gateway is disconnected.");
  });
});
