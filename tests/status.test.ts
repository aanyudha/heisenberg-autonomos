import { it, expect } from "vitest";
import {
  runState,
  doing,
  conditions,
  estimate,
  protection,
} from "../web/status.js";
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
