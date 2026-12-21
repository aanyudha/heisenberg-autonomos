import { it, expect } from "vitest";
import {
  runState,
  doing,
  conditions,
  estimate,
  protection,
  checklist,
} from "../web/status.js";
import { conditionLines } from "../web/conditions.js";
import { today } from "../src/overview.js";
import type { AppState } from "../web/types.js";
import { align, alignedSignal, analyse, candidate } from "../src/analysis.js";
import { initial } from "../src/engine.js";
import { frames } from "../src/template.js";
import { risk } from "../src/config.js";
import { Store } from "../src/store.js";
import { Runtime } from "../src/runtime.js";
import { snap } from "./feed-fixture.js";

const q = snap();
const views = frames.map((k) => analyse(k, q.frames[k]));
const base = (over: Record<string, unknown> = {}, auto = {}) =>
  ({
    control: "running",
    mode: "observer",
    connected: true,
    armed: false,
    risk,
    demo: { positions: 0, pending: 0 },
    paper: { position: null },
    market: { at: q.at, bid: q.bid, ask: q.ask, closes: [] },
    workspace: { analysis: { views, conflicts: [] } },
    autonomy: {
      state: { state: "WAITING" },
      session: null,
      prepared: null,
      managed: null,
      signal: { source: "trend" },
      plan: { plan: { order: null }, execution: { blocks: [], costFloor: 9 } },
      timeline: [],
      ...auto,
    },
    ...over,
  }) as unknown as AppState;
const session = { since: 1 };

it("shows running from the owner session, not the flickering mode", () => {
  expect(runState(base())).toBe("stopped");
  expect(runState(base({}, { session }))).toBe("running");
  expect(runState(base({ mode: "demo", armed: true }, { session }))).toBe(
    "running",
  );
  expect(runState(base({ mode: "paper" }))).toBe("paper");
  expect(runState(base({ control: "paused" }, { session }))).toBe("paused");
  expect(runState(base({ control: "stopped" }, { session }))).toBe("emergency");
  // A disconnected page must never keep claiming that trading runs.
  expect(runState(base({ offline: true }, { session }))).toBe("unknown");
});
it("explains the current activity", () => {
  const next = views.find((v) => v.key === "H1")!.at + 7200000;
  expect(doing(base(), next - 1000)).toBe("waitH1");
  expect(doing(base(), next + 1000)).toBe("checkH1");
  expect(doing(base({ connected: false }), 0)).toBe("data");
  expect(doing(base({ demo: { positions: 1, pending: 0 } }), 0)).toBe(
    "exposure",
  );
  const managed = { id: 7, at: 1 };
  expect(doing(base({ demo: null }, { managed }), 0)).toBe("awaitPosition");
  expect(doing(base({ demo: { positions: 1, tag: 7 } }, { managed }), 0)).toBe(
    "position",
  );
});
it("matches the strategy conditions for every combination", () => {
  for (const d of [-1, 0, 1])
    for (const m of [-1, 0, 1])
      for (const r1 of [40, 50, 60])
        for (const r2 of [40, 50, 60])
          for (const x1 of [false, true])
            for (const x2 of [false, true]) {
              const a = { direction: d, rsi: r1, exhaustion: x1 },
                b = { direction: m, rsi: r2, exhaustion: x2 };
              expect(conditions(a, b).every((c) => c.ok)).toBe(
                alignedSignal(a, b) !== 0,
              );
            }
});
it("estimates the same SL and TP as the trend strategy", () => {
  const al = align(views);
  for (const side of [1, -1]) {
    const setup = { ...al.setup, direction: side };
    const order = candidate(
      { ...q, costFloor: 9 },
      initial(),
      { ...al, setup, side, eligible: true },
      [],
      false,
    ).order!;
    const e = estimate(setup, al.timing, q.bid, q.ask, 9, risk.rr)!;
    expect(e.stop).toBeCloseTo(order.stop, 5);
    expect(e.target).toBeCloseTo(order.target, 5);
    expect(e.fits).toBe(order.realistic);
  }
});
it("shows why a SELL near H1 support is refused", () => {
  // Live case 2026-12-21 10:00 WIB: 16 pips of room, 29 needed.
  const e = estimate(
    {
      direction: -1,
      rsi: 42,
      exhaustion: false,
      atr: 0.00131,
      support: 1.06635,
      resistance: 1.07457,
    },
    {
      direction: -1,
      rsi: 46,
      exhaustion: false,
      atr: 0.00045,
      support: 1.0665,
      resistance: 1.06915,
    },
    1.06796,
    1.068,
    9,
    2,
  )!;
  expect(e.room).toBeCloseTo(16.1, 1);
  expect(e.target).toBeCloseTo(1.06506, 4);
  expect(e.fits).toBe(false);
});
it("reads a position's SL and TP from MT5 and flags missing ones", () => {
  const managed = { id: 7, at: 1 };
  const demo = { positions: 1, tag: 7, side: -1, entry: 1.1, stop: 1.102 };
  expect(
    protection(base({ demo: { ...demo, target: 1.096 } }, { managed })),
  ).toMatchObject({ kind: "position", stop: 1.102, missing: false });
  expect(
    protection(base({ demo: { ...demo, target: 0 } }, { managed })),
  ).toMatchObject({ missing: true });
  // Another position must never be presented as this one's protection.
  expect(
    protection(base({ demo: { ...demo, tag: 8, target: 1 } }, { managed })),
  ).toBeNull();
  expect(protection(base({ connected: false }))).toBeNull();
});
it("keeps the last H1 decision when quote gaps fill the timeline", () => {
  const s = new Store(":memory:"),
    r = new Runtime(s, () => {});
  expect(r.panel().decided).toBeNull();
  s.log("lifecycle", { state: "ENTRY_BLOCKED", reason: "structure" });
  for (let i = 0; i < 20; i++)
    s.log("lifecycle", { state: "WAITING", reason: "duplicate" });
  expect(r.panel().decided).toMatchObject({
    state: "ENTRY_BLOCKED",
    reason: "structure",
  });
});

