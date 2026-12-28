import { observable, runInAction } from "mobx";

import { bindStore, type PlcRoot } from "../nodes/create-root.ts";
import { PlcStore } from "../store/plc-store.ts";
import { ConnectionState } from "../transport/connection-state.ts";
import { GatewaySocket, type GatewaySocketOptions } from "../transport/gateway-socket.ts";
import type { Transport } from "../transport/transport.ts";

/** Connects through a transport the caller built and closes. */
export interface TransportOptions {
  readonly transport: Transport;
}

/** Either where to open the gateway socket, or a ready transport to use instead. */
export type ConnectOptions = GatewaySocketOptions | TransportOptions;

/** The app's link to the gateway: one store over one transport, bound to a node tree. */
export class PlcConnection {
  static readonly #current = observable.box<PlcConnection | undefined>(undefined, { deep: false });
  /** The store the tree reads from. */
  readonly store: PlcStore;
  readonly #socket: GatewaySocket | undefined;

  /** Binds a new store over `transport` to `root`; `socket` is closed with the connection when given. */
  constructor(root: PlcRoot, transport: Transport, socket: GatewaySocket | undefined) {
    this.store = new PlcStore(transport);
    this.#socket = socket;
    bindStore(root, this.store);
  }

  /** The open connection, or `undefined` before `connect` or after `close`; observable. */
  static get current(): PlcConnection | undefined {
    return PlcConnection.#current.get();
  }

  /** The open connection's state, or `disconnected` when none is open; observable. */
  static get currentState(): ConnectionState {
    return PlcConnection.current?.store.connectionState ?? ConnectionState.disconnected;
  }

  /** Makes `connection` the open one. */
  static open(connection: PlcConnection): void {
    runInAction(() => {
      PlcConnection.#current.set(connection);
    });
  }

  /** Closes the socket `connect` opened and stops the store; a transport the caller passed stays open. */
  close(): void {
    this.#socket?.close();
    this.store.dispose();
    if (PlcConnection.#current.get() !== this) {
      return;
    }

    runInAction(() => {
      PlcConnection.#current.set(undefined);
    });
  }
}

/** Connects the tree under `root` to the gateway, once per app; a later call closes the earlier connection. */
export function connect(root: PlcRoot, options: ConnectOptions): PlcConnection {
  PlcConnection.current?.close();

  const connection =
    "transport" in options ? new PlcConnection(root, options.transport, undefined) : socketConnection(root, options);
  PlcConnection.open(connection);
  return connection;
}

function socketConnection(root: PlcRoot, options: GatewaySocketOptions): PlcConnection {
  const socket = new GatewaySocket(options);
  return new PlcConnection(root, socket, socket);
}
