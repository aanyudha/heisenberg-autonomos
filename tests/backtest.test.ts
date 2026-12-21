import { it, expect, beforeAll } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { backtest, backtestStatus, run } from "../src/backtest.js";
import { root } from "../src/config.js";
import type { Bar } from "../src/engine.js";

const costs = {
  spread: 0.5,
  commission: 0,
  slippage: 0.1,
  latency: 0.2,
  swapLong: 0.003,
  swapShort: 0.005,
};
const H1 = 3600000;
function merge(m5: Bar[], ms: number) {
  const out: Bar[] = [];
  for (const [t, o, h, l, c] of m5) {
    const at = Math.floor(t / ms) * ms,
      b = out.at(-1);
    if (b?.[0] === at) {
      b[2] = Math.max(b[2], h);
      b[3] = Math.min(b[3], l);
      b[4] = c;
    } else out.push([at, o, h, l, c]);
  }
  return out;
}
let data: { M5: Bar[]; M15: Bar[]; H1: Bar[] };
beforeAll(() => {
  let seed = 11,
    price = 1.1;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  const M5: Bar[] = [];
  for (let t = Date.UTC(2026, 0, 5); M5.length < 12 * 24 * 60; t += 300000) {
    if ([0, 6].includes(new Date(t).getUTCDay())) continue;
    const o = price,
      c = o + rnd() * 0.0006 + Math.sin(M5.length / 900) * 0.00003;
    M5.push([t, o, Math.max(o, c) + 0.0001, Math.min(o, c) - 0.0001, c]);
    price = c;
  }
  data = { M5, M15: merge(M5, 900000), H1: merge(M5, H1) };
});
const options = { costs, limits: false, room: false };

it("never uses candles after the decision", () => {
  const full = run(data, options).trades;
  expect(full.length).toBeGreaterThan(10);
  const cut = full[Math.floor(full.length / 2)].at;
  const early = {
    M5: data.M5.filter((b) => b[0] < cut),
    M15: data.M15.filter((b) => b[0] < cut),
    H1: data.H1.filter((b) => b[0] < cut),
  };
  const expected = full.filter((t) => t.exitAt < cut);
  expect(run(early, options).trades.slice(0, expected.length)).toEqual(
    expected,
  );
});
it("holds one position at a time and charges costs on both outcomes", () => {
  const t = run(data, options).trades;
  for (const [i, x] of t.entries()) {
    if (i) expect(x.at).toBeGreaterThanOrEqual(t[i - 1].exitAt);
    if (x.exit === "SL") expect(x.pips).toBeLessThan(-x.slPips);
    if (x.exit === "TP") {
      expect(x.pips).toBeLessThan(x.tpPips);
      expect(x.r).toBeGreaterThan(1.9);
    }
  }
});
it("stops for good at three straight losses when limits are kept", () => {
  const r = run(data, { ...options, limits: true });
  if (r.halted?.why === "streak")
    expect(r.trades.slice(-3).every((t) => t.usd < 0)).toBe(true);
  expect(r.trades.length).toBeLessThanOrEqual(run(data, options).trades.length);
});
it("publishes progress and a result, and reports a dead run", () => {
  const seen: number[] = [];
  const r = backtest((p) => seen.push(p.progress), { data, costs });
  expect(seen.at(-1)).toBe(1);
  expect([...seen].sort((a, b) => a - b)).toEqual(seen);
  const v = backtestStatus();
  expect(v.status?.state).toBe("done");
  expect(v.result?.summary).toEqual(r.summary);
  mkdirSync(join(root, "backtests"), { recursive: true });
  writeFileSync(
    join(root, "backtests", "status.json"),
    JSON.stringify({ state: "running", progress: 0.4, heartbeat: 1000 }),
  );
  expect(backtestStatus().status).toMatchObject({
    state: "error",
    error: "INTERRUPTED",
  });
});
