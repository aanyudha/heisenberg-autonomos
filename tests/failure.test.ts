import { it, expect, vi, afterEach } from "vitest";
import { Store } from "../src/store.js";
import { Runtime } from "../src/runtime.js";
import { classify } from "../src/failure.js";
import { cfg } from "../src/config.js";
import { illustration } from "../src/illustration.js";
import { analyse } from "../src/analysis.js";
import { frames } from "../src/template.js";

it("classifies runtime failures into stable kinds with actionable text", () => {
  const cases: [string, string][] = [
    ["NOT_CONNECTED", "broker"],
    ["Unavailable", "broker"],
    ["TERMINAL_REQUIRED", "broker"],
    ["ACCOUNT_CHANGED", "identity"],
    ["IPC_TIMEOUT", "broker"],
    ["NO_TICK", "broker"],
    ["Worker failure. Run npm run doctor.", "broker"],
    ["Python timeout. Check MT5 and run npm run doctor -- --probe.", "broker"],
    ["Invalid quote", "broker"],
    ["Stale feed", "stale"],
    ["INVALID_RATES", "history"],
    ["INSUFFICIENT_DATA", "mermaid"],
    ["Out of order", "timestamp"],
    ["NO_CLOCK", "timestamp"],
    ["FUTURE", "timestamp"],
    ["Sesi tidak tersedia", "session"],
    ["CLOCK_DRIFT", "timestamp"],
    ["TICK_MISMATCH", "timestamp"],
    ["CHART_UNAVAILABLE", "chart"],
    ["Invalid capture", "chart"],
    ["ENOSPC", "storage"],
    ["Set HA_BACKUP_PASSWORD", "storage"],
    ["SIZE_LIMIT", "storage"],
    ["DATA_UNAVAILABLE", "storage"],
    ["", "unknown"],
    ["Something unexpected", "unknown"],
  ];
  for (const [reason, kind] of cases)
    expect(classify(reason).kind, reason).toBe(kind);
  expect(classify("ACCOUNT_CHANGED private-value").reason).toBe(
    "ACCOUNT_CHANGED",
  );
  expect(classify("private-value").reason).toBe("UNKNOWN");
  expect(classify("NOT_CONNECTED").message).toBe(
    classify("IPC_TIMEOUT").message,
  );
  expect(classify("NOT_CONNECTED").message).not.toBe(
    classify("Stale feed").message,
  );
  expect(classify("").message).toBe(
    "Pemeriksaan sistem gagal. Entri diblokir.",
  );
  for (const reason of ["NOT_CONNECTED", "Stale feed", "ENOSPC", ""])
    expect(classify(reason).hint).toContain("doctor");
});

function snap() {
  const q = illustration();
  const offsetSeconds = 20700,
    shift = offsetSeconds * 1000;
  q.inspection.desktop = true;
  q.inspection.clock = {
    status: "CURRENT",
    offsetSeconds,
    rawAt: q.at + shift,
    rawSeconds: Math.floor((q.at + shift) / 1000),
    at: q.at,
    checkedAt: q.at,
    tickAgeMs: 0,
    sample: {
      gmt: q.at / 1000,
      trade: q.at / 1000 + offsetSeconds,
      current: q.at / 1000 + offsetSeconds,
    },
  };
  const rawTimes: Record<string, number[]> = Object.fromEntries(
    frames.map((k) => [k, q.frames[k].map((b) => b[0] + shift)]),
  );
  q.rawTimes = rawTimes;
  q.inspection.charts = Object.fromEntries(
    frames.map((k) => {
      const v = analyse(k, q.frames[k]);
      const rawAt = rawTimes[k].at(-1);
      if (rawAt === undefined) throw Error("Missing fixture candle");
      return [
        k,
        {
          at: v.at,
          rawAt,
          values: [v.close, v.fast, v.slow, v.rsi, v.atr],
          status: "verified",
        },
      ];
    }),
  );
  return q;
}
function later(q: ReturnType<typeof snap>) {
  const next = structuredClone(q);
  next.at += 1000;
  const c = next.inspection.clock!;
  c.at = c.checkedAt = next.at;
  c.rawAt += 1000;
  c.rawSeconds++;
  c.sample.gmt++;
  c.sample.current++;
  c.sample.trade++;
  return next;
}
const stores: Store[] = [];
function fresh() {
  const s = new Store(":memory:");
  stores.push(s);
  return s;
}
afterEach(() => {
  for (const s of stores.splice(0)) {
    try {
      s.db.close();
    } catch {}
  }
  vi.restoreAllMocks();
});

