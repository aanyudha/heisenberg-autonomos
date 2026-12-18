// Section 60 regression tests. Synthetic only: mocked bridge, in-memory store,
// no MT5 terminal, no orders. See docs/section60-root-cause.md.
import { it, expect, vi, afterEach, describe } from "vitest";
import { Store } from "../src/store.js";
import { Runtime } from "../src/runtime.js";
import { cfg } from "../src/config.js";
import { mt5Health, type HealthMemory } from "../src/health.js";
import { visual, verifiedClock, analyse, inspect } from "../src/analysis.js";
import { frames, minutes } from "../src/template.js";
import {
  isFuture,
  isStale,
  FUTURE_SKEW_MS,
  COMPONENT_MAX_AGE_MS,
} from "../src/time.js";
import { snap, later } from "./feed-fixture.js";

const stores: Store[] = [];
function fresh() {
  const s = new Store(":memory:");
  stores.push(s);
  return s;
}
afterEach(() => {
  for (const s of stores.splice(0))
    try {
      s.db.close();
    } catch {}
  vi.restoreAllMocks();
});

// The observed live clock: broker wall time is UTC+7200 s.
function plus7200(lagMs = 824) {
  const q = snap();
  const offsetSeconds = 7200,
    shift = offsetSeconds * 1000,
    now = q.at + lagMs;
  const c = q.inspection.clock!;
  c.offsetSeconds = offsetSeconds;
  c.rawAt = q.at + shift;
  c.rawSeconds = Math.floor(c.rawAt / 1000);
  c.checkedAt = now;
  c.tickAgeMs = lagMs;
  (c as Record<string, unknown>).rawAgeMs = now - c.rawAt;
  c.sample = {
    gmt: Math.floor(now / 1000),
    trade: Math.floor(now / 1000) + offsetSeconds,
    current: Math.floor(now / 1000) + offsetSeconds,
  };
  return { q, now };
}

describe("M3 canonical timestamps", () => {
  it("accepts the observed +7200 s offset once and keeps stale and future blocked", () => {
    const { q, now } = plus7200(824);
    expect((q.inspection.clock as unknown as { rawAgeMs: number }).rawAgeMs).toBe(
      824 - 7200 * 1000,
    );
    expect(verifiedClock(q, now)).toBe(true);
    // Raw broker wall time is never compared to local time.
    expect(isStale(q.inspection.clock!.rawAt, now, 10000)).toBe(false);
    expect(isFuture(q.inspection.clock!.rawAt, now)).toBe(true);
    // Bounded lead: Windows trailing the broker by < 1 s is skew.
    const lead = plus7200(-400);
    expect(verifiedClock(lead.q, lead.now)).toBe(true);
    const ahead = plus7200(-(FUTURE_SKEW_MS + 200));
    expect(verifiedClock(ahead.q, ahead.now)).toBe(false);
    const old = plus7200(10001);
    expect(verifiedClock(old.q, old.now)).toBe(false);
  });
  it("uses one boundary helper", () => {
    expect(isFuture(1000 + FUTURE_SKEW_MS, 1000)).toBe(false);
    expect(isFuture(1001 + FUTURE_SKEW_MS, 1000)).toBe(true);
    expect(isStale(0, 10000, 10000)).toBe(false);
    expect(isStale(0, 10001, 10000)).toBe(true);
  });
});

