import { connect } from "@twincat-ts/react";
import { FieldComponentsProvider } from "@twincat-ts/react-ui";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { FieldButton, FieldInput, FieldSelect } from "@/components/field-components";
import { ThemeProvider } from "@/components/theme";
import { TooltipProvider } from "@/components/ui/tooltip";

import { App } from "./App.tsx";
import { BannerState } from "./banner-state.ts";
import "./index.css";
import { PLC } from "./generated/plc/index.ts";
import { RoundTripMeter } from "./round-trip-meter.ts";

/** The websocket URL the gateway listens on with its default listen options. */
const gatewayUrl = "ws://127.0.0.1:8851";

/** Root name of the generated tree, as `twincat-ts gen` names it by default. */
const target = "PLC";

const container = document.getElementById("root");
if (!container) {
  throw new Error("The page has no #root element.");
}

connect(PLC, { url: gatewayUrl });
const banner = new BannerState(gatewayUrl);
const meter = new RoundTripMeter();

createRoot(container).render(
  <StrictMode>
    <ThemeProvider>
      <TooltipProvider>
        <FieldComponentsProvider Input={FieldInput} Button={FieldButton} Select={FieldSelect}>
          <App target={target} banner={banner} meter={meter} />
        </FieldComponentsProvider>
      </TooltipProvider>
    </ThemeProvider>
  </StrictMode>,
);
