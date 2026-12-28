import { Socket } from "node:net";

import type { AdsTransport, AdsTransportHandlers } from "./ads-transport.ts";

/** Address of the AMS router on the local machine. */
export const defaultRouterAddress = "127.0.0.1";

/** TCP port every AMS router listens on. */
export const defaultRouterTcpPort = 48898;

/** Where the AMS router listens. */
export interface TcpTransportOptions {
  /** Router host name or IP address. */
  readonly host: string;
  /** Router TCP port. */
  readonly port: number;
}

/** An `AdsTransport` over a TCP socket to an AMS router. */
export class TcpTransport implements AdsTransport {
  readonly options: TcpTransportOptions;
  #socket: Socket | undefined;

  constructor(options: TcpTransportOptions = { host: defaultRouterAddress, port: defaultRouterTcpPort }) {
    this.options = options;
  }

  /** Dials the router and routes the socket's data, close and error events to `handlers`. */
  connect(handlers: AdsTransportHandlers): Promise<void> {
    if (this.#socket !== undefined) {
      return Promise.reject(new Error("The TCP transport is already connected."));
    }

    const socket = new Socket();
    socket.setNoDelay(true);
    this.#socket = socket;
    return new Promise((resolve, reject) => {
      const failConnect = (error: Error): void => {
        this.#socket = undefined;
        socket.destroy();
        reject(error);
      };
      socket.once("error", failConnect);
      socket.connect(this.options.port, this.options.host, () => {
        socket.off("error", failConnect);
        this.#route(socket, handlers);
        resolve();
      });
    });
  }

  /** Writes `data` to the router. */
  write(data: Buffer): void {
    if (this.#socket === undefined) {
      throw new Error("The TCP transport is not connected.");
    }

    this.#socket.write(data);
  }

  /** Destroys the socket without reporting its close. */
  close(): Promise<void> {
    const socket = this.#socket;
    this.#socket = undefined;
    socket?.removeAllListeners();
    socket?.destroy();
    return Promise.resolve();
  }

  #route(socket: Socket, handlers: AdsTransportHandlers): void {
    socket.on("data", (data) => {
      handlers.data(data);
    });
    socket.on("error", (error) => {
      handlers.error(error);
    });
    socket.on("close", (hadError) => {
      this.#socket = undefined;
      handlers.close(hadError);
    });
  }
}