describe("M5 chart viewport", () => {
  const prepare = () => {
    const q = snap();
    const views = frames.map((k) => analyse(k, q.frames[k]));
    return { q, views };
  };
  it("accepts the forming bar after a session gap and rejects a scrolled or future viewport", () => {
    const { q, views } = prepare();
    expect(visual(q, views, true)).toEqual([]);
    const h1 = views.find((v) => v.key === "H1")!,
      ms = minutes.H1 * 60000,
      e = q.inspection.charts!.H1 as Record<string, unknown>;
    const at = (visibleAt: number) => {
      e.visibleAt = visibleAt;
      e.capturedAt = q.at - 1000;
      return visual(q, views, true);
    };
    expect(at(h1.at + ms)).toEqual([]);
    // Monday after a weekend: the forming bar opens later than closed + period.
    const gap = h1.at + 3 * ms;
    if (gap <= q.at) expect(at(gap)).toEqual([]);
    expect(at(h1.at)).toEqual(["H1"]); // closed bar at the right edge: scrolled
    expect(at(h1.at - ms)).toEqual(["H1"]); // older bar
    expect(at(q.at + FUTURE_SKEW_MS + ms)).toEqual(["H1"]); // ahead of the tick
    e.visibleAt = h1.at + ms;
    e.capturedAt = q.at - ms - 300001; // older than one bar plus margin
    expect(visual(q, views, true)).toEqual(["H1"]);
  });
  it("judges capture time against the poll check time, not the older tick", () => {
    // Live HAObserver reply 2026-12-19: tick 3.5 s old, every frame captured
    // at TimeGMT of the same poll. This was reported as a conflict on all frames.
    const { q, views } = prepare();
    const checkedAt = q.at + 3500;
    q.inspection.clock = { ...(q.inspection.clock ?? {}), checkedAt } as never;
    for (const v of views) {
      const e = q.inspection.charts![v.key] as Record<string, unknown>;
      e.visibleAt = v.at + minutes[v.key] * 60000;
      e.capturedAt = checkedAt - 500;
    }
    expect(visual(q, views, true)).toEqual([]);
    const h1 = q.inspection.charts!.H1 as Record<string, unknown>;
    h1.capturedAt = checkedAt + FUTURE_SKEW_MS + 1; // ahead of the local check
    expect(visual(q, views, true)).toEqual(["H1"]);
  });
});

describe("M2 unified MT5 health", () => {
  const base = (now: number) => ({
    inspection: {
      terminal: true,
      connected: true,
      identity: true,
      classification: "demo",
      symbol: "EURUSD",
      session: true,
      trading: false,
      observedAt: now - 1000,
      clock: {
        status: "CURRENT",
        offsetSeconds: 7200,
        at: now - 824,
        checkedAt: now - 1000,
        tickAgeMs: 824,
        rawAgeMs: 824 - 7200000,
        sample: { gmt: Math.floor((now - 1000) / 1000), trade: 0, current: 0 },
      },
      charts: Object.fromEntries(
        frames.map((k) => [
          k,
          {
            at: now - 3600000,
            status: "verified",
            visibleAt: now - 60000,
            capturedAt: now - 2000,
            viewport: "verified",
          },
        ]),
      ),
    },
    feed: {
      last: {
        at: now - 900,
        reasons: [] as string[],
        heartbeatAt: now - 1000,
        tickAt: now - 824,
      },
      lastVerified: now - 900,
    },
    clockRecovery: null,
    control: "running",
    frames,
    now,
  });
  it("keeps observation healthy when only trading permission is off", () => {
    const now = 1797614795000;
    const h = mt5Health(base(now));
    for (const k of [
      "brokerAuthentication",
      "terminalConnectivity",
      "ipcHeartbeat",
      "tickFreshness",
      "observerHeartbeat",
      "chartEvidence",
      "clockSynchronization",
      "accountVerification",
    ] as const)
      expect(h.components[k].state, k).toBe("ok");
    expect(h.components.tradingEligibility).toMatchObject({
      state: "blocked",
      reason: "TRADING_PERMISSION",
    });
    expect(h.overall).toBe("ok");
    expect(h.tradingEligible).toBe(false);
    expect(h.components.tickFreshness.detail).toMatchObject({
      offsetSeconds: 7200,
      tickAgeMs: 824,
    });
  });
  it("does not let an IPC failure clear broker, terminal or account", () => {
    const now = 1797614795000,
      input = base(now);
    input.feed.last.reasons = ["IPC_FAILURE"];
    const h = mt5Health(input);
    expect(h.components.ipcHeartbeat).toMatchObject({
      state: "failed",
      reason: "IPC_FAILURE",
    });
    expect(h.components.brokerAuthentication.state).toBe("ok");
    expect(h.components.terminalConnectivity.state).toBe("ok");
    expect(h.components.accountVerification.state).toBe("ok");
    expect(h.overall).toBe("failed");
  });
  it("names a disconnected broker correctly and remembers the last success", () => {
    const now = 1797614795000,
      memory: HealthMemory = {};
    mt5Health(base(now), memory);
    expect(memory.brokerAuthentication).toBe(now - 1000);
    const later = base(now + 5000);
    later.inspection.connected = false;
    later.feed.last.reasons = ["NOT_CONNECTED"];
    const h = mt5Health(later, memory);
    expect(h.components.brokerAuthentication).toMatchObject({
      state: "failed",
      reason: "NOT_CONNECTED",
      lastOk: now - 1000,
    });
    later.feed.last.reasons = [];
    expect(
      mt5Health(later, memory).components.brokerAuthentication.reason,
    ).toBe("NOT_CONNECTED");
  });
  it("ages old healthy evidence to stale instead of connected", () => {
    const now = 1797614795000,
      input = base(now);
    const h = mt5Health({ ...input, now: now + COMPONENT_MAX_AGE_MS + 1000 });
    expect(h.components.brokerAuthentication).toMatchObject({
      state: "stale",
      reason: "EVIDENCE_EXPIRED",
    });
    expect(h.components.tickFreshness.state).toBe("stale");
    expect(h.overall).not.toBe("ok");
  });
  it("reports an unverified viewport from the legacy service without failing", () => {
    const now = 1797614795000,
      input = base(now);
    for (const k of frames) {
      const e = input.inspection.charts[k] as Record<string, unknown>;
      delete e.visibleAt;
      delete e.capturedAt;
      e.viewport = "unverified";
    }
    const h = mt5Health(input);
    expect(h.components.chartEvidence).toMatchObject({
      state: "stale",
      reason: "CHART_VIEWPORT_UNVERIFIED",
    });
    expect(h.components.brokerAuthentication.state).toBe("ok");
  });
});

