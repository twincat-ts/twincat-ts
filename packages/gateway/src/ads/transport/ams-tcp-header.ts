/** Bytes in the AMS/TCP header: two flag bytes, then the little-endian length of the AMS packet that follows. */
export const amsTcpHeaderLength = 6;

/** AMS/TCP flag value that marks an AMS packet; other values are commands to the router itself. */
const amsCommandFlag = 0;

/** `packet`, an AMS header plus ADS data, behind an AMS/TCP header. */
export function withAmsTcpHeader(packet: Buffer): Buffer {
  const header = Buffer.alloc(amsTcpHeaderLength);
  header.writeUInt16LE(amsCommandFlag, 0);
  header.writeUInt32LE(packet.length, 2);
  return Buffer.concat([header, packet]);
}

/** Splits an AMS/TCP byte stream into AMS packets without their AMS/TCP headers, dropping router commands. */
export class AmsTcpDeframer {
  #pending = Buffer.alloc(0);

  /** The AMS packets that `chunk` completes, in order; a partial frame waits for the next chunk. */
  push(chunk: Buffer): Buffer[] {
    this.#pending = Buffer.concat([this.#pending, chunk]);
    const packets: Buffer[] = [];
    while (this.#pending.length >= amsTcpHeaderLength) {
      const end = amsTcpHeaderLength + this.#pending.readUInt32LE(2);
      if (this.#pending.length < end) {
        break;
      }

      const isAmsPacket = this.#pending.readUInt16LE(0) === amsCommandFlag;
      const packet = this.#pending.subarray(amsTcpHeaderLength, end);
      this.#pending = this.#pending.subarray(end);
      if (isAmsPacket) {
        packets.push(packet);
      }
    }

    return packets;
  }
}
