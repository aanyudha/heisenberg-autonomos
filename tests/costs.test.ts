import { it, expect, vi, afterEach } from "vitest";
import { Store } from "../src/store.js";
import {
  context,
  observeCosts,
  save,
  pricing,
  view,
  historyResult,
} from "../src/cost-store.js";
import {
  stats,
  sizeResearch,
  valid,
  evaluate,
  swaps,
  hour,
} from "../src/costs.js";
import { ml, root } from "../src/config.js";
import { mkdtempSync, writeFileSync } from "node:fs";
import type { Snapshot } from "../src/analysis.js";

const now = Math.floor(Date.now() / 1000) * 1000;
const broker = {
  symbol: "EURUSD",
  currency: "USD",
  version: 1,
  at: now,
  digits: 5,
  point: 0.00001,
  bid: 1.1,
  ask: 1.1001,
  trade_contract_size: 100000,
  trade_tick_size: 0.00001,
  trade_tick_value_loss: 1,
  trade_tick_value_profit: 1,
  volume_min: 0.01,
  volume_max: 10,
  volume_step: 0.01,
  marginBuy: 1000,
  marginSell: 1200,
  trade_stops_level: 0,
  trade_freeze_level: 0,
};
const c = {
  lot: 0.1,
  spread: 1,
  commission: 0.4,
  slippage: 0.2,
  latency: 0,
  swapLong: 0.01,
  swapShort: -0.01,
  capitalUSD: 1000,
};
const history = {
  start: now - 24 * hour,
  at: now,
  count: 3,
  lots: 1,
  fills: 6,
  adverse: 0.2,
  favorable: 0.1,
  commissionUSD: 5,
  complete: true,
  unallocated: false,
};
function quote(at = now) {
  const seconds = at / 1000;
  return {
    at,
    bid: broker.bid,
    ask: broker.ask,
    contract: { ...broker, at },
    inspection: {
      terminal: true,
      desktop: false,
      template: "fixture",
      charts: null,
      connected: true,
      identity: true,
      classification: "demo",
      symbol: "EURUSD",
      session: true,
      clock: {
        status: "CURRENT",
        at,
        offsetSeconds: 0,
        checkedAt: at,
        rawAt: at,
        rawSeconds: seconds,
        tickAgeMs: 0,
        sample: { gmt: seconds, trade: seconds, current: seconds },
      },
    },
  } satisfies Pick<Snapshot, "inspection" | "contract" | "at" | "bid" | "ask">;
}
afterEach(() => vi.unstubAllEnvs());
it("samples only verified current quotes once and isolates account contexts", () => {
  const s = new Store(":memory:");
  const q = quote();
  expect(observeCosts(s, q, now)).toBe(true);
  observeCosts(s, q, now, true);
  observeCosts(s, quote(now + 30000), now + 30000);
  expect(view(s).statsByWindow[0].n).toBe(1);
  expect(observeCosts(s, q, now + 11000)).toBe(false);
  for (const change of [
    { identity: false },
    { symbol: "EURJPY" },
    { classification: "real" },
  ])
    expect(
      observeCosts(
        s,
        { ...q, inspection: { ...q.inspection, ...change } },
        now,
      ),
    ).toBe(false);
  expect(
    observeCosts(s, { ...q, ask: 1, contract: { ...broker, ask: 1 } }, now),
  ).toBe(false);
  expect(view(s).sessions[0].n).toBe(1);
  expect(s.recent("alert")).toHaveLength(1);
  save(s, 0, c);
  historyResult(s, history);
  const k = context();
  vi.stubEnv("MT5_ACCOUNT_LOGIN", "synthetic-2");
  expect(context()).not.toBe(k);
  expect(view(s).broker).toEqual({});
  expect(view(s).history).toBeUndefined();
  expect(view(s).saved.version).toBe(0);
  s.db.close();
});
it("computes interpolated percentiles, population dispersion and coverage", () => {
  const data = [0, 1, 2, 3, 4].map((v, i) => ({
    bid: 1,
    ask: 1 + v / 10000,
    at: now - (4 - i) * 60000,
  }));
  expect(stats(data, now, 1, 60)).toMatchObject({
    n: 5,
    min: 0,
    max: 4,
    current: 4,
    median: 2,
    mean: 2,
    p75: 3,
    p90: 3.6,
    p95: 3.8,
    sd: Math.sqrt(2),
  });
  expect(stats(data, now, 1, 60).coverage).toBeCloseTo(100 / 12);
  expect(stats(data, now + hour, 1, 60).mean).toBeUndefined();
});
it("normalizes round trips without converting latency, preserves owner overrides and expires evidence", () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({
    ...broker,
    at: now - i * 60000,
  })).reverse();
  const v = evaluate({ ...broker, terminalMs: 900 }, c, rows, history, now);
  expect(v.selected.used.commission).toBe(0.4);
  expect(v.scenarios[1].used).toMatchObject({
    commission: 0.5,
    slippage: 0.4,
    latency: 0,
    spread: 1,
  });
  expect(v.scenarios[1].blocks).toEqual([]);
  expect(
    evaluate(broker, c, rows, { ...history, count: 2 }, now).scenarios[1]
      .blocks,
  ).toContain("commission");
  expect(
    evaluate(broker, c, rows, history, now + 8 * 24 * hour).evidence.commission,
  ).toBeUndefined();
  expect(
    evaluate(broker, { ...c, latency: undefined }, rows, history, now).selected
      .blocks,
  ).toContain("latency");
  expect(
    evaluate({ ...broker, trade_tick_value_loss: null }, c, rows, history, now)
      .sequential,
  ).toContain("trade_tick_value_loss");
});
it("converts credits and debits without substituting unavailable swap rates", () => {
  expect(
    swaps({ ...broker, swap_mode: 1, swap_long: -3, swap_short: 1 }).long?.usd,
  ).toBeCloseTo(3);
  expect(
    swaps({ ...broker, swap_mode: 4, swap_short: 3 }).short?.pips,
  ).toBeCloseTo(-0.3);
  expect(swaps({ ...broker, swap_mode: 0 }).short?.pips).toBe(0);
  expect(swaps({ ...broker, swap_mode: 5, swap_long: 2 }).long).toBeUndefined();
});
it("rounds simulation lot downward and refuses minimum risk or margin violations", () => {
  const settings = { ...c, riskPct: 0.5, stop: 10 };
  expect(sizeResearch(broker, settings, 2).lot).toBe(0.04);
  expect(
    sizeResearch(broker, { ...settings, capitalUSD: 50 }, 2).lot,
  ).toBeUndefined();
  expect(
    sizeResearch({ ...broker, marginSell: 60000 }, settings, 2).lot,
  ).toBeUndefined();
  expect(
    sizeResearch(broker, { ...settings, riskPct: 0.6 }, 2).lot,
  ).toBeUndefined();
  expect(valid({ ...c, riskPct: 2 })).toBe(false);
  expect(valid({ ...c, scenario: "gross" } as never)).toBe(false);
});
it("imports costs.json, versions changes atomically and restores after invalid settings", () => {
  const dir = mkdtempSync(root + "/cost-test-"),
    prior = ml.data;
  const s = new Store(dir + "/test.db");
  ml.data = dir;
  try {
    observeCosts(s, quote(), now);
    writeFileSync(dir + "/costs.json", "{");
    expect(pricing(s).configuration.reason).toBe("COST_FILE_INVALID");
    writeFileSync(
      dir + "/costs.json",
      JSON.stringify({ ...c, version: 1, symbol: "EURUSD" }),
    );
    expect(view(s).saved.state).toBe("legacy");
    expect(pricing(s).configuration.reason).toBeUndefined();
    save(s, 0, { ...c, spread: 2 });
    expect(() => save(s, 0, c)).toThrow("CONFLICT");
    expect(() => save(s, 1, { ...c, spread: -1 })).toThrow("INVALID");
    expect(save(s, 1).saved.settings.spread).toBe(1);
    s.db.prepare("UPDATE cost_config SET body='bad' WHERE version=2").run();
    expect(view(s).saved.state).toBe("invalid");
    expect(save(s, 2).saved.settings.spread).toBe(2);
    s.db.close();
    const reopened = new Store(dir + "/test.db");
    expect(pricing(reopened).configuration).toMatchObject({
      revision: 3,
      owner: { spread: 2 },
    });
    expect(reopened.recent("cost-save")).toHaveLength(3);
    reopened.db.close();
  } finally {
    ml.data = prior;
    if (s.db.open) s.db.close();
  }
});

