import { encode, type GatewayMessage } from "@twincat-ts/protocol";
import { describe, expect, it, vi } from "vitest";

import { FakeAds } from "../ads/fake-ads.ts";
import { AllowAllPolicy, type AccessPolicy } from "../policy/access-policy.ts";
import { subscribeFailedReason } from "../subscriptions/path-subscription.ts";
import { SubscriptionRegistry } from "../subscriptions/subscription-registry.ts";
import { MalformedMessageError } from "./client-message.ts";
import { AccessDeniedError, ClientSession } from "./client-session.ts";

const speed = "MAIN.fSpeed";
const ready = "GVL.bReady";
const locked = "GVL.nLocked";
const cycleTimeMs = 10;

/** Denies every read and write of the listed paths. */
class DenyingPolicy implements AccessPolicy {
  private readonly denied: readonly string[];

  constructor(denied: readonly string[]) {
    this.denied = denied;
  }

  allowRead(path: string): boolean {
    return !this.denied.includes(path);
  }

  allowWrite(path: string): boolean {
    return !this.denied.includes(path);
  }
}

/** Holds every write's verdict until the test releases it. */
class GatedPolicy implements AccessPolicy {
  private readonly verdict = Promise.withResolvers<boolean>();

  allowRead(): boolean {
    return true;
  }

  allowWrite(): Promise<boolean> {
    return this.verdict.promise;
  }

  /** Allows every write held so far and every later one. */
  release(): void {
    this.verdict.resolve(true);
  }
}

/** Takes longer to allow a write of 1 than of any other value. */
class SlowFirstWritePolicy implements AccessPolicy {
  allowRead(): boolean {
    return true;
  }

  async allowWrite(_path: string, value: unknown): Promise<boolean> {
    if (value === 1) {
      await new Promise((resolve) => setTimeout(resolve, 30));
    }

    return true;
  }
}

/** A session over a connected fake holding `speed` at 0 and `ready` at false, recording what it sends and reports. */
async function sessionOver(policy: AccessPolicy = new AllowAllPolicy()) {
  const fake = new FakeAds();
  fake.define(speed, { typeName: "LREAL", byteSize: 8, value: 0 });
  fake.define(ready, { typeName: "BOOL", byteSize: 1, value: false });
  await fake.connect();
  const registry = new SubscriptionRegistry(fake, cycleTimeMs);
  const sent: GatewayMessage[] = [];
  const errors: unknown[] = [];
  const session = new ClientSession({
    send: (message) => sent.push(message),
    ads: fake,
    subscriptions: registry,
    policy,
    cycleTimeMs,
    onError: (error) => errors.push(error),
  });
  return { fake, registry, session, sent, errors };
}

describe("ClientSession reads and writes", () => {
  it("answers a read with the value under its id", async () => {
    const { session, sent } = await sessionOver();

    session.handle({ op: "read", id: 4, path: speed });
    await session.settled();

    expect(sent).toEqual([{ op: "result", id: 4, value: 0 }]);
  });

  it("answers a failed read with the error message", async () => {
    const { fake, session, sent } = await sessionOver();
    fake.rejectNext("read", new Error("ADS error 1808."));

    session.handle({ op: "read", id: 5, path: speed });
    await session.settled();

    expect(sent).toEqual([{ op: "result", id: 5, error: "ADS error 1808." }]);
  });

  it("writes the value and answers without one", async () => {
    const { fake, session, sent } = await sessionOver();

    session.handle({ op: "write", id: 6, path: speed, value: 7.5 });
    await session.settled();

    expect(fake.writes).toEqual([{ path: speed, value: 7.5 }]);
    expect(sent).toEqual([{ op: "result", id: 6 }]);
  });

  it("applies one client's writes in the order it sent them", async () => {
    const { fake, session, sent } = await sessionOver(new SlowFirstWritePolicy());

    session.handle({ op: "write", id: 1, path: speed, value: 1 });
    session.handle({ op: "write", id: 2, path: speed, value: 2 });
    session.handle({ op: "write", id: 3, path: speed, value: 3 });
    await session.settled();

    expect(fake.writes.map((write) => write.value)).toEqual([1, 2, 3]);
    expect(sent).toEqual([1, 2, 3].map((id) => ({ op: "result", id })));
  });

  it("answers a ping at once, ahead of queued operations", async () => {
    const policy = new GatedPolicy();
    const { session, sent } = await sessionOver(policy);

    session.handle({ op: "write", id: 1, path: speed, value: 1 });
    session.handle({ op: "ping", t: 9 });

    expect(sent).toEqual([{ op: "pong", t: 9 }]);

    policy.release();
    await session.settled();

    expect(sent).toEqual([
      { op: "pong", t: 9 },
      { op: "result", id: 1 },
    ]);
  });
});

