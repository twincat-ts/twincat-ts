import {
  type AccessPolicy,
  FakeAds,
  Gateway,
  type LostListener,
  PlcState,
  subscribeFailedReason,
  type SubscriptionHandle,
  type ValueListener,
} from "@twincat-ts/gateway";
import type { GatewayMessage } from "@twincat-ts/protocol";
import { autorun } from "mobx";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Backoff } from "../transport/backoff.ts";
import { ConnectionState } from "../transport/connection-state.ts";
import { catchUpSeq } from "../transport/catch-up-reads.ts";
import { GatewaySocket, type WebSocketLike } from "../transport/gateway-socket.ts";
import { PlcStore } from "./plc-store.ts";

const speed = "MAIN.fSpeed";
const unsetReference = { reason: subscribeFailedReason, adsError: 1796 };

/** A `FakeAds` whose notifications can open and send nothing, not even the current value, and whose reads can answer late. */
class SilentOpenAds extends FakeAds {
  /** Whether notifications opened from now on stay silent. */
  silent = false;
  /** Reads made from now on take the value at once and answer only when this settles. */
  readsWaitFor: Promise<void> | undefined = undefined;

  override subscribe(
    path: string,
    cycleTimeMs: number,
    onValue: ValueListener,
    onLost?: LostListener,
  ): Promise<SubscriptionHandle> {
    const listener: ValueListener = this.silent ? () => undefined : onValue;
    return super.subscribe(path, cycleTimeMs, listener, onLost);
  }

  override read(path: string): Promise<unknown> {
    const answer = super.read(path);
    return this.readsWaitFor === undefined ? answer : this.readsWaitFor.then(() => answer);
  }
}

/** Denies reading and subscribing every path. */
class DenyAllPolicy implements AccessPolicy {
  allowRead(): boolean {
    return false;
  }

  allowWrite(): boolean {
    return false;
  }
}

/** A real `GatewaySocket` and `PlcStore` over a real websocket, observing `speed` from before the socket opens. */
class StoreClient {
  /** Everything the transport delivered, oldest first. */
  readonly frames: GatewayMessage[] = [];
  readonly store: PlcStore;
  readonly #transport: GatewaySocket;
  #socket: WebSocketLike | undefined;
  #stopObserving: () => void;

  constructor(port: number) {
    this.#transport = new GatewaySocket({
      url: `ws://127.0.0.1:${String(port)}`,
      backoff: new Backoff({ initialMs: 10 }),
      createSocket: (url) => {
        this.#socket = new WebSocket(url);
        return this.#socket;
      },
    });
    this.#transport.onMessage((message) => this.frames.push(message));
    this.store = new PlcStore(this.#transport);
    this.#stopObserving = autorun(() => {
      void this.store.sample(speed);
    });
  }

  /** The frames about `speed`, in arrival order: `live` or `read` for a value, otherwise the op. */
  get story(): string[] {
    return this.frames.flatMap((frame) => {
      if (frame.op === "values") {
        const updates = frame.updates.filter((update) => update.path === speed);
        return updates.map((update) => (update.seq === catchUpSeq ? "read" : "live"));
      }

      return (frame.op === "unreadable" || frame.op === "readable") && frame.path === speed ? [frame.op] : [];
    });
  }

  /** Stops observing `speed`, which releases it. */
  release(): void {
    this.#stopObserving();
    this.#stopObserving = () => undefined;
  }

  /** Closes the websocket from this side, which makes the transport reconnect. */
  dropSocket(): void {
    this.#socket?.close();
  }

  close(): void {
    this.release();
    this.store.dispose();
    this.#transport.close();
  }
}

const gateways: Gateway[] = [];
const clients: StoreClient[] = [];

afterEach(async () => {
  for (const client of clients.splice(0)) {
    client.close();
  }

  await Promise.all(gateways.splice(0).map((gateway) => gateway.stop()));
});

