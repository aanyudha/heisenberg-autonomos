import { it, expect, beforeAll } from "vitest";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import Database from "better-sqlite3";
import { join } from "node:path";
import { backtest, backtestStatus, extend, run } from "../src/backtest.js";
import { startBacktest } from "../src/backtest-run.js";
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
it("collects every signal, also the refused ones, as lessons", () => {
  const s = run(data, { ...options, room: true, every: true }).signals;
  const taken = run(data, { ...options, room: true }).trades;
  expect(s.length).toBeGreaterThan(taken.length);
  expect(s.some((x) => !x.room)).toBe(true);
  for (const t of taken.filter((x) => x.exit !== "END")) {
    const x = s.find((y) => y.at === t.at)!;
    expect(x.room).toBe(true);
    // Price is beyond the H1 level, or the room covers at least 2R.
    expect(x.roomPips <= 0 || x.roomPips >= 2 * x.slPips).toBe(true);
    expect(x.pips).toBeCloseTo(t.pips, 9);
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

it("runs one child at a time without provider settings", async () => {
  const dir = join(root, "backtests"),
    entry = join(dir, "child.mjs");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    entry,
    `import { writeFileSync } from "node:fs";
     writeFileSync(${JSON.stringify(join(dir, "env.json"))}, JSON.stringify(Object.keys(process.env)));
     setTimeout(() => process.exit(1), 300);`,
  );
  process.env.SYNTHETIC_SECRET = "x";
  expect(startBacktest(entry)).toBe(true);
  expect(startBacktest(entry)).toBe(false);
  expect(backtestStatus().status?.state).toBe("running");
  // A child that dies is reported at once instead of staying at 0%.
  await expect
    .poll(() => backtestStatus().status?.state, { timeout: 10000 })
    .toBe("error");
  delete process.env.SYNTHETIC_SECRET;
  expect(readFileSync(join(dir, "env.json"), "utf8")).not.toContain(
    "SYNTHETIC_SECRET",
  );
});

it("skips entries near a release and reports the comparison", () => {
  const base = run(data, options).trades,
    hit = base[3];
  const news = [
    {
      at: hit.at + 600000,
      currency: "USD" as const,
      name: "NFP",
      tier: "high" as const,
    },
  ];
  const kept = run(data, { ...options, news }).trades;
  expect(kept.some((x) => x.at === hit.at)).toBe(false);
  expect(kept.slice(0, 3)).toEqual(base.slice(0, 3));
  const r = backtest(() => {}, { data, costs, news });
  expect(r.news).toMatchObject({ minutes: 30, releases: 1 });
  expect(r.news!.near.signals + r.news!.far.signals).toBeGreaterThan(0);
  expect(backtest(() => {}, { data, costs }).news).toBeNull();
});
it("adds older bars and judges exits on M15 before M5 starts", () => {
  const file = join(root, "history_long_test.db");
  rmSync(file, { force: true });
  const db = new Database(file);
  db.exec(
    "CREATE TABLE bars(tf TEXT, raw INTEGER, o REAL, h REAL, l REAL, c REAL)",
  );
  const add = db.prepare("INSERT INTO bars VALUES('M15',?,?,?,?,?)");
  db.transaction(() => {
    for (const b of data.M15) add.run(b[0] + 2 * H1, ...b.slice(1));
  })();
  db.close();
  const cut = data.H1[Math.floor(data.H1.length / 2)][0];
  const later = (b: Bar[]) => b.filter((x) => x[0] >= cut);
  const d = extend(
    { M5: later(data.M5), M15: later(data.M15), H1: later(data.H1) },
    (raw) => raw - 2 * H1,
    file,
  );
  expect(d.H1).toEqual(data.H1);
  expect(d.M15).toEqual(data.M15);
  expect(d.M5[d.coarse!][0]).toBe(cut);
  expect(d.coarse).toBe(data.M15.filter((b) => b[0] < cut).length);
  const t = run(d, options).trades;
  expect(t[0].at).toBeLessThan(cut);
  expect(t.every((x) => x.exitAt > x.at)).toBe(true);
  rmSync(file, { force: true });
});
