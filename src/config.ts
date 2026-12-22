import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { baseSymbol, instrumentOf } from "./instrument.js";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
if (existsSync(".env") && process.env.HA_TEST !== "1") process.loadEnvFile();
const e = process.env;
function num(key: string, d: number, max = d, min = 0.000001) {
  const n = Number(e[key] ?? d);
  if (!Number.isFinite(n) || n < min || n > max) throw Error("Invalid " + key);
  return n;
}
function flag(key: string, d = false) {
  if (!["true", "false", undefined].includes(e[key]))
    throw Error("Invalid " + key);
  return e[key] === undefined ? d : e[key] === "true";
}
export const root = resolve(
  e.HA_TEST === "1"
    ? e.HA_BROWSER === "1"
      ? "data/browser" +
        (/^[a-z0-9-]+$/.test(e.HA_RUN_ID ?? "") ? "-" + e.HA_RUN_ID : "")
      : "data/test"
    : "data",
);
for (const dir of ["reports", "imports", "backups", "exports"])
  mkdirSync(resolve(root, dir), { recursive: true });
const provider = e.AI_PROVIDER ?? "mermaid";
if (
  provider !== "mermaid" &&
  provider !== "deterministic" &&
  provider !== "openai"
)
  throw Error("Invalid AI_PROVIDER");
const globalAI = flag("AI_ENABLED", true);
const allowOpenAI = flag("OPENAI_ENABLED");
const allowChat = flag("AI_CHAT_ENABLED");
const localML = flag("MERMAID_ENABLED", true);
if (
  flag("MERMAID_AUTO_PROMOTION") ||
  !flag("MERMAID_SHADOW_MODE", true) ||
  num("MERMAID_MAX_WORKERS", 1, 1, 1) !== 1
)
  throw Error("Mermaid requires one shadow worker and manual approval");
// The owner picks the demo instrument in the dashboard; it applies at the next
// start. Without a choice the configured DEFAULT_SYMBOL is used.
export const symbolFile = resolve(root, "symbol.json");
function chosenSymbol() {
  try {
    const v = (
      JSON.parse(readFileSync(symbolFile, "utf8")) as { symbol?: unknown }
    ).symbol;
    if (typeof v === "string" && baseSymbol(v)) return v;
  } catch {
    // no choice saved
  }
  return e.DEFAULT_SYMBOL ?? "EURUSD";
}
const symbol = chosenSymbol();
const base = baseSymbol(symbol);
function privateDir(key: string, fallback: string) {
  const name = e[key] ?? fallback;
  if (!/^\.\/data\/mermaid(?:\/[a-zA-Z0-9_-]+)*$/.test(name))
    throw Error("Invalid " + key);
  // Research data of another instrument never mixes with EURUSD history.
  return resolve(
    root,
    name.slice(7),
    ...(base && base !== "EURUSD" ? ["instrument-" + base] : []),
  );
}
export const ml = {
  enabled: globalAI && localML && provider === "mermaid",
  auto: flag("MERMAID_AUTO_LEARNING", true),
  retrain: flag("MERMAID_AUTO_RETRAIN", true),
  low: flag("MERMAID_LOW_RESOURCE_MODE", true),
  data: privateDir("MERMAID_DATA_PATH", "./data/mermaid"),
  models: privateDir("MERMAID_MODEL_PATH", "./data/mermaid/models"),
};
export const cfg = {
  aiIssue: "",
  mt5Issue: "",
  port: num("PORT", 3000, 65535, 1024),
  mode: e.TRADING_MODE ?? "observer",
  symbol,
  mt5: flag("MT5_ENABLED"),
  desktop: flag("COMPUTER_USE_ENABLED"),
  provider,
  ai: globalAI,
  openai: globalAI && provider === "openai" && allowOpenAI,
  chat: false,
  model: e.OPENAI_REASONING_MODEL,
  day: num("AI_DAILY_BUDGET_USD", 1, 100),
  month: num("AI_MONTHLY_BUDGET_USD", 20, 1000),
  cost: num("AI_MAX_USD_PER_CALL", 0.1, 100),
  low: flag("LOW_RESOURCE_MODE", true),
};
export const risk = {
  trade: num("RISK_PER_TRADE_PERCENT", 0.5),
  day: num("MAX_DAILY_LOSS_PERCENT", 1),
  week: num("MAX_WEEKLY_LOSS_PERCENT", 3),
  draw: num("MAX_DRAWDOWN_PERCENT", 5),
  max: num("MAX_OPEN_POSITIONS", 1, 1, 1),
  streak: num("MAX_CONSECUTIVE_LOSSES", 3, 3, 1),
  rr: num("MIN_REWARD_RISK_RATIO", 2, 100, 2),
};
if (
  !Number.isInteger(cfg.port) ||
  !Number.isInteger(risk.streak) ||
  flag("LIVE_TRADING_ENABLED") ||
  flag("GUI_TRADING_ENABLED") ||
  (e.HOST && e.HOST !== "127.0.0.1") ||
  ![undefined, "", "off", "tailscale"].includes(e.REMOTE_ACCESS) ||
  !["observer", "paper", "demo"].includes(cfg.mode) ||
  !base
)
  throw Error("Invalid local mode, symbol, risk or host");
export const instrument = instrumentOf(cfg.symbol);
if (
  cfg.mode === "demo" &&
  (!cfg.mt5 || e.DEMO_EXECUTION !== "true" || e.HA_TEST === "1")
)
  throw Error("Demo execution requires explicit opt-in and account pinning");
if (
  cfg.openai &&
  !e.OPENAI_API_KEY &&
  process.platform === "win32" &&
  existsSync(root + "/openai.enc")
) {
  try {
    e.OPENAI_API_KEY = execFileSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-File", "scripts/read-key.ps1"],
      {
        encoding: "utf8",
        windowsHide: true,
        timeout: 10000,
        stdio: ["ignore", "pipe", "ignore"],
      },
    ).trim();
  } catch {
    cfg.aiIssue = "Unable to unlock the local AI key. Check the Windows user.";
  }
}
if (cfg.openai && (!cfg.model?.trim() || !e.OPENAI_API_KEY?.trim())) {
  cfg.aiIssue ||=
    "Configure the reasoning model and local AI key or disable AI.";

  cfg.openai = false;
}
cfg.chat = cfg.openai && allowChat;
if (provider === "openai" && !allowOpenAI)
  cfg.aiIssue = "OpenAI disabled by OPENAI_ENABLED";
if (
  cfg.mt5 &&
  (!/^\d+$/.test(e.MT5_ACCOUNT_LOGIN ?? "") || !e.MT5_SERVER?.trim())
) {
  cfg.mt5Issue = "Configure expected demo login and server";
  if (cfg.mode !== "observer") throw Error(cfg.mt5Issue);
  cfg.mt5 = false;
}
