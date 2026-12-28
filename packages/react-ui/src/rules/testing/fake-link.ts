import { type LinkReader, LinkState, type PlcRunState } from "../shared/link-reader.ts";

/** A test link whose connection and PLC state the test sets by hand; live and running by default. */
export class FakeLink implements LinkReader {
  state: LinkState = LinkState.live;
  plc: PlcRunState | undefined = "run";

  /** Sets the connection state and the PLC state. */
  update(state: LinkState, plc: PlcRunState | undefined): void {
    this.state = state;
    this.plc = plc;
  }
}
