import { type ClientMessage, decode, encode, type GatewayMessage } from "@twincat-ts/protocol";

/** A socket a test opens, feeds and drops by hand; it records every frame sent as a decoded message. */
export class FakeWebSocket {
  binaryType: BinaryType = "blob";
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  /** Messages sent so far, oldest first. */
  readonly sent: ClientMessage[] = [];
  /** Whether the transport closed this socket. */
  closed = false;

  send(data: Uint8Array<ArrayBuffer>): void {
    this.sent.push(decode(data) as ClientMessage);
  }

  close(): void {
    this.closed = true;
  }

  open(): void {
    this.onopen?.(new Event("open"));
  }

  receive(message: GatewayMessage): void {
    const data = encode(message).slice().buffer;
    this.onmessage?.(new MessageEvent("message", { data }));
  }

  drop(): void {
    this.onclose?.(new CloseEvent("close"));
  }

  /** Answers the last read sent for `path` with `value`. */
  answerRead(path: string, value: unknown): void {
    const request = this.sent.findLast((message) => message.op === "read" && message.path === path);
    if (request?.op !== "read") {
      throw new Error(`No read of ${path} was sent.`);
    }

    this.receive({ op: "result", id: request.id, value });
  }
}

/** Fake sockets handed out one per connection attempt, for `GatewaySocketOptions.createSocket`. */
export class FakeSocketFactory {
  /** Every socket created so far, oldest first. */
  readonly sockets: FakeWebSocket[] = [];

  /** The socket of the latest connection attempt. */
  get latest(): FakeWebSocket {
    const socket = this.sockets.at(-1);
    if (socket === undefined) {
      throw new Error("No socket was created.");
    }

    return socket;
  }

  readonly create = (): FakeWebSocket => {
    const socket = new FakeWebSocket();
    this.sockets.push(socket);
    return socket;
  };
}
