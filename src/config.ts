import { existsSync, mkdirSync } from "node:fs";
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
      ? "data/browser"
      : "data/test"
    : "data",
);
for (const dir of ["reports", "imports", "backups", "exports"])
  mkdirSync(resolve(root, dir), { recursive: true });
export const cfg = {
  aiIssue: "",
  mt5Issue: "",
  port: num("PORT", 3000, 65535, 1024),
  mode: e.TRADING_MODE ?? "observer",
  symbol: e.DEFAULT_SYMBOL ?? "EURUSD",
  mt5: flag("MT5_ENABLED"),
  desktop: flag("COMPUTER_USE_ENABLED"),
  ai: flag("AI_ENABLED"),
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
  !["observer", "paper", "demo"].includes(cfg.mode) ||
  !/^EURUSD[\w.-]{0,12}$/.test(cfg.symbol)
)
  throw Error("Invalid local mode, symbol, risk or host");
if (
  cfg.mode === "demo" &&
  (!cfg.mt5 || e.DEMO_EXECUTION !== "true" || e.HA_TEST === "1")
)
  throw Error("Demo execution requires explicit opt-in and account pinning");
if (
  cfg.ai &&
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
if (cfg.ai && (!cfg.model?.trim() || !e.OPENAI_API_KEY?.trim())) {
  cfg.aiIssue ||=
    "Configure the reasoning model and local AI key or disable AI.";
  if (cfg.mode !== "observer") throw Error(cfg.aiIssue);
  cfg.ai = false;
}
if (
  cfg.mt5 &&
  (!/^\d+$/.test(e.MT5_ACCOUNT_LOGIN ?? "") || !e.MT5_SERVER?.trim())
) {
  cfg.mt5Issue = "Configure expected demo login and server";
  if (cfg.mode !== "observer") throw Error(cfg.mt5Issue);
  cfg.mt5 = false;
}