describe("ClientSession access policy", () => {
  it("refuses a denied read", async () => {
    const { session, sent } = await sessionOver(new DenyingPolicy([speed]));

    session.handle({ op: "read", id: 1, path: speed });
    await session.settled();

    expect(sent).toEqual([{ op: "result", id: 1, error: `Reading "${speed}" is not allowed.` }]);
  });

  it("refuses a denied write without writing", async () => {
    const { fake, session, sent } = await sessionOver(new DenyingPolicy([speed]));

    session.handle({ op: "write", id: 2, path: speed, value: 1 });
    await session.settled();

    expect(fake.writes).toEqual([]);
    expect(sent).toEqual([{ op: "result", id: 2, error: `Writing "${speed}" is not allowed.` }]);
  });

  it("subscribes only to the paths it may read", async () => {
    const { fake, registry, session } = await sessionOver(new DenyingPolicy([ready]));

    session.handle({ op: "subscribe", paths: [speed, ready] });
    await session.settled();

    expect(registry.subscribedPaths()).toEqual([speed]);
    expect(fake.activeSubscriptions(ready)).toEqual([]);
  });

  it("reports each denied path of a subscribe and tells the client it is unreadable, with no ADS code", async () => {
    const { registry, session, sent, errors } = await sessionOver(new DenyingPolicy([ready, locked]));

    session.handle({ op: "subscribe", paths: [ready, speed, locked] });
    await session.settled();
    await vi.waitFor(() => {
      expect(sent).toHaveLength(3);
    });

    expect(errors).toEqual([
      new AccessDeniedError(`Subscribing to "${ready}" is not allowed.`),
      new AccessDeniedError(`Subscribing to "${locked}" is not allowed.`),
    ]);
    expect(errors.every((error) => error instanceof AccessDeniedError)).toBe(true);
    expect(registry.subscribedPaths()).toEqual([speed]);
    expect(sent).toStrictEqual([
      { op: "unreadable", path: ready, reason: `Subscribing to "${ready}" is not allowed.` },
      { op: "unreadable", path: locked, reason: `Subscribing to "${locked}" is not allowed.` },
      { op: "values", updates: [{ path: speed, seq: 1, value: 0 }] },
    ]);
  });
});

describe("ClientSession subscriptions", () => {
  it("sends the values of one cycle as one frame", async () => {
    const { session, sent } = await sessionOver();

    session.handle({ op: "subscribe", paths: [speed, ready] });
    await session.settled();
    await vi.waitFor(() => {
      expect(sent).toHaveLength(1);
    });

    expect(sent).toEqual([
      {
        op: "values",
        updates: [
          { path: speed, seq: 1, value: 0 },
          { path: ready, seq: 1, value: false },
        ],
      },
    ]);
  });

  it("closes the notification when its only client unsubscribes", async () => {
    const { fake, session } = await sessionOver();
    session.handle({ op: "subscribe", paths: [speed] });

    session.handle({ op: "unsubscribe", paths: [speed] });
    await session.settled();

    expect(fake.activeSubscriptions(speed)).toEqual([]);
  });

  it("reports a notification that fails to open", async () => {
    const { fake, session, errors } = await sessionOver();
    const cause = new Error("No symbol.");
    fake.rejectNext("subscribe", cause);

    session.handle({ op: "subscribe", paths: [speed] });
    await session.settled();

    expect(errors).toEqual([new Error(`Subscribing to "${speed}" failed.`, { cause })]);
  });

  it("tells the client a notification failed to open, once, with its ADS code", async () => {
    const { fake, session, sent, errors } = await sessionOver();
    const cause = Object.assign(new Error("No target."), { adsError: { errorCode: 1796 } });
    fake.rejectNext("subscribe", cause);

    session.handle({ op: "subscribe", paths: [speed] });
    await session.settled();

    expect(sent).toEqual([{ op: "unreadable", path: speed, reason: subscribeFailedReason, adsError: 1796 }]);
    expect(errors).toHaveLength(1);
  });
});

describe("ClientSession closing", () => {
  it("releases every subscription and sends nothing more", async () => {
    const { fake, registry, session, sent } = await sessionOver();
    session.handle({ op: "subscribe", paths: [speed] });
    await session.settled();

    await session.close();
    session.handle({ op: "read", id: 1, path: speed });
    await session.settled();

    expect(session.isClosed).toBe(true);
    expect(registry.subscribedPaths()).toEqual([]);
    expect(fake.activeSubscriptions()).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("still applies a write queued before it closed", async () => {
    const policy = new GatedPolicy();
    const { fake, session, sent } = await sessionOver(policy);
    session.handle({ op: "write", id: 1, path: speed, value: 4 });

    const closing = session.close();
    policy.release();
    await closing;

    expect(fake.writes).toEqual([{ path: speed, value: 4 }]);
    expect(sent).toEqual([]);
  });
});

describe("ClientSession frames", () => {
  it("decodes a frame and handles its message", async () => {
    const { session, sent } = await sessionOver();

    session.receive(encode({ op: "read", id: 8, path: speed }));
    await session.settled();

    expect(sent).toEqual([{ op: "result", id: 8, value: 0 }]);
  });

  it("reports a frame that is not MessagePack", async () => {
    const { session, sent, errors } = await sessionOver();

    session.receive(new Uint8Array([0xc1]));
    await session.settled();

    expect(errors).toHaveLength(1);
    expect(sent).toEqual([]);
  });

  it("reports a frame that holds no client message", async () => {
    const { session, errors } = await sessionOver();

    session.receive(new Uint8Array([0x93, 1, 2, 3]));

    expect(errors).toEqual([expect.any(MalformedMessageError)]);
  });
});
