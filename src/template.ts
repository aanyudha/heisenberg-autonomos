import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { cfg } from "./config.js";
import type { Store } from "./store.js";
export const minutes: Record<string, number> = {
  M1: 1,
  M5: 5,
  M15: 15,
  M30: 30,
  H1: 60,
  H4: 240,
  D1: 1440,
  W1: 10080,
};
export type Template = {
  version: number;
  fast: number;
  slow: number;
  fastColor: string;
  slowColor: string;
  rsi: number;
  low: number;
  high: number;
  atr: number;
  roles: Record<string, string>;
  setup: string;
  timing: string;
};
export function approved(t: Template) {
  const periods = [t.fast, t.slow, t.rsi, t.atr];
  if (
    !Number.isSafeInteger(t.version) ||
    t.version < 1 ||
    !periods.every((x) => Number.isInteger(x) && x >= 2 && x <= 200) ||
    t.fast >= t.slow ||
    ![t.low, t.high].every(Number.isInteger) ||
    !(0 < t.low && t.low < 50 && 50 < t.high && t.high < 100) ||
    ![t.fastColor, t.slowColor].every((c) => /^#[0-9a-f]{6}$/i.test(c)) ||
    !t.roles.M5 ||
    !Object.hasOwn(t.roles, t.setup) ||
    !Object.hasOwn(t.roles, t.timing) ||
    !Object.entries(t.roles).every(
      ([k, v]) =>
        Object.hasOwn(minutes, k) &&
        typeof v === "string" &&
        v.length > 0 &&
        v.length < 80,
    )
  )
    throw Error("Invalid workspace.json");
  const id = createHash("sha256")
    .update(JSON.stringify({ t, symbol: cfg.symbol }))
    .digest("hex")
    .slice(0, 16);
  return {
    ...t,
    id,
    symbol: cfg.symbol,
    mode: "candles",
    price: "close",
    method: "EMA",
    shift: 0,
  };
}
export const template = approved(
  JSON.parse(readFileSync("workspace.json", "utf8")),
);
export const frames = Object.keys(template.roles);
export const native = process.env.MT5_CHARTS === "true";
if (cfg.mode === "demo" && !native)
  throw Error("Verified MT5_CHARTS required for demo");
if (![undefined, "true", "false"].includes(process.env.MT5_CHARTS))
  throw Error("Invalid MT5_CHARTS");
export function prepare(s: Store) {
  const key = "template:" + template.symbol + ":" + template.version;
  const saved = s.get<typeof template | null>(key, null);
  if (saved && saved.id !== template.id)
    throw Error("Increase workspace version");
  const active = s.get<typeof template | null>("workspace", null);
  if (!saved) s.set(key, template);
  if (!active || JSON.stringify(active) !== JSON.stringify(template)) {
    s.set("workspace", template);
    s.log("workspace", { change: saved ? "restore" : "prepare", template });
  }
  return s.get<typeof template | null>("workspace", null);
}
