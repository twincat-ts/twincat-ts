import { PlcState } from "./ads/plc-state.ts";
import type { StatusMessage } from "./connection/connection-monitor.ts";

/** Takes one line of the log. */
export type PrintLine = (line: string) => void;

/** What the gateway's console says, one line each time the PLC connection changes, however many paths or attempts that takes. */
export class GatewayLog {
  readonly #target: string;
  readonly #print: PrintLine;
  #plc: PlcState | undefined;
  #mismatched = "";
  #reason: string | undefined;
  readonly #refused = new Set<string>();

  /** `target` names the PLC in each line, such as `PLC at 15.15.15.15.1.1:851`. */
  constructor(target: string, print: PrintLine) {
    this.#target = target;
    this.#print = print;
  }

  /** Reports a change of the PLC's state, and the paths whose types stop matching. */
  status({ plc, mismatched }: StatusMessage): void {
    if (plc !== this.#plc) {
      this.#plc = plc;
      this.#reason = undefined;
      this.#print(this.#stateLine(plc));
    }

    const paths = mismatched.join(", ");
    if (paths !== this.#mismatched && paths !== "") {
      this.#print(`The generated types don't match the PLC for ${paths}. Download the latest PLC build, or run twincat-ts gen on its .tmc.`);
    }

    this.#mismatched = paths;
  }

  /** Reports why the PLC can't be reached, once for each reason. */
  connectFailed(error: unknown): void {
    const reason = rootMessageOf(error);
    if (reason === this.#reason) {
      return;
    }

    this.#reason = reason;
    this.#print(`Can't connect to ${this.#target}: ${reason} Check that TwinCAT is in Run and the PLC program is loaded. The gateway keeps trying.`);
  }

  /** Reports a web page that may not connect, once for each origin. */
  pageRefused(origin: string): void {
    if (this.#refused.has(origin)) {
      return;
    }

    this.#refused.add(origin);
    this.#print(`Refused a web page from ${origin}. If it is yours, add that address to listen.allowedOrigins in the gateway config.`);
  }

  /** Reports that changed generated types are in use. */
  layoutChanged(): void {
    this.#print("The generated types changed. The gateway uses the new ones.");
  }

  /** Reports why changed generated types can't be used. */
  layoutFailed(error: unknown): void {
    this.#print(`The generated types changed but can't be used, so the last ones stay in use. ${messageOf(error)}`);
  }

  /** Reports a failure while the PLC is connected; without a connection every path fails, and the state line has said so. */
  error(error: unknown): void {
    if (this.#plc === undefined || this.#plc === PlcState.offline) {
      return;
    }

    const cause = error instanceof Error && error.cause !== undefined ? ` ${messageOf(error.cause)}` : "";
    this.#print(`${messageOf(error)}${cause}`);
  }

  #stateLine(plc: PlcState): string {
    switch (plc) {
      case PlcState.run:
        return `Connected to ${this.#target}, in Run.`;
      case PlcState.stop:
        return `Connected to ${this.#target}, which is stopped.`;
      case PlcState.offline:
        return `Lost ${this.#target}. Reconnecting by itself.`;
    }
  }
}

/** The first failure behind `error`, because ads-client wraps it in advice about its own settings and keeps the chain in `trace`. */
function rootMessageOf(error: unknown): string {
  const trace: unknown = error instanceof Error ? Reflect.get(error, "trace") : undefined;
  const root: unknown = Array.isArray(trace) ? trace.at(-1) : undefined;
  const message = typeof root === "string" ? root : messageOf(error);
  const text = message.replace(/^\w+\(\): /, "");
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
