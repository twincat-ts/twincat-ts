import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores(["**/dist/", "docs/", "example/plc/", "example/scripts/src/", "example/scripts/.venv/", "example/hmi/src/components/ui/"]),
  {
    files: ["*.{js,ts}", "packages/*/**/*.{js,ts,tsx}", "example/hmi/**/*.{js,ts,tsx}", "example/scripts/clients/*.ts"],
    extends: [tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      curly: ["error", "all"],
    },
  },
);
