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
      .mockResolvedValueOnce(q);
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
    expect(r.bridge.historyOffset(s)).toBe(20700000);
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
