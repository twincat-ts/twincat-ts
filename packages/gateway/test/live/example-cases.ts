import { layout } from "./example-plc/layout.ts";

/** Root symbols the example PLC's own sources declare, as opposed to its libraries and TwinCAT's system lists. */
export const exampleRootPaths: readonly string[] = Object.keys(layout.symbols).filter(
  (path) => path.startsWith("MAIN.") || path.startsWith("TestGlobals."),
);

/** Root symbols the PLC program changes every cycle, so a read and a notification never agree. */
export const changingPaths: ReadonlySet<string> = new Set(["MAIN.i", "MAIN.CycleReference"]);

// Function blocks are written member by member, because a whole-instance write zeroes their hidden header.
// TestComponentF holds an unset REFERENCE TO, and MAIN reassigns its pointers and CycleReference every cycle.
/** Paths the live test writes, covering every case in `example/plc/README.md` that a write can reach, each UTF-8 case on its own path. */
export const writePaths: readonly string[] = [
  "TestGlobals.TestComponentA",
  "TestGlobals.TestComponentB",
  "TestGlobals.TestComponentC",
  "TestGlobals.TestComponentD",
  "TestGlobals.TestComponentE",
  "TestGlobals.TestStandardDatatypes",
  "TestGlobals.TestStandardDatatypes.TestBIT",
  "TestGlobals.TestUnion",
  "TestGlobals.TestUnion.Raw",
  "TestGlobals.TestBits",
  "TestGlobals.TestBits.Bit8",
  "TestGlobals.TestLongDatatypes",
  "TestGlobals.TestStrings",
  "TestGlobals.TestStrings.Utf8Alias",
  "TestGlobals.TestStrings.Utf8Member",
  "TestGlobals.TestPacked",
  "TestGlobals.TestAliases",
  "TestGlobals.TestSubranges",
  "TestGlobals.TestArrays",
  "TestGlobals.TestArrays.Negative[-5]",
  "TestGlobals.TestComponentE.StructArray1D_StartNDX3[4]",
  "TestGlobals.TestShadowedNames",
  "TestGlobals.lastUpdate",
  "TestGlobals.TestColor",
  "TestGlobals.TestDirection",
  "TestGlobals.TestMode",
  "TestGlobals.TestSampleInstance",
  "TestGlobals.TestLargeCode",
  "MAIN.MyNewTest17",
  "MAIN.LinearAxis.Velocity",
  "MAIN.LinearAxis.Position",
  "MAIN.LinearAxis.Mode",
  "MAIN.Enabled",
  "MAIN.Speed",
  "MAIN.Label",
  "MAIN.Counter",
  "MAIN.Uptime",
  "MAIN.Mode",
  "MAIN.Direction",
  "MAIN.Registers",
  "MAIN.Matrix",
  "MAIN.Recipe",
  "MAIN.Bits",
  "MAIN.ComponentReference",
];

/** Function blocks a whole write would reach, which the codec rejects before any bytes go to the PLC. */
export const functionBlockPaths: readonly string[] = ["MAIN.X", "MAIN.LinearAxis", "MAIN.X.Axis"];