describe("RC1/RC3 runtime", () => {
  it("observes with trading permission off and blocks only demo execution", async () => {
    const s = fresh(),
      r = new Runtime(s, () => {});
    const oldMt5 = cfg.mt5,
      oldMode = cfg.mode;
    const q = snap();
    q.inspection.trading = false;
    s.set("maintenance", new Date(q.at).toISOString().slice(0, 10));
    vi.spyOn(Date, "now").mockReturnValue(q.at);
    try {
      cfg.mt5 = true;
      cfg.mode = "demo";
      // Inspection itself no longer treats permission as an evidence error.
      expect(inspect(q, q.at, false, true)).not.toContain(
        "Izin transaksi demo tidak tersedia",
      );
      vi.spyOn(r.bridge, "call")
        .mockResolvedValueOnce(q)
        .mockResolvedValueOnce(later(q));
      await r.poll();
      clearTimeout(r.timer);
      vi.spyOn(Date, "now").mockReturnValue(q.at + 1000);
      await r.poll();
      clearTimeout(r.timer);
      const failure = s.get<{ reason: string } | null>("failure", null);
      expect(failure?.reason ?? null).not.toBe("UNKNOWN");
      expect(failure?.reason ?? null).not.toBe("TRADING_PERMISSION");
      const analysis = s.get<{
        execution: { blocks: string[] };
        validation: { approved: boolean };
      } | null>("analysis", null);
      expect(analysis).not.toBeNull();
      expect(analysis!.execution.blocks).toContain("tradingPermission");
      expect(r.ready()).toBe(false);
    } finally {
      cfg.mt5 = oldMt5;
      cfg.mode = oldMode;
      r.stop();
    }
  });
  it("keeps healthy connection fields when a later poll fails with IPC_FAILURE", async () => {
    const s = fresh(),
      r = new Runtime(s, () => {});
    const old = cfg.mt5;
    const q = snap();
    s.set("maintenance", new Date(q.at).toISOString().slice(0, 10));
    vi.spyOn(Date, "now").mockReturnValue(q.at);
    try {
      cfg.mt5 = true;
      vi.spyOn(r.bridge, "call")
        .mockResolvedValueOnce(q)
        .mockRejectedValueOnce(Error("IPC_FAILURE"));
      await r.poll();
      clearTimeout(r.timer);
      vi.spyOn(Date, "now").mockReturnValue(q.at + 1000);
      await r.poll();
      clearTimeout(r.timer);
      expect(s.get("inspection", null)).toMatchObject({
        terminal: true,
        connected: true,
        identity: true,
        reason: "IPC_FAILURE",
      });
    } finally {
      cfg.mt5 = old;
      r.stop();
    }
  });
});