it("records, deduplicates and recovers runtime failures", async () => {
  const s = fresh(),
    r = new Runtime(s, () => {});
  const old = cfg.mt5;
  const q = snap();
  vi.spyOn(Date, "now").mockReturnValue(q.at);
  s.set("maintenance", new Date().toISOString().slice(0, 10));
  try {
    cfg.mt5 = true;
    vi.spyOn(r.bridge, "call")
      .mockRejectedValueOnce(Error("NOT_CONNECTED"))
      .mockRejectedValueOnce(Error("NOT_CONNECTED"))
      .mockResolvedValueOnce(q)
      .mockResolvedValueOnce(later(q));
    await r.poll();
    expect(r.connected).toBe(false);
    expect(s.get("failure", null)).toMatchObject({
      kind: "broker",
      reason: "NOT_CONNECTED",
    });
    expect(s.recent("failure")).toHaveLength(1);
    expect(s.recent("alert")).toHaveLength(1);
    await r.poll();
    expect(s.recent("failure")).toHaveLength(1);
    expect(s.recent("alert")).toHaveLength(1);
    r.bridge.busy = true;
    await r.poll();
    expect(s.get("failure", null)).toBeTruthy();
    r.bridge.busy = false;
    await r.poll();
    clearTimeout(r.timer);
    expect(r.connected).toBe(false);
    expect(r.clock(q, q.at)).toBe(false);
    vi.spyOn(Date, "now").mockReturnValue(q.at + 1000);
    await r.poll();
    expect(r.connected).toBe(true);
    expect(s.get("failure", null)).toBeNull();
    expect(s.recent("failure-recovered")).toHaveLength(1);
    expect(s.recent("failure-recovered")[0].body).toMatchObject({
      kind: "broker",
      reason: "NOT_CONNECTED",
    });
    expect(s.get("analysis", null)).not.toBeNull();
  } finally {
    cfg.mt5 = old;
    r.stop();
  }
});
it("uses only the verified session clock for history", () => {
  const s = fresh(),
    r = new Runtime(s, () => {}),
    q = snap();
  const old = cfg.mt5;
  try {
    cfg.mt5 = true;
    s.set("inspection", q.inspection);
    vi.spyOn(Date, "now").mockReturnValue(q.at);
    expect(() => r.bridge.historyOffset(s)).toThrow("NO_CLOCK");
    r.clock(q, q.at);
    r.clock(later(q), q.at + 1000);
    s.set("inspection", later(q).inspection);
    vi.spyOn(Date, "now").mockReturnValue(q.at + 1000);
    expect(r.bridge.historyOffset(s)).toBe(20700000);
    s.set("inspection", q.inspection);
    vi.spyOn(Date, "now").mockReturnValue(q.at + 10001);
    expect(() => r.bridge.historyOffset(s)).toThrow("NO_CLOCK");
    vi.spyOn(Date, "now").mockReturnValue(q.at);
    s.set("inspection", {
      ...q.inspection,
      clock: { ...q.inspection.clock, offsetSeconds: 0 },
    });
    expect(() => r.bridge.historyOffset(s)).toThrow("NO_CLOCK");
  } finally {
    cfg.mt5 = old;
    r.stop();
  }
});

