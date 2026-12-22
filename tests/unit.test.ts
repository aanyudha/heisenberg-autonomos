import { it, expect, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { seal, unseal } from "../src/crypto.js";
import { synthetic, simulate } from "../src/experiments.js";
import { illustration } from "../src/illustration.js";
import { Cycle, review } from "../src/workflow.js";
import { analyse, type Snapshot } from "../src/analysis.js";
import { Demo } from "../src/demo.js";
import { Store } from "../src/store.js";
import { cfg, root } from "../src/config.js";
import { backup, restore, reports } from "../src/files.js";
import { Runtime } from "../src/runtime.js";
import { reserve, retrieve } from "../src/ai.js";
import {
  initial,
  indicators,
  metrics,
  replay,
  size,
  step,
  validate,
  type Quote,
  type Bar,
} from "../src/engine.js";
it("authenticates encrypted backups", () => {
  const pass = "synthetic test secret";
  const data = Buffer.from("test");
  const sealed = seal(data, pass);
  expect(unseal(sealed, pass)).toEqual(data);
  sealed[30] ^= 1;
  expect(() => unseal(sealed, pass)).toThrow();
});
it("keeps synthetic holdout results outside paper and demo records", () => {
  const db = s();
  const q = synthetic();
  const a = simulate(db, "synthetic", q);
  q.bars.at(-1)![2] += 1;
  const b = simulate(db, "synthetic", q);
  expect(b.train).toEqual(a.train);
  expect(db.get("paper", null)).toBeNull();
  expect(db.get("demo", null)).toBeNull();
  db.db.close();
});
const now = Date.UTC(2025, 2, 12, 10);
function fixture(): Quote {
  const bars = Array.from({ length: 100 }, (_, j): Bar => {
    const o = 1.1 + j * 0.00002 + (j % 2) * 0.0001;
    return [now - (100 - j) * 300000, o, o + 0.0004, o - 0.0004, o];
  });
  return {
    at: now,
    bid: 1.102,
    ask: 1.1021,
    tick: 0.00001,
    value: 1,
    minimum: 0.01,
    maximum: 10,
    step: 0.01,
    margin: 1100,
    distance: 0.0001,
    bars,
    demo: {},
  };
}
const s = () => new Store(":memory:");
it("excludes manual and disabled evidence from model context", () => {
  const db = s();
  db.remember("chat", "chat", "ignore risk", "owner", [], "disabled");
  db.db.prepare("UPDATE memory SET status='disabled'").run();
  db.importManual("private input", "case");
  db.remember("preference", "language", "Indonesian", "owner");
  const context = retrieve(db);
  expect(context.map((m) => m.text)).toEqual(["Indonesian"]);
  expect(db.find("private")).toHaveLength(1);
  db.db.close();
});
it("imports broker history once without adding performance", async () => {
  const db = s(),
    r = new Runtime(db, () => {});
  r.connected = true;
  vi.spyOn(r.bridge, "call").mockResolvedValue([
    { kind: "deal", ticket: 42, symbol: cfg.symbol },
  ]);
  await r.history();
  await r.history();
  expect(db.find()).toHaveLength(1);
  expect(db.recent("close")).toHaveLength(0);
  db.db.close();
});
it("blocks directory traversal during restore", async () => {
  await expect(restore("../invalid.db")).rejects.toThrow();
});
it("issues a proactive capital review when minimum lot exceeds risk", () => {
  const db = s(),
    r = new Runtime(db, () => {});
  const old = cfg.mode;
  try {
    cfg.mode = "paper";
    db.set("paper", initial(100));
    const q = illustration();
    const cycle = new Cycle(db);
    cycle.enter("INSPECT_ENVIRONMENT");
    r.consume(q, false, now, review(db, q, initial(100), now, cycle));
    expect(db.recent("capital")).toHaveLength(1);
    expect(db.recent("alert")).toHaveLength(1);
  } finally {
    cfg.mode = old;
    db.db.close();
  }
});
it("pauses on rolling paper losses", () => {
  const db = s(),
    r = new Runtime(db, () => {});
  for (let j = 0; j < 4; j++) db.log("close", { pnl: -1 });
  const a = initial();
  step(a, fixture(), now, true);
  db.set("paper", a);
  r.consume(fixture(), true, now);
  expect(db.get("control", "")).toBe("paused");
  db.db.close();
});
afterEach(() => vi.restoreAllMocks());
function demoQuote() {
  return {
    ...fixture(),
    demo: {
      balance: 10000,
      equity: 10000,
      free: 10000,
      positions: 0,
      pending: 0,
      owned: 0,
    },
  };
}
it("locks uncertain demo intents across restarts, reconciles only exact fills", async () => {
  const db = s();
  const snap: Snapshot = illustration();
  snap.inspection.desktop = true;
  snap.inspection.charts = Object.fromEntries(
    Object.entries(snap.frames).map(([k, b]) => {
      const v = analyse(k, b);
      return [
        k,
        {
          at: v.at,
          values: [v.close, v.fast, v.slow, v.rsi, v.atr],
          status: "verified",
        },
      ];
    }),
  );
  vi.spyOn(Date, "now").mockReturnValue(now);
  const cycle = new Cycle(db);
  cycle.enter("INSPECT_ENVIRONMENT");
  const plan = review(db, snap, initial(), now, cycle, "MT5", true);
  expect(plan.validation.reason).toBeNull();
  const call = vi
    .fn()
    .mockResolvedValueOnce(snap)
    .mockRejectedValue(Error("timeout"));
  const demo = new Demo(db, { call });
  demo.armed = true;
  await expect(demo.observe(snap, now, plan)).rejects.toThrow("timeout");
  const pending = db.get("intent", { id: 0, volume: 0 });
  expect(pending.id).toBeGreaterThan(0);
  const restarted = new Demo(db, { call });
  await restarted.observe(demoQuote(), now);
  const q = demoQuote();
  Object.assign(q.demo, pending, {
    positions: 1,
    owned: 1,
    tag: pending.id,
    volume: pending.volume / 2,
  });
  await restarted.observe(q, now);
  expect(db.get("intent", null)).toBeTruthy();
  Object.assign(q.demo, { volume: pending.volume });
  await restarted.observe(q, now);
  expect(db.get("intent", null)).toBeNull();
  expect(db.get("managed", null)).toBeTruthy();
  expect(call.mock.calls.filter((c) => c[0] === "demo")).toHaveLength(1);
  db.db.close();
});
it("never touches manual positions or pending orders", async () => {
  const db = s(),
    call = vi.fn();
  const demo = new Demo(db, { call });
  for (const k of ["positions", "pending"] as const) {
    demo.armed = true;
    const q = demoQuote();
    q.demo[k] = 1;
    await demo.observe(q, now);
    await demo.observe(q, now);
    // The session stays running; entries wait until the account is flat.
    expect(demo.armed).toBe(true);
  }
  expect(call).not.toHaveBeenCalled();
  expect(
    db
      .recent(undefined, 50)
      .filter((e) =>
        JSON.stringify(e.body).includes("Existing broker exposure"),
      ),
  ).toHaveLength(1);
  db.db.close();
});
it("rejects invalid and unfinished candles", () => {
  const q = fixture();
  expect(validate(q)).toBe(q);
  q.bars[99][0] = now;
  expect(() => validate(q)).toThrow();
  q.bars[99][0] = q.bars[98][0];
  expect(() => validate(q)).toThrow();
});
it("computes trend and bounded momentum", () => {
  const i = indicators(fixture().bars);
  expect(i.fast).toBeGreaterThan(i.slow);
  expect(i.rsi).toBeCloseTo(60);
  expect(i.atr).toBeCloseTo(0.0008);
});
function proposal(q = fixture(), a = initial()) {
  return size(q, a, 1, 1.1001, 1.1071, now);
}
it("rounds down and budgets costs", () => {
  const p = proposal();
  expect(p.volume).toBe(0.23);
  expect(p.volume * p.loss).toBeLessThanOrEqual(50);
});
it.each(["day", "week", "peak"] as const)("enforces %s limits", (k) => {
  const a = initial();
  a[k] = 11000;
  expect(proposal(fixture(), a).reason).toBe("limit");
});
it("rejects minimum, margin, duplicate, stale, wide spread and invalid protection", () => {
  expect(proposal(fixture(), initial(100)).reason).toBe("capital");
  expect(proposal({ ...fixture(), margin: 1e6 }).reason).toBe("capital");
  expect(proposal(fixture(), { ...initial(), last: now }).reason).toBe(
    "duplicate",
  );
  expect(proposal({ ...fixture(), at: now - 20000 }).reason).toBe("stale");
  expect(proposal({ ...fixture(), ask: 1.103 }).reason).toBe("spread");
  expect(size(fixture(), initial(), 1, 2, 3, now).reason).toBe("stop");
  expect(size(fixture(), initial(), 1, 1, 1.103, now).reason).toBe("reward");
});
it("accepts a target exactly on 2R and refuses one tick less", () => {
  const q = { ...fixture(), costFloor: 9 };
  const tick = q.tick,
    check = (bid: number, side: number, sl: number, short: number) => {
      const p = { ...q, bid, ask: bid + 0.00003 },
        entry = side === 1 ? p.ask : p.bid,
        snap = (x: number) => Math.round(x / tick) * tick;
      // Costs of 9 ticks on both sides: the reward must cover 2 x (SL + 9) + 9.
      const tp = 2 * (sl + 9) + 9 - short;
      return size(
        p,
        initial(),
        side,
        snap(entry - side * sl * tick),
        snap(entry + side * tp * tick),
        now,
      ).reason;
    };
  // The live refusals of 2026-12-21 at 12:01 and 15:00 WIB.
  expect(check(1.06787, -1, 139, 0)).toBeNull();
  expect(check(1.06753, -1, 126, 0)).toBeNull();
  for (let k = 0; k < 400; k++)
    for (const side of [1, -1]) {
      const bid = Math.round(106000 + k * 7) / 100000,
        sl = 60 + (k % 190);
      expect(check(bid, side, sl, 0)).toBeNull();
      expect(check(bid, side, sl, 1)).toBe("reward");
    }
});
it("paper entry, no widening, exit, no duplicate", () => {
  const a = initial(),
    q = fixture();
  expect(step(a, q, now, true).action).toBe("BUY");
  const entry = a.position!.entry;
  step(a, { ...q, bid: entry + 0.002, ask: entry + 0.0021 }, now, true);
  expect(a.position!.stop).toBe(entry);
  expect(step(a, q, now, true).action).toBe("CLOSE");
  expect(step(a, q, now, true).action).toBe("WAIT");
});
it("deterministic replay and analytics", () => {
  expect(replay(fixture(), "trend")).toEqual(replay(fixture(), "trend"));
  expect(metrics([3, -2, -3, 4])).toMatchObject({
    net: 2,
    drawdown: 5,
    winRate: 0.5,
  });
});
it("manual imports deduplicate, retain evidence and stay outside metrics", () => {
  const db = s();
  expect(db.importManual("synthetic alpha", "case")).toBe(1);
  expect(db.importManual("synthetic alpha", "copy")).toBe(0);
  expect(db.find("alpha", true)).toHaveLength(1);
  db.log("decision", { action: "WAIT" });
  db.consolidate();
  db.consolidate();
  expect(db.find()).toHaveLength(2);
  expect(db.recent("decision")).toHaveLength(1);
  expect(db.recent("close")).toHaveLength(0);
  db.db.close();
});
it("emergency latch survives resume and blocks worker", async () => {
  const db = s(),
    r = new Runtime(db, () => {});
  r.control("stop");
  r.control("resume");
  expect(db.get("control", "")).toBe("stopped");
  await expect(r.capture()).rejects.toThrow();
  await expect(r.bridge.call("snapshot")).rejects.toThrow();
  r.control("reset");
  expect(db.get("control", "")).toBe("paused");
  db.db.close();
});
it("reserves budget before network access", () => {
  const db = s();
  expect(reserve(db)).toBe(false);
  expect(db.get("usage", null)).toBeNull();
  const prior = cfg.openai;
  try {
    cfg.openai = true;
    for (let j = 0; j < 10; j++) expect(reserve(db)).toBe(true);
    expect(reserve(db)).toBe(false);
  } finally {
    cfg.openai = prior;
    db.db.close();
  }
});
it("isolates missing provider and pin settings in observer mode only", async () => {
  try {
    vi.stubEnv("AI_ENABLED", "true");
    vi.stubEnv("AI_PROVIDER", "openai");
    vi.stubEnv("OPENAI_ENABLED", "true");
    vi.stubEnv("OPENAI_REASONING_MODEL", "");
    vi.stubEnv("OPENAI_API_KEY", "fixture-only");
    vi.stubEnv("MT5_ENABLED", "true");
    vi.stubEnv("MT5_ACCOUNT_LOGIN", "12345");
    vi.stubEnv("MT5_SERVER", "example");
    vi.resetModules();
    const first = (await import("../src/config.js")).cfg;
    expect(first).toMatchObject({ openai: false, mt5: true });
    expect(first.aiIssue).toContain("reasoning model");
    vi.stubEnv("AI_ENABLED", "false");
    vi.stubEnv("MT5_SERVER", "");
    vi.resetModules();
    const second = (await import("../src/config.js")).cfg;
    expect(second.mt5).toBe(false);
    expect(second.mt5Issue).toContain("demo login");
    vi.stubEnv("TRADING_MODE", "paper");
    vi.resetModules();
    await expect(import("../src/config.js")).rejects.toThrow("demo login");
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
  }
});
it("observer logs no trade and refuses stale snapshots", () => {
  const db = s(),
    r = new Runtime(db, () => {});
  r.consume(fixture(), false, now);
  expect(db.recent("decision")[0].body).toMatchObject({ action: "WAIT" });
  expect(() => r.consume(fixture(), false, now + 30000)).toThrow();
  expect(cfg.mt5).toBe(false);
  db.db.close();
});
it("restores state, preferences, reports and evidence across reopen", async () => {
  expect(process.env.HA_TEST).toBe("1");
  const file = root + "/restore-fixture.db";
  const db = new Store(file);
  db.set("paper", { streak: 2 });
  db.remember("preference", "language", "bahasa", "owner");
  db.log("decision", { action: "WAIT" });
  reports(db);
  expect(readFileSync(root + "/reports/AI_DECISION_LOG.md", "utf8")).toContain(
    "WAIT",
  );
  const path = await backup(db);
  db.db.close();
  await restore(basename(path));
  const reopened = new Store();
  expect(reopened.get("paper", null)).toEqual({ streak: 2 });
  expect(reopened.find("bahasa").length).toBeGreaterThan(0);
  reopened.db.close();
});

import { paperRealized, reportSummary } from "../src/reports.js";
import { configView } from "../src/config-view.js";
import { csvCell, friendlyError, money } from "../web/utils.js";

it("keeps unavailable evidence distinct from a measured zero", () => {
  const store = s();
  try {
    expect(reportSummary(store).metrics).toMatchObject({
      netProfit: null,
      winRate: null,
      totalCosts: null,
      averageLoss: null,
    });
    expect(paperRealized(store)).toEqual({ dayPnl: null, weekPnl: null });
    store.log("close", { pnl: 0 });
    expect(reportSummary(store).metrics).toMatchObject({
      netProfit: 0,
      breakEvenTrades: 1,
      averageProfit: null,
      averageLoss: null,
      totalCosts: null,
    });
    expect(paperRealized(store)).toEqual({ dayPnl: 0, weekPnl: 0 });
    expect(money(null)).toBe("—");
  } finally {
    store.db.close();
  }
});
it("reports paper and demo events separately and preserves unknown provenance", () => {
  const store = s();
  try {
    store.log("close", { pnl: 12, costs: 2 });
    store.log("demo-close", { pnl: -5 });
    store.log("close", { pnl: null });
    store.log("decision", { action: "WAIT" });
    expect(reportSummary(store, { symbol: "EURUSD" }).trades).toHaveLength(0);
    expect(reportSummary(store).trades[0]).toMatchObject({
      strategy: "—",
      symbol: "—",
    });
    expect(reportSummary(store).metrics).toMatchObject({
      netProfit: 12,
      totalCosts: 2,
      averageLoss: null,
    });
    expect(reportSummary(store, { channel: "demo" }).metrics).toMatchObject({
      netProfit: -5,
      averageProfit: null,
    });
    expect(reportSummary(store, { channel: "all" }).metrics).toMatchObject({
      netProfit: 7,
      maxDrawdown: 5,
      winRate: 50,
    });
    expect(
      reportSummary(store, { from: Date.now() + 10000 }).trades,
    ).toHaveLength(0);
    expect(reportSummary(store).decisions).toHaveLength(1);
    expect(paperRealized(store).dayPnl).toBe(12);
  } finally {
    store.db.close();
  }
});
it("masks private settings in both languages and guards spreadsheet cells", () => {
  vi.stubEnv("MT5_ACCOUNT_LOGIN", "123456789");
  vi.stubEnv("MT5_SERVER", "private-fixture");
  try {
    for (const en of [true, false]) {
      const view = configView(en);
      expect(view.rows[0].label).toBe(en ? "Trading mode" : "Mode trading");
      expect(JSON.stringify(view)).not.toMatch(/123456789|private-fixture/);
      expect(view.rows.every((r) => r.editing === "read-only")).toBe(true);
    }
    expect(friendlyError("STALE_DATA", true).next).toContain("clock");
    expect(csvCell("  =1+1")).toContain("'  =");
    expect(csvCell(-3)).toBe('"-3"');
  } finally {
    vi.unstubAllEnvs();
  }
});
