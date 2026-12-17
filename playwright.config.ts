import { defineConfig } from "@playwright/test";
process.env.HA_RUN_ID ??= "test-" + Date.now();
const baseURL = "http://127.0.0.1:32961";
export default defineConfig({
  testDir: "tests",
  testMatch: "**/browser.spec.ts",
  workers: 1,
  use: {
    baseURL,
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  webServer: {
    command: "npm start",
    url: baseURL,
    env: {
      HA_TEST: "1",
      HA_BROWSER: "1",
      PORT: "32961",
      MT5_ENABLED: "false",
      NODE_OPTIONS: "--import=./tests/offline.mjs",
      AI_ENABLED: "true",
      AI_PROVIDER: "mermaid",
      OPENAI_ENABLED: "false",
      AI_CHAT_ENABLED: "false",
      MERMAID_ENABLED: "true",
      MERMAID_HISTORY_D1: "90",
      MERMAID_HISTORY_H4: "450",
      MERMAID_HISTORY_H1: "1000",
      MERMAID_HISTORY_M30: "2000",
      MERMAID_HISTORY_M15: "4000",
      MERMAID_HISTORY_M5: "12000",
      MT5_CHARTS: "false",
      OPENAI_API_KEY: "",
      HA_RUN_ID: process.env.HA_RUN_ID ?? "",
      TRADING_MODE: "observer",
      HOST: "127.0.0.1",
    },
  },
});