/** A started gateway on a free port over a fake holding `speed` at 1.5. */
async function startedGateway(policy?: AccessPolicy, reopenIntervalMs?: number): Promise<{ fake: SilentOpenAds; gateway: Gateway }> {
  const fake = new SilentOpenAds();
  fake.define(speed, { typeName: "LREAL", byteSize: 8, value: 1.5 });
  const gateway = new Gateway({
    ads: fake,
    config: { target: { name: "PLC", amsNetId: "localhost", adsPort: 851 }, cycleTimeMs: 5 },
    policy,
    listen: { host: "127.0.0.1", port: 0 },
    retryDelayMs: 10,
    reopenIntervalMs,
  });
  gateways.push(gateway);
  await gateway.start();
  await gateway.settled();
  return { fake, gateway };
}

function connect(gateway: Gateway): StoreClient {
  const client = new StoreClient(gateway.port);
  clients.push(client);
  return client;
}

/** An ads-client style rejection for a handle on an unset `REFERENCE TO`. */
function unsetReferenceError(): Error {
  return Object.assign(new Error("Symbol has no target."), { adsError: { errorCode: 1796 } });
}

/** Moves the PLC through Stop back to Run, which re-opens every subscribed path. */
function cycleRun(fake: FakeAds): void {
  fake.setPlcState(PlcState.stop);
  fake.setPlcState(PlcState.run);
}

/** Whether a row on `speed` meets every condition of Live, so its writes are enabled. */
function rowIsLive(store: PlcStore): boolean {
  const sample = store.sample(speed);
  const linkUp = store.connectionState === ConnectionState.live && store.plcState === "run";
  const current = sample?.session === store.currentSession && sample.runPhase === store.currentRunPhase;
  return linkUp && current && store.unreadable(speed) === undefined;
}

/** Waits until `client` has received `frames` about `speed`, in that order. */
async function storyIs(client: StoreClient, frames: readonly string[]): Promise<void> {
  await vi.waitFor(() => {
    expect(client.story).toEqual(frames);
  });
}

/** A client whose subscribe at socket open failed with 1796 and whose catch-up read then succeeded. */
async function failedAtOpen(gateway: Gateway, fake: FakeAds): Promise<StoreClient> {
  fake.rejectNext("subscribe", unsetReferenceError());
  const client = connect(gateway);
  await storyIs(client, ["unreadable", "read"]);
  return client;
}

describe("An unreadable path over a real gateway: reads", () => {
  it("stays unreadable when the catch-up read at socket open succeeds", async () => {
    const { fake, gateway } = await startedGateway();

    const { store } = await failedAtOpen(gateway, fake);

    expect(store.unreadable(speed)).toEqual(unsetReference);
    expect(store.sample(speed)?.value).toBe(1.5);
    expect(rowIsLive(store)).toBe(false);
  });

  it("stays unreadable when the read arrived before the failure", async () => {
    const { fake, gateway } = await startedGateway();
    const client = connect(gateway);
    await vi.waitFor(() => {
      expect(client.story).toContain("read");
    });

    fake.setPlcState(PlcState.stop);
    fake.rejectNext("subscribe", unsetReferenceError());
    fake.setPlcState(PlcState.run);
    await vi.waitFor(() => {
      expect(client.story).toContain("unreadable");
    });

    expect(client.story.indexOf("read")).toBeLessThan(client.story.indexOf("unreadable"));
    expect(client.store.unreadable(speed)).toEqual(unsetReference);
  });

  it("stays unreadable after a one-off read", async () => {
    const { fake, gateway } = await startedGateway();
    const { store } = await failedAtOpen(gateway, fake);

    await expect(store.read(speed)).resolves.toBe(1.5);

    expect(store.unreadable(speed)).toEqual(unsetReference);
  });
});

