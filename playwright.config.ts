import { defineConfig } from "@playwright/test";
const baseURL = "http://127.0.0.1:32961";
export default defineConfig({
  testMatch: "**/browser.spec.ts",
  workers: 1,
  use: {
    baseURL,
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  webServer: {
    command: "node dist/server.js",
    url: baseURL,
    env: {
      HA_TEST: "1",
      HA_BROWSER: "1",
      PORT: "32961",
      MT5_ENABLED: "false",
      AI_ENABLED: "false",
      TRADING_MODE: "observer",
      HOST: "127.0.0.1",
    },
  },
});