describe("M4/M7 Mermaid compatibility and research separation", () => {
  const libraries = { python: "3.14.3", sklearn: "1.8.0", numpy: "2.3.5" };
  async function setup(s: Store, body?: string) {
    const { mkdirSync, writeFileSync } = await import("node:fs");
    const { createHash, randomUUID } = await import("node:crypto");
    const { ml } = await import("../src/config.js");
    const { workspace } = await import("../src/mermaid.js");
    const id = randomUUID();
    const blob =
      body ??
      JSON.stringify({
        source: "observed",
        workspace,
        schema: 1,
        versions: libraries,
        lineage: "data",
        features: ["H1.ema_gap"],
      });
    mkdirSync(ml.models, { recursive: true });
    writeFileSync(ml.models + "/" + id + ".json", blob);
    const hash = createHash("sha256").update(blob).digest("hex");
    s.set("ml:health", { python: "3.14.3", libraries, heartbeat: true, integrity: true });
    s.set("ml:observed", {
      cursor: 2400,
      integrity: true,
      info: { workspace, ready: true, usable: 3176, missing: [], hash: "data" },
      versions: [
        { id, hash, data: "data", at: 1, checked: 2, automatic: true, info: { workspace, clock: "terminal session projection" } },
      ],
    });
    return { id, workspace };
  }
  it("treats TRADING_MODE=demo as operational and reports manifest values", async () => {
    const { ml } = await import("../src/config.js");
    const { summary } = await import("../src/mermaid.js");
    const s = fresh(),
      oldEnabled = ml.enabled,
      oldMode = cfg.mode;
    try {
      ml.enabled = true;
      cfg.mode = "demo";
      const { id, workspace } = await setup(s);
      const m = summary(s, "observed");
      expect(m.status).not.toBe("WORKSPACE_INCOMPATIBLE");
      expect(m.compatibility.compatible).toBe(true);
      expect(m.compatibility.mismatches.filter((x) => x.blocking)).toEqual([]);
      expect(m.compatibility.operational.mode).toBe("demo");
      expect(m.compatibility.fingerprint.value).toBe(workspace);
      expect(m.compatibility.models.latest).toMatchObject({
        id,
        manifest: { exists: true, hashMatches: true, schema: 1, versions: libraries },
      });
      expect(m.blockers.map((b) => b.code)).not.toContain("WORKSPACE_INCOMPATIBLE");
      // No approved model: production predictions stay off; the candidate is research only.
      expect(m.productionPredictionReady).toBe(false);
      expect(m.active).toBeUndefined();
    } finally {
      ml.enabled = oldEnabled;
      cfg.mode = oldMode;
    }
  });
  it("blocks a candidate whose file, hash or Python environment differs", async () => {
    const { ml } = await import("../src/config.js");
    const { summary, workspace } = await import("../src/mermaid.js");
    const s = fresh(),
      old = ml.enabled;
    try {
      ml.enabled = true;
      await setup(
        s,
        JSON.stringify({ source: "observed", workspace, schema: 1, versions: { ...libraries, numpy: "2.0.0" } }),
      );
      const m = summary(s, "observed");
      const bad = m.compatibility.mismatches.find((x) => x.field === "latest.manifest.python");
      expect(bad).toMatchObject({ blocking: true, expected: libraries });
      expect(m.compatibility.compatible).toBe(false);
      expect(m.blockers.some((b) => b.code === "MODEL_INCOMPATIBLE" && b.message.includes("numpy"))).toBe(true);
      // A tampered file fails integrity, and the stored model is not modified.
      const st = s.get<{ versions: { id: string; hash: string }[] }>("ml:observed", { versions: [] });
      st.versions[0].hash = "0".repeat(64);
      s.set("ml:observed", st);
      const tampered = summary(s, "observed");
      expect(tampered.compatibility.mismatches.some((x) => x.field === "latest.integrity" && x.blocking)).toBe(true);
    } finally {
      ml.enabled = old;
    }
  });
  it("counts candidate research and approved predictions separately", async () => {
    const { Mermaid } = await import("../src/mermaid.js");
    const s = fresh();
    const { id } = await setup(s);
    const engine = new Mermaid(s);
    type St = Parameters<typeof engine.reconcile>[1];
    type Rp = Parameters<typeof engine.reconcile>[2];
    const st = s.get<St>("ml:observed", null!);
    s.set("ml:synthetic", st);
    const prediction = (at: number) =>
      ({
        health: { python: "3.14.3", libraries, heartbeat: true, integrity: true },
        prediction: { at, next: at + 3600000, cost: 1.5, rsi: 55, drift: false, votes: [1, 1, 0], action: 1, trend: 1 },
        outcomes: [],
      }) as unknown as Rp;
    engine.reconcile("synthetic", st, prediction(3600000));
    expect(s.get("ml:research:synthetic", null)).toEqual({ predictions: 1, outcomes: 0 });
    expect(s.get("ml:counts:synthetic", null)).toEqual({ predictions: 0, outcomes: 0 });
    const latest = s.get<{ stage: string; research: boolean; model: string; message: string }>("ml:latest:synthetic", null!);
    expect(latest).toMatchObject({ stage: "candidate", research: true, model: id });
    expect(latest.message).toMatch(/^Candidate research only/);
    // Manual promotion (simulated in state) makes later predictions approved.
    const promoted = { ...st, active: id };
    engine.reconcile("synthetic", promoted, {
      ...prediction(7200000),
      outcomes: [[3600000, 3]],
    } as unknown as Rp);
    expect(s.get("ml:research:synthetic", null)).toEqual({ predictions: 1, outcomes: 1 });
    expect(s.get("ml:counts:synthetic", null)).toEqual({ predictions: 1, outcomes: 0 });
    expect(s.get("ml:latest:synthetic", null)).toMatchObject({ stage: "approved", research: false });
    // The reported tallies are derived from the stored rows by stage.
    const { summary } = await import("../src/mermaid.js");
    const m = summary(s, "synthetic");
    expect(m.counts).toEqual({ predictions: 1, outcomes: 0 });
    expect(m.researchCounts).toEqual({ predictions: 1, outcomes: 1 });
  });
  it("scores triple-barrier decisions by their own trade, only once it closed", async () => {
    const { Mermaid } = await import("../src/mermaid.js");
    const s = fresh();
    const { id } = await setup(s);
    const engine = new Mermaid(s);
    type St = Parameters<typeof engine.reconcile>[1];
    type Rp = Parameters<typeof engine.reconcile>[2];
    const st = s.get<St>("ml:observed", null!);
    const at = 3600000;
    const reply = (outcomes: number[][], action = -1) =>
      ({
        health: { python: "3.14.3", libraries, heartbeat: true, integrity: true },
        prediction: { at, next: at + 6 * 3600000, cost: 1.5, rsi: 45, drift: false, votes: [-1, -1, 0], action, trend: -1, label: "triple-barrier net" },
        outcomes,
      }) as unknown as Rp;
    engine.reconcile("synthetic", st, reply([]));
    const message = s.get<{ message: string }>("ml:latest:synthetic", null!).message;
    expect(message).toMatch(/trade simulasi SL 1,5 ATR, TP 2R/);
    // Next H1 closed, the six-bar trade not yet: still pending.
    engine.reconcile("synthetic", st, { ...reply([[at, -4]]), prediction: undefined } as Rp);
    expect(s.get("ml:research:synthetic", null)).toEqual({ predictions: 1, outcomes: 0 });
    // Trade closed: SELL net (index 2) is used, never the H1 move minus cost.
    engine.reconcile("synthetic", st, { ...reply([[at, -4, 7.25, -9.5]]), prediction: undefined } as Rp);
    expect(s.get("ml:research:synthetic", null)).toEqual({ predictions: 1, outcomes: 1 });
    expect(s.get("ml:latest:synthetic", null)).toMatchObject({ pips: 7.25, move: -4 });
    void id;
  });
});
