import { once } from "node:events";
import type { IncomingMessage } from "node:http";

import { encode, type GatewayMessage } from "@twincat-ts/protocol";
import { WebSocket, WebSocketServer, type RawData } from "ws";

import type { ClientSession, ErrorReporter, MessageSender } from "./client-session.ts";
import { OriginRule } from "./origin-rule.ts";

/** Where the gateway accepts websocket clients. */
export interface ListenOptions {
  /** Interface the server binds to; `defaultListenHost` when omitted. */
  readonly host?: string;
  /** TCP port the server listens on, or 0 for any free port; `defaultListenPort` when omitted. */
  readonly port?: number;
  /** Pages from other computers that may connect, such as `http://192.168.1.50:8080`; pages from this one always may. */
  readonly allowedOrigins?: readonly string[];
}

/** Interface the server binds to unless configured: loopback only. */
export const defaultListenHost = "127.0.0.1";

/** TCP port the server listens on unless configured. */
export const defaultListenPort = 8851;

/** Opens the session of a client that just connected; `send` delivers to that client. */
export type SessionOpener = (send: MessageSender) => ClientSession;

/** What a `GatewayServer` listens on and serves each client with. */
export interface GatewayServerOptions {
  /** Address to listen on. */
  readonly listen: ListenOptions;
  /** Opens a session for each client that connects. */
  readonly openSession: SessionOpener;
  /** Receives socket and server errors. */
  readonly onError: ErrorReporter;
  /** Receives the origin of each page that was refused; ignored when omitted. */
  readonly onPageRefused?: (origin: string) => void;
}

/** Close code that tells a client the gateway is shutting down. */
const goingAway = 1001;

/** HTTP status that answers a web page that may not connect. */
const forbidden = 403;

/** The websocket server: one `ClientSession` per connected client, and broadcasts to all of them. */
export class GatewayServer {
  private readonly host: string;
  private readonly requestedPort: number;
  private readonly openSession: SessionOpener;
  private readonly onError: ErrorReporter;
  private readonly onPageRefused: (origin: string) => void;
  private readonly originRule: OriginRule;
  private readonly sessions = new Map<WebSocket, ClientSession>();
  private server: WebSocketServer | undefined;

  constructor(options: GatewayServerOptions) {
    this.host = options.listen.host ?? defaultListenHost;
    this.requestedPort = options.listen.port ?? defaultListenPort;
    this.openSession = options.openSession;
    this.onError = options.onError;
    this.onPageRefused = options.onPageRefused ?? (() => undefined);
    this.originRule = new OriginRule(options.listen.allowedOrigins);
  }

  /** TCP port the server listens on; throws while it is stopped. */
  get port(): number {
    const address = this.server?.address();
    if (address === undefined || address === null || typeof address === "string") {
      throw new Error("The gateway is not listening on a TCP port.");
    }

    return address.port;
  }

  /** Number of clients connected. */
  get clientCount(): number {
    return this.sessions.size;
  }

  /** Starts listening; rejects when the address cannot be bound. */
  async start(): Promise<void> {
    if (this.server !== undefined) {
      return;
    }

    const server = new WebSocketServer({
      host: this.host,
      port: this.requestedPort,
      verifyClient: ({ req }: { req: IncomingMessage }, answer: (admit: boolean, status: number) => void) => {
        answer(this.admits(req.headers.origin), forbidden);
      },
    });
    await once(server, "listening");
    server.on("error", (error) => {
      this.onError(error);
    });
    server.on("connection", (socket) => {
      this.accept(socket);
    });
    this.server = server;
  }

  /** Closes every client with a going-away code, releases their sessions and stops listening. */
  async stop(): Promise<void> {
    const server = this.server;
    if (server === undefined) {
      return;
    }

    this.server = undefined;
    const closing = [...this.sessions].map(([socket, session]) => {
      socket.close(goingAway, "The gateway is stopping.");
      return session.close();
    });
    this.sessions.clear();
    await Promise.all(closing);
    await closeServer(server);
  }

  /** Sends `message` to every connected client, encoding it once. */
  broadcast(message: GatewayMessage): void {
    const frame = encode(message);
    for (const socket of this.sessions.keys()) {
      sendFrame(socket, frame);
    }
  }

  /** Whether a page from `origin` may connect; a refused one gets HTTP status `forbidden`. */
  private admits(origin: string | undefined): boolean {
    if (origin === undefined || this.originRule.allows(origin)) {
      return true;
    }

    this.onPageRefused(origin);
    return false;
  }

  private accept(socket: WebSocket): void {
    socket.on("error", (error) => {
      this.onError(error);
    });
    const session = this.openSession((message) => {
      sendFrame(socket, encode(message));
    });
    this.sessions.set(socket, session);
    socket.on("message", (data) => {
      session.receive(frameBytes(data));
    });
    socket.on("close", () => {
      this.sessions.delete(socket);
      session.close().catch(this.onError);
    });
  }
}

function sendFrame(socket: WebSocket, frame: Uint8Array): void {
  if (socket.readyState !== WebSocket.OPEN) {
    return;
  }

  socket.send(frame);
}

/** The bytes of one received message, whatever form `ws` delivered it in. */
function frameBytes(data: RawData): Uint8Array {
  if (Array.isArray(data)) {
    return Buffer.concat(data);
  }

  return data instanceof ArrayBuffer ? new Uint8Array(data) : data;
}

/** Resolves once `server` has stopped listening and every connection has ended. */
function closeServer(server: WebSocketServer): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error !== undefined) {
        reject(error);
        return;
      }

      resolve();
    });
  });
}