import { Runtime } from "../src/runtime.js";
import { cfg } from "../src/config.js";
it("discovers an authenticated contract on startup before unrelated bar checks", async () => {
  const s = new Store(":memory:"),
    runtime = new Runtime(s, () => {});
  const old = cfg.mt5;
  try {
    cfg.mt5 = true;
    s.set("maintenance", new Date().toISOString().slice(0, 10));
    const call = vi.spyOn(runtime.bridge, "call").mockResolvedValue(quote());
    vi.spyOn(Date, "now").mockReturnValue(now);
    runtime.start();
    await vi.waitFor(() => expect(view(s).broker).toMatchObject(broker));
    expect(call).toHaveBeenCalledWith("snapshot");
    expect(runtime.connected).toBe(false);
    expect(view(s).selected.blocks).toContain("commission");
  } finally {
    runtime.stop();
    cfg.mt5 = old;
    vi.restoreAllMocks();
    s.db.close();
  }
});
it("requires explicit UTC swap settings and keeps gross diagnostic separate", () => {
  const observed = { ...broker, swap_mode: 1, swap_long: 3, swap_short: -1 };
  const x = evaluate(
    observed,
    { ...c, prefer: "evidence", overnight: "rollover" },
    [],
    undefined,
    now,
  );
  expect(x.selected.blocks).toEqual(["rollover", "triple"]);
  expect(x.selected.used.swapLong).toBeCloseTo(-0.3);
  expect(x.scenarios.at(-1)?.blocks).toEqual([]);
  expect(x.scenarios.at(-1)?.used.commission).toBe(0);
  expect(x.selected.used.latency).toBe(0);
});

it("retains only configured intervals and dates, with stable provenance on refresh", () => {
  const s = new Store(":memory:");
  save(s, 0, { ...c, interval: 120, retention: 1, prefer: "evidence" });
  for (const at of [now - 25 * hour, now - 120000, now - 60000, now])
    observeCosts(s, quote(at), at);
  expect(view(s).statsByWindow.map((v) => v.n)).toEqual([2, 2, 2, 2]);
  expect(s.db.prepare("SELECT count(*) AS n FROM cost_quotes").get()).toEqual({
    n: 2,
  });
  const v = historyResult(s, history);
  expect(v.fields.find((f) => f.key === "commission")).toMatchObject({
    value: 0.5,
    count: 3,
    source: "HISTORY_DERIVED",
    at: now,
    expires: now + 7 * 24 * hour,
  });
  expect(v.saved.settings.commission).toBe(0.4);
  expect(view(s, undefined, now + 8 * 24 * hour).selected.used.commission).toBe(
    0.4,
  );
  expect(view(s, undefined, now + 8 * 24 * hour).selected.blocks).toContain(
    "expired",
  );
  s.db.close();
});