import {
  failed,
  recordFailures,
  verified,
  retry,
  startup,
  acknowledge,
  reliability,
  open,
} from "../src/incidents.js";
import { causes } from "../src/failure.js";
import {
  notifications,
  describeEvent,
  fixed,
  localTime,
} from "../web/utils.js";
import type { EventRow } from "../web/types.js";
import { streamTransition } from "../web/stream.js";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { root } from "../src/config.js";

it("keeps one entry for paired audit events and repeated polls after acknowledgement", () => {
  const s = fresh(),
    now = Date.now();
  failed(s, "runtime", classify("FUTURE"), now);
  const id = reliability(s).rows[0].id;
  acknowledge(s, now + 1);
  retry(s, "runtime");
  expect(reliability(s).rows[0].status).toBe("RECOVERING");
  failed(s, "runtime", classify("FUTURE"), now + 2);
  const events = s.recent() as EventRow[];
  expect(events).toHaveLength(2);
  const list = notifications(events, now + 1, true, reliability(s).rows);
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({
    id,
    count: 2,
    first: now,
    last: now + 2,
    read: true,
    active: true,
    severity: "danger",
  });
  expect(list[0].text).toMatch(/future/);
  expect(notifications(events, 0, false, reliability(s).rows)[0].text).toMatch(
    /mendahului/,
  );
  expect(s.get("failure", null)).toBeTruthy();
  verified(s, "runtime", now + 3);
  const done = notifications(
    s.recent() as EventRow[],
    now + 1,
    true,
    reliability(s).rows,
  );
  expect(done).toHaveLength(1);
  expect(done[0]).toMatchObject({
    id,
    status: "RESOLVED",
    read: false,
    severity: "success",
    recovered: now + 3,
  });
  failed(s, "runtime", classify("FUTURE"), now + 4);
  expect(reliability(s).rows.filter(open)[0].id).not.toBe(id);
});
it("separates simultaneous causes by module and reason, verifies only the matching incident", () => {
  const s = fresh(),
    t = Date.now();
  recordFailures(
    s,
    "runtime",
    causes(
      Error(
        "Sesi tidak tersedia · Waktu MT5 tidak valid · Harga kedaluwarsa · Grafik MT5 belum terverifikasi",
      ),
      "CLOCK_DRIFT",
    ),
    t,
  );
  failed(s, "history:history-sync", classify("CLOCK_DRIFT"), t);
  failed(s, "maintenance", classify("ENOSPC"), t);
  expect(reliability(s).rows.filter(open)).toHaveLength(6);
  expect(reliability(s).attempts).toBe(1);
  verified(s, "runtime", t + 100, "CLOCK_DRIFT");
  expect(reliability(s).rows.filter(open)).toHaveLength(5);
  expect(
    reliability(s).rows.find((i) => i.source.startsWith("history"))?.status,
  ).toBe("ACTIVE");
  expect(s.get("failure", null)).toBeTruthy();
  verified(s, "runtime", t + 200);
  expect(reliability(s).downtime).toBe(200);
  expect(
    reliability(s)
      .rows.filter(open)
      .map((i) => i.source),
  ).toEqual(["history:history-sync", "maintenance"]);
  expect(s.get("failure", null)).toMatchObject({ reason: "ENOSPC" });
  verified(s, "maintenance", t + 220);
  expect(reliability(s).rows.filter(open)).toHaveLength(1);
  expect(
    new Set(
      s
        .recent("failure-recovered")
        .map((e) => (e.body as { incidentId: string }).incidentId),
    ).size,
  ).toBe(5);
});
it("preserves incident identity through a real SQLite reopen without inferring downtime", () => {
  const dir = mkdtempSync(join(root, "incident-")),
    file = join(dir, "test.db");
  let s = new Store(file);
  try {
    failed(s, "runtime", classify("NOT_CONNECTED"));
    failed(s, "runtime", classify("IPC_TIMEOUT"));
    acknowledge(s);
    retry(s, "runtime");
    const before = reliability(s);
    s.db.close();
    s = new Store(file);
    startup(s);
    expect(reliability(s).rows.map((i) => i.id)).toEqual(
      before.rows.map((i) => i.id),
    );
    expect(
      reliability(s).rows.every((i) => i.acknowledged && i.status === "ACTIVE"),
    ).toBe(true);
    verified(s, "history:history-sync");
    expect(reliability(s).rows.filter(open)).toHaveLength(2);
    verified(s, "runtime");
    expect(reliability(s).downtime).toBeUndefined();
    expect(s.recent("failure")).toHaveLength(2);
  } finally {
    s.db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
it("correlates legacy records and changes language without altering raw owner evidence", () => {
  const events: EventRow[] = [
    {
      id: 1,
      at: 1,
      kind: "failure",
      body: { kind: "broker", reason: "TERMINAL_REQUIRED" },
    },
    {
      id: 2,
      at: 2,
      kind: "alert",
      body: { message: classify("NOT_CONNECTED").message },
    },
    {
      id: 3,
      at: 3,
      kind: "failure",
      body: { kind: "broker", reason: "NOT_CONNECTED" },
    },
    {
      id: 4,
      at: 4,
      kind: "failure-recovered",
      body: { kind: "broker", reason: "TERMINAL_REQUIRED" },
    },
    {
      id: 5,
      at: 5,
      kind: "manual",
      body: { message: "MT5 belum terhubung. Entri dinonaktifkan." },
    },
    {
      id: 6,
      at: 6,
      kind: "alert",
      body: { message: "MT5 belum terhubung. Entri dinonaktifkan." },
    },
  ];
  const before = structuredClone(events);
  const list = notifications(events, 0, true);
  expect(list).toHaveLength(3);
  expect(list.find((i) => i.reason === "TERMINAL_REQUIRED")?.status).toBe(
    "RESOLVED",
  );
  expect(list.find((i) => i.reason === "NOT_CONNECTED")?.status).toBe(
    "HISTORICAL",
  );
  expect(list.every((i) => i.severity !== "danger")).toBe(true);
  expect(describeEvent(events[5], true).text).toContain("disabled");
  expect(describeEvent(events[5], false).text).toContain("dinonaktifkan");
  expect(events).toEqual(before);
});
it("does not clear the emergency latch on read or on successful broker polling", () => {
  const s = fresh(),
    r = new Runtime(s, () => {});
  r.control("stop");
  acknowledge(s);
  verified(s, "runtime");
  expect(s.get("control", "")).toBe("stopped");
  expect(
    reliability(s).rows.find((i) => i.source === "emergency")?.status,
  ).toBe("ACTIVE");
  r.control("reset");
  expect(s.get("control", "")).toBe("paused");
  expect(
    reliability(s).rows.find((i) => i.source === "emergency")?.status,
  ).toBe("RESOLVED");
  const notices = notifications(
    s.recent() as EventRow[],
    0,
    true,
    reliability(s).rows,
  );
  expect(notices).toHaveLength(1);
  expect(notices[0].text).toBe("Emergency stop reset to pause.");
  r.stop();
});
it("groups stream retries independently and formats evidence by locale", () => {
  const loss = streamTransition(undefined, false, 1);
  const retrying = streamTransition(loss, false, 2);
  expect(retrying).toMatchObject({ id: loss?.id, count: 2, source: "stream" });
  expect(streamTransition(retrying, true, 3)).toMatchObject({
    status: "RESOLVED",
    recovered: 3,
  });
  vi.stubGlobal("localStorage", { lang: "en" });
  expect(fixed(1.1, 5)).toBe("1.10000");
  expect(localTime(1704067200000)).toMatch(/UTC|GMT|[A-Z]{3}/);
  vi.stubGlobal("localStorage", { lang: "id" });
  expect(fixed(1.1, 5)).toBe("1,10000");
  vi.unstubAllGlobals();
});

it("retains alternating SDK, worker and terminal causes through an unrelated successful history job", () => {
  const s = fresh();
  for (const input of [
    "IPC_TIMEOUT",
    "Worker failure",
    "TERMINAL_REQUIRED",
    "IPC_TIMEOUT",
  ])
    failed(s, "runtime", classify(input));
  verified(s, "history:history-check");
  expect(reliability(s).rows.map((i) => [i.reason, i.count])).toEqual([
    ["IPC_TIMEOUT", 2],
    ["WORKER_INTERRUPTED", 1],
    ["TERMINAL_REQUIRED", 1],
  ]);
  verified(s, "runtime", Date.now(), "IPC_TIMEOUT");
  expect(reliability(s).rows.filter(open)).toHaveLength(2);
  expect(s.get("failure", null)).toBeTruthy();
});
it("separates chart frames and filters repeated alert pairs out of the notification view", () => {
  const s = fresh();
  failed(s, "charts", {
    ...classify("CHART_UNAVAILABLE"),
    reason: "CHART_CONFLICT_H4",
  });
  failed(s, "charts", {
    ...classify("CHART_UNAVAILABLE"),
    reason: "CHART_CONFLICT_M5",
  });
  verified(s, "charts", Date.now(), "CHART_CONFLICT_H4");
  for (let n = 0; n < 90; n++) s.log("decision", { action: "WAIT" });
  const rows = notifications(
    s.recent(undefined, 80) as EventRow[],
    0,
    true,
    reliability(s).rows,
  );
  expect(rows).toHaveLength(2);
  expect(rows[0].text).toContain("M5");
  expect(rows[0].active).toBe(true);
  expect(rows[1].text).toContain("H4");
  expect(rows[1].active).toBe(false);
});

it("tracks multiple failures from one real poll and keeps them through an interrupted retry", async () => {
  const s = fresh(),
    r = new Runtime(s, () => {}),
    q = snap(),
    old = cfg.mt5;
  const broken = structuredClone(q);
  broken.inspection.session = false;
  broken.inspection.identity = false;
  vi.spyOn(Date, "now").mockReturnValue(q.at);
  s.set("maintenance", new Date().toISOString().slice(0, 10));
  try {
    cfg.mt5 = true;
    vi.spyOn(r.bridge, "call")
      .mockResolvedValueOnce(broken)
      .mockRejectedValueOnce(Error("IPC_TIMEOUT"))
      .mockResolvedValueOnce(q)
      .mockResolvedValueOnce(later(q));
    await r.poll();
    clearTimeout(r.timer);
    const ids = reliability(s).rows.map((i) => i.id);
    expect(reliability(s).rows.map((i) => i.reason)).toEqual(
      expect.arrayContaining(["SESSION", "ACCOUNT_CHANGED"]),
    );
    expect(r.connected).toBe(false);
    acknowledge(s);
    await r.poll();
    clearTimeout(r.timer);
    expect(reliability(s).rows.filter(open)).toHaveLength(3);
    expect(reliability(s).rows.map((i) => i.id)).toEqual(
      expect.arrayContaining(ids),
    );
    expect(s.recent("failure-recovered")).toHaveLength(0);
    expect(s.get("analysis", null)).toBeNull();
    await r.poll();
    clearTimeout(r.timer);
    expect(reliability(s).rows.filter(open)).toHaveLength(3);
    vi.spyOn(Date, "now").mockReturnValue(q.at + 1000);
    await r.poll();
    clearTimeout(r.timer);
    expect(reliability(s).rows.filter(open)).toHaveLength(0);
    expect(s.recent("failure-recovered")).toHaveLength(3);
    expect(s.get("failure", null)).toBeNull();
  } finally {
    cfg.mt5 = old;
    r.stop();
  }
});