it("always lists six conditions and marks room unknown without a trend", () => {
  const flat = views.map((v) => ({ ...v, direction: 0 }));
  const c = checklist(
    base({ workspace: { analysis: { views: flat, conflicts: [] } } }),
  )!;
  expect(c.items).toHaveLength(6);
  expect(c.items.at(-1)).toEqual({ key: "room", ok: null });
  expect(c.items.map((x) => x.ok).slice(0, 4)).toEqual([
    false,
    null,
    null,
    null,
  ]);
  expect(checklist(base())!.items.at(-1)!.ok).not.toBeNull();
  expect(checklist(base({ connected: false }))).toBeNull();
});
it("summarizes today's H1 verdicts, orders and result", () => {
  const s = new Store(":memory:");
  const noon = new Date();
  noon.setHours(12, 0, 0, 0);
  const at = (h: number, m = 0) => noon.getTime() + (h * 60 + m) * 60000;
  const log = (when: number, kind: string, body: unknown) =>
    s.db
      .prepare("INSERT INTO events(at,kind,body) VALUES(?,?,?)")
      .run(when, kind, JSON.stringify(body));
  const plan = (mode: string, reason: string | null, order = true) => ({
    mode,
    plan: {
      side: -1,
      order: order ? { entry: 1.068, target: 1.0651, barrier: 1.0664 } : null,
    },
    validation: { approved: !reason, reason },
  });
  expect(today(s, at(3))).toMatchObject({
    decisions: [],
    opened: 0,
    pnl: null,
  });
  log(at(-14), "trading-plan", plan("demo", "structure")); // yesterday
  log(at(-2), "trading-plan", plan("demo", "structure"));
  log(at(-2, 7), "trading-plan", plan("observer", null)); // after a restart
  log(at(-1), "trading-plan", plan("observer", "WAIT", false));
  log(at(-1, 5), "trading-plan", plan("demo", null));
  log(at(0), "trading-plan", plan("paper", null));
  log(at(-1, 5), "demo-intent", { id: 1, source: "quant" });
  log(at(-1, 6), "demo-verified", { id: 1 });
  log(at(0), "demo-intent", { id: 2, source: "technical" });
  log(at(0), "demo-verified", { id: 2 });
  log(at(1), "demo-close", { id: 1, pnl: -12.5 });
  const d = today(s, at(3));
  expect(d.decisions).toEqual([
    {
      close: at(-2),
      mode: "demo",
      side: -1,
      signal: true,
      approved: false,
      reason: "structure",
      entry: 1.068,
      target: 1.0651,
      barrier: 1.0664,
    },
    expect.objectContaining({ close: at(-1), mode: "demo", approved: true }),
  ]);
  expect(d).toMatchObject({ opened: 1, closed: 1, pnl: -12.5 });
});

it("explains an unclear H1 trend instead of naming a direction", () => {
  // Live case 2026-12-21 17:44 WIB: averages point down, price is above.
  const now = views.map((v) =>
    v.key === "H1"
      ? { ...v, direction: 0, rsi: 51.8, fast: 1.06871, slow: 1.0697 }
      : v.key === "M15"
        ? { ...v, direction: 1, rsi: 64.2 }
        : v,
  );
  const state = base({
    workspace: { analysis: { views: now, conflicts: [] } },
  });
  const en = conditionLines(state, true)!;
  expect(en[0]).toMatchObject({ ok: false, title: "H1 trend: unclear" });
  expect(en[0].note).toContain("neither BUY nor SELL");
  expect(en[1].title).toBe("M15 agrees with H1: M15 up, H1 unclear");
  expect(en.map((x) => x.title + x.note).join()).not.toMatch(/trend: down/);
  const id = conditionLines(state, false)!;
  expect(id[0].title).toBe("Tren H1: belum jelas");
  expect(id[5].title).toBe("Ruang ke TP: belum bisa dihitung");
  expect(conditionLines(base({ connected: false }), true)).toBeNull();
});
