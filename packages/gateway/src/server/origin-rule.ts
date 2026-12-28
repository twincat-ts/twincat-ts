/** Names a browser uses for the computer it runs on. */
const loopbackHosts: readonly string[] = ["localhost", "127.0.0.1", "[::1]"];

/**
 * Decides which web pages may connect, by the `Origin` header a browser sends with every websocket request.
 * Pages served from the gateway's own computer may, and so may each listed origin.
 */
export class OriginRule {
  readonly #allowed: ReadonlySet<string>;

  /** Throws when an entry of `allowed` is not an origin such as `http://192.168.1.50:8080`. */
  constructor(allowed: readonly string[] = []) {
    this.#allowed = new Set(allowed.map(parseOrigin));
  }

  /** True for an allowed page, and for a client that sends no origin, which no browser does. */
  allows(origin: string | undefined): boolean {
    if (origin === undefined || this.#allowed.has(origin)) {
      return true;
    }

    const url = URL.parse(origin);
    return url !== null && isWeb(url) && loopbackHosts.includes(url.hostname);
  }
}

/** `text` as a browser writes it, without a default port or trailing slash. */
function parseOrigin(text: string): string {
  const url = URL.parse(text);
  if (url === null || !isWeb(url) || url.href !== `${url.origin}/`) {
    throw new Error(`Allowed origin "${text}" is not a page's address without its path, such as http://192.168.1.50:8080.`);
  }

  return url.origin;
}

function isWeb(url: URL): boolean {
  return url.protocol === "http:" || url.protocol === "https:";
}
