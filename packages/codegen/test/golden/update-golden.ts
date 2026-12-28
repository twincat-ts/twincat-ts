import { mkdir, rm, writeFile } from "node:fs/promises";

import { goldenCases } from "./golden-files.ts";

for (const goldenCase of goldenCases) {
  const output = await goldenCase.output();
  await rm(goldenCase.dir, { recursive: true, force: true });
  await mkdir(goldenCase.dir, { recursive: true });
  for (const file of output.files) {
    await writeFile(goldenCase.goldenPath(file.path), file.contents);
  }

  console.log(`Wrote ${String(output.files.length)} goldens to ${goldenCase.dir}.`);
}
