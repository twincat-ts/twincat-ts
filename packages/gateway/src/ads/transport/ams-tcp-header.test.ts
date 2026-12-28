import { describe, expect, it } from "vitest";

import { AmsTcpDeframer, amsTcpHeaderLength, withAmsTcpHeader } from "./ams-tcp-header.ts";

/** An AMS/TCP frame with flag `flag` around `packet`. */
function frame(packet: Buffer, flag = 0): Buffer {
  const framed = withAmsTcpHeader(packet);
  framed.writeUInt16LE(flag, 0);
  return framed;
}

const first = Buffer.from([1, 2, 3, 4]);
const second = Buffer.from([5, 6, 7]);

describe("withAmsTcpHeader", () => {
  it("prepends zero flags and the little-endian packet length", () => {
    const framed = withAmsTcpHeader(first);

    expect(framed.length).toBe(amsTcpHeaderLength + first.length);
    expect(framed.readUInt16LE(0)).toBe(0);
    expect(framed.readUInt32LE(2)).toBe(first.length);
    expect(framed.subarray(amsTcpHeaderLength)).toEqual(first);
  });
});

describe("AmsTcpDeframer", () => {
  it("strips the header from a whole frame", () => {
    const deframer = new AmsTcpDeframer();

    expect(deframer.push(frame(first))).toEqual([first]);
  });

  it("splits several frames in one chunk", () => {
    const deframer = new AmsTcpDeframer();
    const chunk = Buffer.concat([frame(first), frame(second)]);

    expect(deframer.push(chunk)).toEqual([first, second]);
  });

  it("holds a partial frame until the rest arrives", () => {
    const deframer = new AmsTcpDeframer();
    const whole = frame(first);

    expect(deframer.push(whole.subarray(0, 3))).toEqual([]);
    expect(deframer.push(whole.subarray(3, 8))).toEqual([]);
    expect(deframer.push(whole.subarray(8))).toEqual([first]);
  });

  it("drops router commands", () => {
    const deframer = new AmsTcpDeframer();
    const portClose = frame(Buffer.from([0x20, 0x7d]), 0x0001);
    const chunk = Buffer.concat([portClose, frame(second)]);

    expect(deframer.push(chunk)).toEqual([second]);
  });

  it("round-trips a packet through the header", () => {
    const deframer = new AmsTcpDeframer();

    expect(deframer.push(withAmsTcpHeader(second))).toEqual([second]);
  });
});