describe("An unreadable path over a real gateway: re-open", () => {
  it("clears when the re-opened notification sends nothing, and the row goes Live on a fresh read", async () => {
    const { fake, gateway } = await startedGateway();
    const client = await failedAtOpen(gateway, fake);
    fake.setValue(speed, 2.5);
    fake.silent = true;

    cycleRun(fake);
    await storyIs(client, ["unreadable", "read", "readable", "read"]);

    expect(fake.activeSubscriptions(speed)).toHaveLength(1);
    expect(client.store.unreadable(speed)).toBeUndefined();
    expect(client.store.sample(speed)?.value).toBe(2.5);
    await vi.waitFor(() => {
      expect(rowIsLive(client.store)).toBe(true);
    });
  });

  it("delivers the first value of a re-open though it equals the last, in its own frame ahead of readable", async () => {
    const { fake, gateway } = await startedGateway();
    const client = await failedAtOpen(gateway, fake);

    cycleRun(fake);
    await vi.waitFor(() => {
      expect(client.story.slice(2, 4)).toEqual(["live", "readable"]);
    });

    expect(client.store.sample(speed)?.value).toBe(1.5);
    await vi.waitFor(() => {
      expect(rowIsLive(client.store)).toBe(true);
    });
  });

  it("goes Live on the new value when a live row's re-registration failed and its re-open sends nothing", async () => {
    const { fake, gateway } = await startedGateway();
    const client = connect(gateway);
    await vi.waitFor(() => {
      expect(client.story).toContain("live");
    });

    fake.setPlcState(PlcState.stop);
    fake.rejectNext("subscribe", unsetReferenceError());
    fake.setPlcState(PlcState.run);
    await vi.waitFor(() => {
      expect(client.store.unreadable(speed)).toEqual(unsetReference);
    });

    fake.setValue(speed, 2.5);
    fake.silent = true;
    cycleRun(fake);
    await vi.waitFor(() => {
      expect(client.story.slice(-2)).toEqual(["readable", "read"]);
    });

    expect(client.store.unreadable(speed)).toBeUndefined();
    expect(client.store.sample(speed)?.value).toBe(2.5);
    await vi.waitFor(() => {
      expect(rowIsLive(client.store)).toBe(true);
    });
  });

  it("drops a read from before the re-open that answers after it", async () => {
    const { fake, gateway } = await startedGateway();
    let answerEarlierRead = (): void => undefined;
    fake.readsWaitFor = new Promise((resolve) => {
      answerEarlierRead = resolve;
    });
    fake.rejectNext("subscribe", unsetReferenceError());
    const client = connect(gateway);
    await storyIs(client, ["unreadable"]);

    fake.readsWaitFor = undefined;
    fake.setValue(speed, 2.5);
    cycleRun(fake);
    await storyIs(client, ["unreadable", "live", "readable"]);

    answerEarlierRead();
    await vi.waitFor(() => {
      expect(client.story).toContain("read");
    });
    await expect(client.store.read(speed)).resolves.toBe(2.5);

    expect(client.story).toEqual(["unreadable", "live", "readable", "read"]);
    expect(client.store.sample(speed)?.value).toBe(2.5);
  });

  it("stays unreadable while the re-open fails again", async () => {
    const { fake, gateway } = await startedGateway();
    const client = await failedAtOpen(gateway, fake);

    fake.setPlcState(PlcState.stop);
    fake.rejectNext("subscribe", unsetReferenceError());
    fake.setPlcState(PlcState.run);
    await gateway.settled();

    expect(fake.activeSubscriptions(speed)).toEqual([]);
    expect(client.story).toEqual(["unreadable", "read"]);
    expect(client.store.unreadable(speed)).toEqual(unsetReference);
  });

  it("goes Live by itself once the path can be read, with no reconnect and no Stop", async () => {
    const { fake, gateway } = await startedGateway(undefined, 20);

    fake.rejectNext("subscribe", unsetReferenceError());
    const client = connect(gateway);

    await vi.waitFor(() => {
      expect(client.story).toContain("readable");
      expect(rowIsLive(client.store)).toBe(true);
    });
    expect(client.story[0]).toBe("unreadable");
    expect(client.frames.filter((frame) => frame.op === "hello")).toHaveLength(1);
    expect(client.store.currentRunPhase).toBe(0);
  });

  it("turns unreadable when a reference loses its target, and Live again on the new value", async () => {
    const { fake, gateway } = await startedGateway(undefined, 20);
    const client = connect(gateway);
    await vi.waitFor(() => {
      expect(rowIsLive(client.store)).toBe(true);
    });

    fake.rejectNext("subscribe", unsetReferenceError());
    fake.loseTarget(speed);
    fake.setValue(speed, 4.5);

    await vi.waitFor(() => {
      expect(rowIsLive(client.store)).toBe(true);
      expect(client.store.sample(speed)?.value).toBe(4.5);
    });
    expect(client.story.filter((frame) => frame === "unreadable" || frame === "readable")).toEqual(["unreadable", "readable"]);
  });
});

