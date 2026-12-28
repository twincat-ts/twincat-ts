/** Callbacks an `AdsTransport` calls while connected; mirrors ads-client's `AdsTransportHandlers`. */
export interface AdsTransportHandlers {
  /** Receives bytes from the target, as AMS/TCP frames. */
  data(data: Buffer): void;
  /** Reports that the connection closed without `close()` being called. */
  close(hadError: boolean): void;
  /** Reports that the connection failed. */
  error(err: Error): void;
}

/** A link that carries AMS/TCP frames between ads-client and the target; mirrors ads-client's `AdsTransport` setting. */
export interface AdsTransport {
  /** Opens the connection; resolves once `write` can be called. */
  connect(handlers: AdsTransportHandlers): Promise<void>;
  /** Sends AMS/TCP frames to the target. */
  write(data: Buffer): void;
  /** Closes the connection; no handler is called afterwards. */
  close(): Promise<void>;
}
