import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import { twincat } from "@twincat-ts/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    twincat({ tmc: "../plc/ExamplePlc/ExamplePlc.tmc", out: "src/generated/plc" }),
  ],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@plc": fileURLToPath(new URL("./src/generated/plc/index.ts", import.meta.url)),
    },
  },
});