describe("An unreadable path over a real gateway: hello and release", () => {
  it("clears on the hello of a new connection", async () => {
    const { fake, gateway } = await startedGateway();
    const client = await failedAtOpen(gateway, fake);

    client.dropSocket();
    await vi.waitFor(() => {
      expect(client.frames.filter((frame) => frame.op === "hello")).toHaveLength(2);
    });

    expect(client.store.unreadable(speed)).toBeUndefined();
  });

  it("clears on release", async () => {
    const { fake, gateway } = await startedGateway();
    const client = await failedAtOpen(gateway, fake);

    client.release();

    await vi.waitFor(() => {
      expect(client.store.unreadable(speed)).toBeUndefined();
    });
  });
});

describe("An unreadable path over a real gateway: the earlier gates", () => {
  it("tells a second client, which holds it through its own read until the re-open clears both", async () => {
    const { fake, gateway } = await startedGateway();
    const first = await failedAtOpen(gateway, fake);

    const second = connect(gateway);
    await storyIs(second, ["unreadable", "read"]);

    expect(second.store.unreadable(speed)).toEqual(unsetReference);

    fake.silent = true;
    cycleRun(fake);
    await Promise.all([
      storyIs(first, ["unreadable", "read", "readable", "read"]),
      storyIs(second, ["unreadable", "read", "readable", "read"]),
    ]);

    expect(first.store.unreadable(speed)).toBeUndefined();
    expect(second.store.unreadable(speed)).toBeUndefined();
  });

  it("holds it through the last value a second client is handed when a re-registration failed", async () => {
    const { fake, gateway } = await startedGateway();
    const first = connect(gateway);
    await vi.waitFor(() => {
      expect(first.story).toContain("live");
    });

    fake.setPlcState(PlcState.stop);
    fake.rejectNext("subscribe", unsetReferenceError());
    fake.setPlcState(PlcState.run);
    await vi.waitFor(() => {
      expect(first.store.unreadable(speed)).toEqual(unsetReference);
    });

    const second = connect(gateway);
    await storyIs(second, ["live", "unreadable", "read"]);

    expect(second.store.unreadable(speed)).toEqual(unsetReference);
    expect(first.store.unreadable(speed)).toEqual(unsetReference);
  });

  it("holds a denied path, whose read is denied too, through a re-open of other paths", async () => {
    const { fake, gateway } = await startedGateway(new DenyAllPolicy());
    const client = connect(gateway);
    await storyIs(client, ["unreadable"]);

    await expect(client.store.read(speed)).rejects.toThrow("not allowed");
    cycleRun(fake);
    await gateway.settled();

    expect(client.story).toEqual(["unreadable"]);
    expect(client.store.unreadable(speed)?.reason).toBe(`Subscribing to "${speed}" is not allowed.`);
    expect(client.store.sample(speed)).toBeUndefined();
  });

  it("reports nothing while ADS is down, and only the value when it returns", async () => {
    const { fake, gateway } = await startedGateway();
    fake.setPlcState(PlcState.offline);
    const client = connect(gateway);
    await vi.waitFor(() => {
      expect(client.store.plcState).toBe("offline");
    });

    await expect(client.store.read(speed)).rejects.toThrow();

    expect(client.story).toEqual([]);
    expect(client.store.unreadable(speed)).toBeUndefined();

    fake.setPlcState(PlcState.run);
    await storyIs(client, ["live"]);

    expect(client.store.sample(speed)?.value).toBe(1.5);
  });

  it("keeps a failure told before ADS dropped through the outage, and clears it on the re-open after", async () => {
    const { fake, gateway } = await startedGateway();
    const client = await failedAtOpen(gateway, fake);

    fake.setPlcState(PlcState.offline);
    await vi.waitFor(() => {
      expect(client.store.plcState).toBe("offline");
    });

    expect(client.store.unreadable(speed)).toEqual(unsetReference);

    fake.silent = true;
    fake.setPlcState(PlcState.run);
    await storyIs(client, ["unreadable", "read", "readable", "read"]);

    expect(client.store.unreadable(speed)).toBeUndefined();
  });
});
