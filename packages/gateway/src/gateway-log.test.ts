import { describe, expect, it } from "vitest";

import { PlcState } from "./ads/plc-state.ts";
import { GatewayLog } from "./gateway-log.ts";

/** A log over a list of the lines it printed. */
function logged(): { log: GatewayLog; lines: string[] } {
  const lines: string[] = [];
  const log = new GatewayLog("PLC", (line) => {
    lines.push(line);
  });
  return { log, lines };
}

describe("GatewayLog", () => {
  it("prints each change of the PLC's state once", () => {
    const { log, lines } = logged();

    log.status({ op: "status", plc: PlcState.run, mismatched: [] });
    log.status({ op: "status", plc: PlcState.run, mismatched: [] });
    log.status({ op: "status", plc: PlcState.offline, mismatched: [] });

    expect(lines).toEqual(["Connected to PLC, in Run.", "Lost PLC. Reconnecting by itself."]);
  });

  it("prints a connect failure once for each reason, and again after a connection", () => {
    const { log, lines } = logged();

    log.connectFailed(new Error("No program."));
    log.connectFailed(new Error("No program."));
    log.status({ op: "status", plc: PlcState.run, mismatched: [] });
    log.connectFailed(new Error("No program."));

    expect(lines.filter((line) => line.includes("No program."))).toHaveLength(2);
  });

  it("prints a refused web page once for each origin, also while the PLC is away", () => {
    const { log, lines } = logged();

    log.pageRefused("https://evil.example");
    log.pageRefused("https://evil.example");
    log.pageRefused("http://192.168.1.50");

    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("https://evil.example");
  });

  it("gives the first failure behind a wrapped one", () => {
    const { log, lines } = logged();
    const advice = "connectToTarget(): Use setting rawClient.";

    log.connectFailed(Object.assign(new Error(advice), { trace: [advice, "readState(): Target port not found"] }));

    expect(lines[0]).toContain("Can't connect to PLC: Target port not found. Check");
  });

  it("names the paths whose types don't match", () => {
    const { log, lines } = logged();

    log.status({ op: "status", plc: PlcState.run, mismatched: ["MAIN.i"] });

    expect(lines.at(-1)).toContain("don't match the PLC for MAIN.i.");
  });

  it("says when changed types are in use, and why when they can't be", () => {
    const { log, lines } = logged();

    log.layoutChanged();
    log.layoutFailed(new Error("Unexpected end of input"));

    expect(lines).toEqual([
      "The generated types changed. The gateway uses the new ones.",
      "The generated types changed but can't be used, so the last ones stay in use. Unexpected end of input",
    ]);
  });

  it("prints an error with its cause while connected, and none while the PLC is away", () => {
    const { log, lines } = logged();
    const failure = new Error('Subscribing to "MAIN.i" failed.', { cause: new Error("ADS error 1796.") });

    log.error(failure);
    expect(lines).toEqual([]);

    log.status({ op: "status", plc: PlcState.run, mismatched: [] });
    log.error(failure);
    expect(lines.at(-1)).toBe('Subscribing to "MAIN.i" failed. ADS error 1796.');
  });
});
