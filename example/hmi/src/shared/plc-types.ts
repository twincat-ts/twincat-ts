import { TypeTable } from "@twincat-ts/react-ui";

import * as generatedTypes from "../generated/plc/types.ts";

/** The example PLC's declared types, which resolve its aliases, subranges and enums. */
export const plcTypes = new TypeTable(generatedTypes);
