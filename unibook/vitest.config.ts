import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // Il modulo node:sqlite è ancora "sperimentale" in Node 22: nascondiamo l'avviso.
    execArgv: ["--disable-warning=ExperimentalWarning"],
  },
});
