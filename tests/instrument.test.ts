// XAUUSD as the selected demo instrument. The symbol is chosen before the
// configuration loads, as the server does at start. No MT5, no orders.
import { it, expect, beforeAll, afterAll } from "vitest";
import { join } from "node:path";
import { instrumentOf, baseSymbol, pipsOf } from "../src/instrument.js";

const prev = process.env.DEFAULT_SYMBOL;
type Config = typeof import("../src/config.js");
let c: Config;
beforeAll(async () => {
  process.env.DEFAULT_SYMBOL = "XAUUSD";
  c = await import("../src/config.js");
});
afterAll(() => {
  if (prev === undefined) delete process.env.DEFAULT_SYMBOL;
  else process.env.DEFAULT_SYMBOL = prev;
});

it("knows the pip of each instrument and nothing else", () => {
  expect(instrumentOf("EURUSD")).toMatchObject({ pip: 0.0001, tick: 0.00001 });
  expect(instrumentOf("XAUUSD.m")).toMatchObject({ base: "XAUUSD", pip: 0.1 });
  expect(pipsOf("XAUUSD", 11.5)).toBeCloseTo(115, 9);
  expect(baseSymbol("GBPUSD")).toBeNull();
  expect(() => instrumentOf("BTCUSD")).toThrow();
});
it("keeps gold research data apart from EURUSD", () => {
  expect(c.cfg.symbol).toBe("XAUUSD");
  expect(c.ml.data).toBe(join(c.root, "mermaid", "instrument-XAUUSD"));
});
it("sizes gold with the same risk limits", async () => {
  const { size, initial } = await import("../src/engine.js");
  const now = Date.UTC(2026, 11, 22, 3);
  const q = {
    at: now,
    bid: 4300,
    ask: 4300.19,
    tick: 0.01,
    value: 1,
    minimum: 0.01,
    maximum: 100,
    step: 0.01,
    margin: 4300,
    distance: 0,
    costFloor: 9,
    bars: [],
    demo: {},
  };
  const a = initial(3005.12);
  // 5 USD stop at 0.01 lot loses 5 USD plus costs: inside 0.5% of 3005 USD.
  const ok = size(q, a, 1, 4295.19, 4320.19, now);
  expect(ok.reason).toBeNull();
  expect(ok.volume * ok.loss).toBeLessThanOrEqual(15.03);
  // A 150 pip stop (15 USD at 0.01 lot plus costs) exceeds the 15 USD budget.
  expect(size(q, a, 1, 4285.19, 4340, now).reason).toBe("capital");
  // 3.5 pips is the widest spread accepted for gold.
  expect(size({ ...q, ask: 4300.36 }, a, 1, 4295, 4330, now).reason).toBe(
    "spread",
  );
});
it("accepts the gold contract and keeps Mermaid B and C locked", async () => {
  const { issues } = await import("../src/costs.js");
  const now = Date.now();
  const b = {
    version: 1,
    symbol: "XAUUSD",
    currency: "USD",
    at: now,
    digits: 2,
    point: 0.01,
    trade_tick_size: 0.01,
    volume_min: 0.01,
    volume_max: 100,
    volume_step: 0.01,
    trade_contract_size: 100,
    bid: 4300.0,
    ask: 4300.19,
  } as unknown as Parameters<typeof issues>[0];
  expect(issues(b, now)).toEqual([]);
  const { mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const { Store } = await import("../src/store.js");
  const { llmExecutionModel } = await import("../src/llm-exec.js");
  const dir = join(c.root, "instrument-test");
  process.env.MERMAID_PY_DATA = dir;
  try {
    mkdirSync(join(dir, "models-v2"), { recursive: true });
    writeFileSync(
      join(dir, "models-v2", "latest.json"),
      '{"id":"dddddddddddd"}',
    );
    writeFileSync(
      join(dir, "models-v2", "dddddddddddd.json"),
      JSON.stringify({
        config: { label: { stop_atr: 1.5, reward_r: 2 } },
        gate: { eligible: false, holdout_pf: 0.9 },
        folds: {},
      }),
    );
    const s = new Store(":memory:");
    s.set("signalOverride", { model: "llm:any", at: 1, by: "owner" });
    expect(llmExecutionModel(s)).toMatchObject({
      eligible: false,
      overridable: false,
    });
    expect(llmExecutionModel(s)?.reasons).toContain("LLM_SYMBOL");
    s.db.close();
  } finally {
    delete process.env.MERMAID_PY_DATA;
    rmSync(dir, { recursive: true, force: true });
  }
});
