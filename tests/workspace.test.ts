import { it, expect, vi, afterEach } from "vitest";
import { Store } from "../src/store.js";
import { Runtime } from "../src/runtime.js";
import { cfg } from "../src/config.js";
import { initial } from "../src/engine.js";
import { illustration, preview } from "../src/illustration.js";
import { Cycle, review, stages } from "../src/workflow.js";
import { template, frames, prepare, approved } from "../src/template.js";
import {
  analyse,
  experience,
  collect,
  staleFrame,
  verifiedTime,
} from "../src/analysis.js";
import { Demo, identity } from "../src/demo.js";
const original = cfg.mode;
it("checks signed tick age and broker bar provenance before planning", () => {
  const q = illustration(),
    s = db();
  const old = cfg.mt5;
  try {
    cfg.mt5 = true;
    expect(() => review(s, q, initial(), q.at, begin(s))).toThrow("Waktu MT5");
    expect(preview().inspection).toBeNull();
    const offsetSeconds = 20700,
      shift = offsetSeconds * 1000;
    const gmt = q.at / 1000,
      trade = gmt + offsetSeconds;
    q.inspection.clock = {
      status: "CURRENT",
      offsetSeconds,
      rawAt: q.at + shift,
      rawSeconds: trade,
      at: q.at,
      checkedAt: q.at,
      tickAgeMs: 0,
      sample: { gmt, trade, current: trade },
    };
    q.rawTimes = Object.fromEntries(
      frames.map((k) => [k, q.frames[k].map((b) => b[0] + shift)]),
    );
    expect(verifiedTime(q, q.at)).toBe(true);
    expect(verifiedTime(q, q.at - 1)).toBe(false);
    expect(verifiedTime(q, q.at + 10001)).toBe(false);
    q.rawTimes.H4[0] += 1000;
    expect(() => review(s, q, initial(), q.at, begin(s))).toThrow("Waktu MT5");
  } finally {
    cfg.mt5 = old;
  }
});
const stores: Store[] = [];
it("retrieves relevant manual provenance without forwarding raw case data", () => {
  const s = db();
  s.importManual("EURUSD synthetic private note", "example.md");
  const m = experience(s, "tren");
  expect(m).toHaveLength(1);
  expect(m[0]).toMatchObject({ category: "manual", status: "unverified" });
  expect(JSON.stringify(m)).not.toContain("synthetic private note");
  s.db.prepare("UPDATE memory SET status='disabled'").run();
  expect(experience(s, "tren")).toEqual([]);
});
it("invalidates old analysis and disarms after a worker failure", async () => {
  const s = db(),
    r = new Runtime(s, () => {});
  const old = cfg.mt5;
  try {
    cfg.mt5 = true;
    r.demo.armed = true;
    r.connected = true;
    s.set("analysis", { outdated: true });
    vi.spyOn(r.bridge, "call").mockRejectedValue(Error("NOT_CONNECTED"));
    await r.poll();
    expect(r.connected).toBe(false);
    expect(r.armed).toBe(false);
    expect(s.get("analysis", null)).toBeNull();
    expect(s.get("workflow", null)).toMatchObject({ action: "WAIT" });
    expect(s.get("intent", null)).toBeNull();
  } finally {
    cfg.mt5 = old;
    r.stop();
  }
});
it("blocks a live account classification even if the worker says connected", () => {
  const s = db(),
    q = snap();
  q.inspection.classification = "live";
  expect(() => review(s, q, initial(), q.at, begin(s))).toThrow("Identitas");
});
it("does not accept mismatched chart buffers within the former broad tolerance", () => {
  const s = db(),
    q = snap();
  q.inspection.charts!.M5.values[3] += 0.01;
  q.inspection.charts!.H4.values[1] += 0.000001;
  expect(
    review(s, q, initial(), q.at, begin(s), "MT5", true).conflicts,
  ).toEqual(["H4", "M5"]);
});
it("records an advisory outage without signal execution and releases the request slot", async () => {
  const s = db(),
    r = new Runtime(s, () => {});
  const old = { openai: cfg.openai, model: cfg.model };
  vi.stubEnv("OPENAI_API_KEY", "offline-test-only");
  const request = vi.fn().mockRejectedValue(new Error("offline"));
  vi.stubGlobal("fetch", request);
  try {
    cfg.openai = true;
    cfg.model = "synthetic";
    await r.reason();
    expect(request).toHaveBeenCalled();
    expect(r.request).toBeUndefined();
    expect(s.recent("alert")).toHaveLength(1);
    expect(s.recent("ai")).toHaveLength(0);
    expect(s.get("intent", null)).toBeNull();
  } finally {
    Object.assign(cfg, old);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
it("verifies a mock demo fill, monitors it and links a confirmed exit to the plan", async () => {
  const q = snap(),
    s = db();
  vi.spyOn(Date, "now").mockReturnValue(q.at);
  const call = vi
    .fn()
    .mockResolvedValueOnce(q)
    .mockResolvedValueOnce({ retcode: 10009 });
  const demo = new Demo(s, { call });
  const r = review(s, q, initial(), q.at, begin(s), "MT5", true);
  demo.armed = true;
  await demo.observe(q, q.at, r);
  const intent = s.get("intent", {
    id: 0,
    volume: 0,
    entry: 0,
    target: 0,
    side: 0,
    stop: 0,
  });
  expect(intent.id).toBeGreaterThan(0);
  Object.assign(q.demo, {
    positions: 1,
    owned: 1,
    tag: intent.id,
    volume: intent.volume,
    entry: intent.entry,
    side: intent.side,
    stop: intent.stop,
    target: intent.target,
  });
  await demo.observe(q, q.at);
  expect(s.get("managed", null)).toMatchObject({ id: intent.id });
  q.demo.floating = 10;
  await demo.observe(q, q.at, r);
  q.demo.floating = -2;
  await demo.observe(q, q.at, r);
  expect(s.get("demoMonitor", null)).toMatchObject({ mfe: 10, mae: -2 });
  Object.assign(q.demo, {
    positions: 0,
    owned: 0,
    exitTag: intent.id,
    exitPnl: 21,
    exitPrice: intent.target,
    exitAt: q.at + 10000,
    exitReason: 5,
    exitDeal: 100,
  });
  await demo.observe(q, q.at);
  expect(s.get("postTrade", null)).toMatchObject({
    channel: "demo",
    pnl: 21,
    reason: "TP",
    exitVsTarget: 0,
  });
  expect(s.get("control", "")).toBe("paused");
  expect(call).toHaveBeenCalledTimes(2);
});
it("revokes an unsent preflight refusal without clearing ambiguous outcomes", async () => {
  const s = db(),
    q = snap();
  vi.spyOn(Date, "now").mockReturnValue(q.at);
  const call = vi
    .fn()
    .mockResolvedValueOnce(q)
    .mockResolvedValueOnce({ unsent: true });
  const demo = new Demo(s, { call });
  demo.armed = true;
  await demo.observe(
    q,
    q.at,
    review(s, q, initial(), q.at, begin(s), "MT5", true),
  );
  expect(s.get("intent", null)).toBeNull();
  expect(demo.armed).toBe(false);
  expect(s.recent("alert")).toHaveLength(1);
});
it("refuses an expired cycle and preserves the last completed stage", () => {
  const s = db(),
    cycle = begin(s);
  cycle.started -= 46000;
  expect(() => cycle.enter("PREPARE_WORKSPACE")).toThrow("expired");
  expect(s.get("workflow", null)).toMatchObject({
    stage: "INSPECT_ENVIRONMENT",
  });
});
it("reports dissent on a non-gating timeframe without requiring unanimity", () => {
  const s = db(),
    q = illustration();
  q.frames.D1 = q.frames.D1.map(([time, o, h, l, c]) => [
    time,
    2 - o,
    2 - l,
    2 - h,
    2 - c,
  ]);
  const r = review(s, q, initial(), q.at, begin(s));
  expect(r.analysis.contrary).toContain("D1");
  expect(r.validation.approved).toBe(true);
});
function db() {
  const s = new Store(":memory:");
  stores.push(s);
  return s;
}
afterEach(() => {
  cfg.mode = original;
  vi.restoreAllMocks();
  for (const s of stores.splice(0)) s.db.close();
});
function snap() {
  const q = illustration();
  q.inspection.desktop = true;
  q.inspection.charts = Object.fromEntries(
    frames.map((k) => {
      const v = analyse(k, q.frames[k]);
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
  return q;
}
function begin(s: Store) {
  const c = new Cycle(s);
  c.enter("INSPECT_ENVIRONMENT");
  return c;
}
it("saves the approved template only once and repairs configuration drift", () => {
  const s = db();
  expect(s.get("workspace", null)).toBeNull();
  expect(prepare(s)).toEqual(template);
  prepare(s);
  expect(s.recent("workspace")).toHaveLength(1);
  s.set("workspace", { ...template, fast: 2, indicators: ["ema", "ema"] });
  expect(prepare(s)).toEqual(template);
  expect(s.recent("workspace")[0].body).toMatchObject({ change: "restore" });
  expect(() => approved({ ...template, rsi: 0 })).toThrow();
  expect(() => approved({ ...template, slow: 10 })).toThrow();
});
it("constructs an isolated six-frame illustration with Indonesian evidence and a complete plan", () => {
  const result = preview();
  expect(result.inspection).toBeNull();
  expect(result.views.map((v) => v.key)).toEqual([
    "D1",
    "H4",
    "H1",
    "M30",
    "M15",
    "M5",
  ]);
  expect(result.analysis.message).toContain("Prospek");
  expect(result.validation.approved).toBe(true);
  const p = result.validation.proposal!;
  expect(p.ratio).toBeGreaterThanOrEqual(2);
  expect(p.estimatedRisk).toBeLessThanOrEqual(p.budget);
  expect(p.margin).toBeGreaterThan(0);
  expect(p.costs).toBeGreaterThan(0);
  expect(result.plan.order!.stopPips).toBeGreaterThan(0);
  expect(result.plan.order!.targetPips).toBeGreaterThan(
    result.plan.order!.stopPips,
  );
});
it.each(["identity", "desktop", "session", "terminal", "connected"] as const)(
  "blocks native execution without %s",
  (k) => {
    const s = db(),
      q = snap();
    q.inspection[k] = false;
    expect(() =>
      review(s, q, initial(), q.at, begin(s), "MT5", true),
    ).toThrow();
  },
);
it("blocks missing, future and stale candles", () => {
  const q = snap();
  q.frames.D1.pop();
  q.frames.D1.pop();
  expect(() => collect(q)).toThrow();
  const f = snap();
  f.frames.H4.at(-1)![0] = f.at;
  expect(() => collect(f)).toThrow();
  const missing = snap();
  delete missing.frames.M15;
  expect(() => collect(missing)).toThrow();
});
it("treats a weekend as closed market but still blocks a missing candle", () => {
  const H = 3600000,
    D = 24 * H,
    bar = (at: number): [number, number, number, number, number] => [
      at,
      1,
      1,
      1,
      1,
    ];
  // Broker-day axis: Friday 2026-12-18 and Monday 2026-12-21.
  const fri = Date.UTC(2026, 11, 18),
    mon = fri + 3 * D;
  const hours = (from: number, n: number) =>
    Array.from({ length: n }, (_, i) => bar(from + i * H));
  const monday = [...hours(fri, 24), ...hours(mon, 3)];
  const at = mon + 3.9 * H;
  expect(staleFrame([bar(fri)], D, at, monday)).toBe(false);
  // Thursday as the latest daily bar means Friday is really missing.
  expect(staleFrame([bar(fri - D)], D, at, monday)).toBe(true);
  // Friday's daily bar expires once Monday had to close.
  const tuesday = [...monday, ...hours(mon + 3 * H, 21)];
  expect(staleFrame([bar(fri)], D, mon + D + 30000, tuesday)).toBe(false);
  expect(staleFrame([bar(fri)], D, mon + D + 61000, tuesday)).toBe(true);
  // H4 at the Monday open is current, and stale after its first window.
  const h4 = [bar(fri + 20 * H)];
  expect(staleFrame(h4, 4 * H, at, monday)).toBe(false);
  expect(staleFrame(h4, 4 * H, mon + 4 * H + 61000, monday)).toBe(true);
  // H1 and faster keep the wall-clock rule.
  expect(staleFrame([bar(fri + 23 * H)], H, at, monday)).toBe(true);
});
it("vetoes a chart discrepancy and a stale indicator readback", () => {
  const s = db(),
    q = snap();
  q.inspection.charts!.H1.values[1] += 0.01;
  q.inspection.charts!.M30.at -= 1800000;
  const r = review(s, q, initial(), q.at, begin(s), "MT5", true);
  expect(r.conflicts).toEqual(["H1", "M30"]);
  expect(r.validation.approved).toBe(false);
  expect(r.action).toBe("REJECT_TRADE");
});
it("persists ordered workflow and waits without a broker side effect in observer mode", async () => {
  const s = db(),
    r = new Runtime(s, () => {}),
    q = snap();
  const call = vi.spyOn(r.bridge, "call");
  await r.process(q, begin(s), q.at);
  expect(s.get("workflow", null)).toMatchObject({
    trace: stages,
    action: "WAIT",
  });
  expect(call).not.toHaveBeenCalled();
  expect(s.get("paper", initial()).position).toBeNull();
});
it("forces safe restart after interruption and rejects skipping or continuing a cancelled stage", () => {
  const s = db(),
    c = begin(s);
  expect(() => c.enter("EXECUTE_OR_WAIT")).toThrow();
  s.set("intent", { id: 9 });
  Cycle.recover(s);
  expect(s.get("intent", null)).toEqual({ id: 9 });
  expect(s.get("workflow", null)).toMatchObject({ action: "WAIT" });
  s.set("control", "stopped");
  expect(() => c.enter("PREPARE_WORKSPACE")).toThrow();
});
it("cancels revalidation after a price change without submitting an order", async () => {
  const q = snap(),
    s = db();
  vi.spyOn(Date, "now").mockReturnValue(q.at);
  const call = vi.fn().mockResolvedValue({ ...q, ask: q.ask + 0.00002 });
  const demo = new Demo(s, { call });
  demo.armed = true;
  await demo.observe(
    q,
    q.at,
    review(s, q, initial(), q.at, begin(s), "MT5", true),
  );
  expect(call.mock.calls).toEqual([["snapshot"]]);
  expect(demo.armed).toBe(false);
  expect(s.get("intent", null)).toBeNull();
});
it("blocks further entries on missing managed protection", async () => {
  const s = db(),
    q = snap();
  s.set("binding", identity());
  s.set("managed", {
    id: 1,
    side: 1,
    entry: q.ask,
    stop: 1,
    target: 2,
    volume: 0.1,
  });
  Object.assign(q.demo, {
    owned: 1,
    positions: 1,
    tag: 1,
    side: 1,
    entry: q.ask,
    stop: 0,
    target: 2,
    volume: 0.1,
  });
  const demo = new Demo(s, { call: vi.fn() });
  await demo.observe(q, q.at);
  expect(s.get("control", "")).toBe("paused");
  expect(s.recent("alert")).toHaveLength(1);
});
it.each([1, -1])(
  "monitors and evaluates paper outcome %i and pauses before re-entry",
  async (sign) => {
    cfg.mode = "paper";
    const s = db(),
      q = snap(),
      r = new Runtime(s, () => {});
    await r.process(q, begin(s), q.at);
    const p = s.get("paper", initial()).position!;
    expect(p).toBeTruthy();
    expect(s.get("paperMonitor", null)).toBeTruthy();
    q.at += 1000;
    q.bid = sign === 1 ? p.target : p.stop;
    q.ask = q.bid + 0.0001;
    await r.process(q, begin(s), q.at);
    expect(s.get("control", "")).toBe("paused");
    expect(s.get("paper", initial()).position).toBeNull();
    expect(Math.sign(s.get("postTrade", { pnl: 0 }).pnl)).toBe(sign);
    expect(experience(s, "tren")).toHaveLength(1);
    await r.process(q, begin(s), q.at);
    expect(s.get("paper", initial()).position).toBeNull();
  },
);

import { move } from "../src/lifecycle.js";
import { step, tighter } from "../src/engine.js";
it("blocks illegal transitions, duplicate H1 and a stale approval after stop", async () => {
  const s = db(),
    q = snap(),
    runtime = new Runtime(s, () => {});
  expect(() => move(s, "ENTRY_PENDING", "illegal")).toThrow();
  expect(() => move(s, "ENTRY_SUBMITTED", "illegal")).toThrow();
  move(s, "RECOVERING", "recheck");
  await runtime.process(q, begin(s), q.at);
  await runtime.process(q, begin(s), q.at);
  expect(s.recent("trading-plan")).toHaveLength(1);
  runtime.control("stop");
  await expect(runtime.authorize("start-demo", "replay")).rejects.toThrow();
  expect(runtime.armed).toBe(false);
  expect(() => runtime.select("paper")).toThrow();
});
it("opens short on reflected closed candles and settles at ask", async () => {
  const s = db(),
    q = illustration(),
    runtime = new Runtime(s, () => {});
  for (const key of frames)
    for (const b of q.frames[key]) {
      const [, o, h, l, c] = b;
      b.splice(1, 4, 2.2 - o, 2.2 - l, 2.2 - h, 2.2 - c);
    }
  q.bid = 1.0977;
  q.ask = 1.0978;
  runtime.select("paper");
  await runtime.process(q, begin(s), q.at);
  const p = s.get("paper", initial()).position!;
  expect(p?.side).toBe(-1);
  q.at += 1000;
  q.ask = p.target;
  q.bid = q.ask - 0.0001;
  await runtime.process(q, begin(s), q.at);
  expect(s.get("postTrade", { pnl: 0 }).pnl).toBeGreaterThan(0);
  expect(s.get("lifecycle", { state: "" }).state).toBe("COOLDOWN");
});
it("never widens stops and honors freeze distance and time exit", () => {
  const q = snap(),
    a = initial();
  const p = {
    side: 1,
    entry: 1.1,
    stop: 1.099,
    target: 1.104,
    initial: 0.001,
    volume: 0.1,
    mfe: 0,
    mae: 0,
    opened: q.at - 86400000,
    policy: "time" as const,
  };
  expect(tighter(p, q, "breakEven")).toBeCloseTo(1.1, 5);
  expect(tighter(p, q, "trailing")).toBeCloseTo(1.1012, 5);
  expect(tighter({ ...p, stop: 1.102 }, q, "trailing")).toBeUndefined();
  expect(tighter(p, { ...q, distance: 0.01 }, "trailing")).toBeUndefined();
  a.position = p;
  expect(step(a, q, q.at, false).reason).toBe("time");
});
it("keeps partial and uncertain fills locked across restart and waits for actual deals", async () => {
  const s = db(),
    q = snap();
  vi.spyOn(Date, "now").mockReturnValue(q.at);
  const call = vi
    .fn()
    .mockResolvedValueOnce(q)
    .mockRejectedValueOnce(Error("timeout"));
  const d = new Demo(s, { call }),
    reviewed = review(s, q, initial(), q.at, begin(s), "MT5", true);
  d.authorize(q.at - 1);
  await d.observe(q, q.at, reviewed);
  expect(call).not.toHaveBeenCalled();
  d.armed = true;
  await expect(d.observe(q, q.at, reviewed)).rejects.toThrow();
  const intent = s.get("intent", {
    id: 0,
    volume: 0,
    stop: 0,
    target: 0,
    side: 0,
    entry: 0,
  });
  const runtime = new Runtime(s, () => {});
  expect(runtime.armed).toBe(false);
  Object.assign(q.demo, {
    ...intent,
    positions: 1,
    owned: 1,
    tag: intent.id,
    volume: intent.volume / 2,
  });
  await runtime.demo.observe(q, q.at, reviewed);
  expect(s.get("intent", null)).toBeTruthy();
  q.demo.volume = intent.volume;
  await runtime.demo.observe(q, q.at);
  expect(s.get("managed", null)).toBeTruthy();
  q.demo.positions = 0;
  await runtime.demo.observe(q, q.at);
  expect(s.get("managed", null)).toBeTruthy();
  Object.assign(q.demo, {
    exitTag: intent.id,
    exitAt: q.at,
    exitPnl: -1,
    exitReason: 4,
    exitPrice: intent.stop,
    exitDeal: 44,
  });
  await runtime.demo.observe(q, q.at);
  expect(s.get("managed", null)).toBeNull();
  expect(call).toHaveBeenCalledTimes(2);
});
