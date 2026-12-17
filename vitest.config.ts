import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    include: ["tests/*.test.ts"],
    env: {
      HA_TEST: "1",
      MT5_ENABLED: "false",
      AI_ENABLED: "false",
      TRADING_MODE: "observer",
      HOST: "127.0.0.1",
    },
  },
});
