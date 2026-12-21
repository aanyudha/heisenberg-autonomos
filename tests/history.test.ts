import { it, expect, vi, afterEach, beforeEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { Store } from "../src/store.js";
import { History, targets, historyFrames } from "../src/history.js";
import { Bridge } from "../src/bridge.js";
import { Mermaid, summary } from "../src/mermaid.js";
import { ml, cfg, root } from "../src/config.js";
import { randomUUID } from "node:crypto";

const PERIOD: Record<string, number> = {
  D1: 86400000,
  H4: 14400000,
  H1: 3600000,
  M30: 1800000,
  M15: 900000,
  M5: 300000,
};
const originalData = ml.data;
function page(frame: string, from: number, to: number, now: number) {
  const p = PERIOD[frame];
  const grid = (x: number) => x - (x % p);
  let stamp = Math.min(grid(now - p), grid(to - 1));
  const rows: number[][] = [];
  while (stamp >= from && rows.length < 5000) {
    if (stamp + p <= now) rows.push([stamp, 1.1, 1.2, 1.0, 1.15]);
    stamp -= p;
  }
  return rows.reverse();
}
const opened: { h: History; s: Store }[] = [];
function fixtures(busy = () => false) {
  const s = new Store(":memory:");
  const bridge = new Bridge();
  const notify = vi.fn();
  const h = new History(s, bridge, notify, undefined, busy);
  opened.push({ h, s });
  return { s, bridge, notify, h };
}
const ORIG = { mt5: cfg.mt5, enabled: ml.enabled };
beforeEach(() => {
  ml.data = mkdtempSync(root + "/history-test-");
  vi.spyOn(Bridge.prototype, "historyOffset").mockReturnValue(0);
  cfg.mt5 = true;
});
afterEach(async () => {
  for (const { h, s } of opened.splice(0).reverse()) {
    await h.stop();
    if (s.db.open) s.db.close();
  }
  rmSync(ml.data, { recursive: true, force: true, maxRetries: 4 });
  ml.data = originalData;
  vi.restoreAllMocks();
  cfg.mt5 = ORIG.mt5;
  ml.enabled = ORIG.enabled;
}, 120000);

it("paginates every frame to its target and persists progress", async () => {
  const now = Date.now();
  const calls: [string, number, number][] = [];
  vi.spyOn(Bridge.prototype, "call").mockImplementation((op, intent) => {
    const { frame, from, to } = intent as {
      frame: string;
      from: number;
      to: number;
    };
    if (op !== "rates") throw Error("FORBIDDEN_OP");
    calls.push([frame, from, to]);
    return Promise.resolve(page(frame, from, to, now));
  });
  const { s, h, notify } = fixtures();
  h.control("backfill");
  expect(h.state().status).toBe("running");
  expect(() => h.control("backfill")).not.toThrow();
  await vi.waitFor(() => expect(h.state().status).toBe("complete"), {
    timeout: 60000,
  });
  const st = h.state();
  expect(st.progress).toBe(100);
  for (const frame of historyFrames)
    expect(st.counts[frame]).toBeGreaterThanOrEqual(targets[frame]);
  expect(st.added).toBeGreaterThanOrEqual(
    historyFrames.reduce((a, f) => a + targets[f], 0),
  );
  expect(st.pages).toBeGreaterThanOrEqual(historyFrames.length);
  expect(calls.length).toBe(st.pages);
  expect(calls.every(([f]) => historyFrames.includes(f as never))).toBe(true);
  for (const [frame, from, to] of calls) {
    expect(to).toBeGreaterThan(from);
    expect(to - from).toBeLessThanOrEqual(4990 * PERIOD[frame]);
  }
  expect(notify).toHaveBeenCalled();
  expect(summary(s).history?.status).toBe("complete");
}, 120000);

it("pauses, resumes and cancels without losing stored bars", async () => {
  const now = Date.now();
  let delay = 60;
  vi.spyOn(Bridge.prototype, "call").mockImplementation(async (op, intent) => {
    const { frame, from, to } = intent as {
      frame: string;
      from: number;
      to: number;
    };
    await new Promise((r) => setTimeout(r, delay));
    if (op !== "rates") throw Error("FORBIDDEN_OP");
    return page(frame, from, to, now);
  });
  const { h } = fixtures();
  expect(() => h.control("backfill-pause")).toThrow("IDLE");
  expect(() => h.control("backfill-cancel")).toThrow("IDLE");
  h.control("backfill");
  await vi.waitFor(() => expect(h.state().pages).toBeGreaterThanOrEqual(1), {
    timeout: 15000,
  });
  h.control("backfill-pause");
  expect(h.state().status).toBe("paused");
  const held = h.state().pages;
  await new Promise((r) => setTimeout(r, 400));
  expect(h.state().pages).toBe(held);
  delay = 0;
  h.control("backfill");
  await vi.waitFor(() => expect(h.state().status).toBe("complete"), {
    timeout: 60000,
  });
  const total = h.state().added;
  expect(total).toBeGreaterThan(0);
  h.control("backfill-cancel");
  expect(h.state().status).toBe("idle");
  h.control("backfill");
  await vi.waitFor(() => expect(h.state().status).toBe("complete"), {
    timeout: 60000,
  });
  expect(h.state().added).toBeGreaterThanOrEqual(total);
}, 120000);

it("recovers a running acquisition as paused after restart", async () => {
  const now = Date.now();
  vi.spyOn(Bridge.prototype, "call").mockImplementation((op, intent) => {
    const { frame, from, to } = intent as {
      frame: string;
      from: number;
      to: number;
    };
    if (op !== "rates") throw Error("FORBIDDEN_OP");
    return Promise.resolve(page(frame, from, to, now));
  });
  const { s, bridge, h } = fixtures();
  h.control("backfill");
  await vi.waitFor(() => expect(h.state().pages).toBeGreaterThanOrEqual(1), {
    timeout: 15000,
  });
  const interrupted = h.state();
  const partial = interrupted.counts;
  await h.stop();
  // Simulate abrupt process exit without the graceful pause checkpoint.
  s.set("ml:history", interrupted);
  const again = new History(s, bridge);
  opened.push({ h: again, s });
  expect(again.state().status).toBe("paused");
  expect(again.state().counts).toEqual(partial);
  again.control("backfill");
  await vi.waitFor(() => expect(again.state().status).toBe("complete"), {
    timeout: 60000,
  });
  for (const frame of historyFrames)
    expect(again.state().counts[frame]).toBeGreaterThanOrEqual(targets[frame]);
}, 120000);

it("marks frames exhausted at the broker history boundary", async () => {
  const now = Date.now();
  const boundary = now - 100 * 3600000;
  vi.spyOn(Bridge.prototype, "call").mockImplementation((op, intent) => {
    const { frame, from, to } = intent as {
      frame: string;
      from: number;
      to: number;
    };
    if (op !== "rates") throw Error("FORBIDDEN_OP");
    return Promise.resolve(
      page(frame, from, to, now).filter((row) => row[0] >= boundary),
    );
  });
  const { h } = fixtures();
  h.control("backfill");
  await vi.waitFor(() => expect(h.state().status).toBe("complete"), {
    timeout: 60000,
  });
  const st = h.state();
  expect(st.exhausted.length).toBe(historyFrames.length);
  for (const frame of historyFrames) {
    expect(st.counts[frame]).toBeLessThan(targets[frame]);
    expect(st.counts[frame]).toBeGreaterThan(0);
  }
  expect(st.progress).toBeLessThan(100);
}, 120000);

it("fails closed on malformed broker rows", async () => {
  vi.spyOn(Bridge.prototype, "call").mockResolvedValue([[1, 1.1, 1.2, 1, 1.1]]);
  const { h } = fixtures();
  h.control("backfill");
  await vi.waitFor(() => expect(h.state().status).toBe("error"), {
    timeout: 15000,
  });
  expect(h.state().error).toBe("INVALID_RATES");
  expect(h.state().added).toBe(0);
}, 120000);

it("routes backfill through the Mermaid control boundary", async () => {
  ml.enabled = true;
  const now = Date.now();
  vi.spyOn(Bridge.prototype, "call").mockImplementation((op, intent) => {
    const { frame, from, to } = intent as {
      frame: string;
      from: number;
      to: number;
    };
    if (op !== "rates") throw Error("FORBIDDEN_OP");
    return Promise.resolve(page(frame, from, to, now));
  });
  const { s, h } = fixtures();
  const engine = new Mermaid(s, () => {}, false);
  expect(() =>
    engine.control({ action: "backfill", request: randomUUID() }),
  ).toThrow("DISABLED");
  engine.history = h;
  engine.control({ action: "backfill", request: randomUUID() });
  expect(h.state().status).toBe("running");
  engine.control({ action: "backfill-pause", request: randomUUID() });
  expect(h.state().status).toBe("paused");
  expect(summary(s).history?.status).toBe("paused");
  engine.control({ action: "backfill-cancel", request: randomUUID() });
  expect(h.state().status).toBe("idle");
});
it("probes without writing, replays a range, repairs missing rows and deduplicates", async () => {
  const now = Date.now();
  const { h, bridge } = fixtures();
  vi.spyOn(bridge, "call").mockImplementation(async (_, intent) => {
    const { frame, from, to } = intent as {
      frame: string;
      from: number;
      to: number;
    };
    return page(frame, from, to, now);
  });
  const wait = () =>
    vi.waitFor(() => expect(h.state().status).toBe("complete"), {
      timeout: 30000,
    });
  h.control("history-check");
  await wait();
  expect(h.state().available?.M5).toBeGreaterThan(0);
  expect(h.counts().M5).toBe(0);
  expect(() => h.control("backfill", now, now - 1000)).toThrow("INVALID_RANGE");
  const start = now - 12 * 3600000;
  h.control("backfill", start, now);
  await wait();
  const n = h.counts().M5;
  expect(n).toBeGreaterThan(100);
  expect(
    h.db.prepare("SELECT MIN(raw) FROM bars").pluck().get(),
  ).toBeGreaterThanOrEqual(start);
  h.control("backfill", start, now);
  await wait();
  expect(h.counts().M5).toBe(n);
  h.db
    .prepare(
      "DELETE FROM bars WHERE tf='M5' AND raw=(SELECT MIN(raw) FROM bars WHERE tf='M5')",
    )
    .run();
  h.control("history-repair");
  await wait();
  expect(h.counts().M5).toBeGreaterThanOrEqual(targets.M5);
  expect(h.state().common).toBeDefined();
  const before = h.counts();
  h.control("history-sync");
  await wait();
  expect(h.counts()).toEqual(before);
  expect(h.state().nextSync).toBeGreaterThan(now);
}, 60000);
it("does not store private exception details or accept stale clock evidence", async () => {
  const { h, bridge } = fixtures();
  vi.spyOn(bridge, "historyOffset").mockImplementation(() => {
    throw Error("NO_CLOCK sensitive");
  });
  const remote = vi.spyOn(bridge, "call");
  h.tick();
  await vi.waitFor(() => expect(h.state().status).toBe("error"));
  expect(h.state().error).toBe("NO_CLOCK");
  expect(JSON.stringify(h.state())).not.toContain("sensitive");
  expect(remote).not.toHaveBeenCalled();
});
it("refuses conflicting duplicate candles without altering stored evidence", async () => {
  const { h, bridge } = fixtures(),
    now = Date.now();
  let close = 1.11;
  vi.spyOn(bridge, "call").mockImplementation(async (_, intent) => {
    const { frame, from, to } = intent as {
      frame: string;
      from: number;
      to: number;
    };
    return page(frame, from, to, now).map((row) => [...row.slice(0, 4), close]);
  });
  h.control("backfill", now - 2 * 86400000, now);
  await vi.waitFor(() => expect(h.state().status).toBe("complete"), {
    timeout: 10000,
  });
  close = 1.12;
  h.control("backfill", now - 2 * 86400000, now);
  await vi.waitFor(() => expect(h.state().error).toBe("INVALID_RATES"));
  expect(h.db.prepare("SELECT MAX(c) FROM bars").pluck().get()).toBe(1.11);
}, 15000);

it("recovers a sync that failed days ago and reads up to the present", async () => {
  const { s, h, bridge } = fixtures(),
    now = Date.now(),
    failed = now - 3 * 86400000;
  s.set("ml:history", {
    ...h.state(),
    status: "error",
    error: "NOT_CONNECTED",
    hint: "x",
    mode: "history-sync",
    topUp: true,
    pages: 0,
    to: failed,
    retries: 1,
    retryAt: failed,
  });
  const ends: number[] = [];
  vi.spyOn(bridge, "call").mockImplementation(async (op, intent) => {
    expect(op).toBe("rates");
    const { frame, from, to } = intent as {
      frame: string;
      from: number;
      to: number;
    };
    ends.push(to);
    return page(frame, from, to, now);
  });
  h.recover();
  await vi.waitFor(() => expect(h.state().status).toBe("complete"), {
    timeout: 60000,
  });
  expect(ends[0]).toBeGreaterThanOrEqual(now);
  expect(h.state().error).toBeUndefined();
  expect(h.state().retryAt).toBeUndefined();
  expect(h.state().coverage!.M5.last).toBeGreaterThan(now - 600000);
}, 60000);
it("keeps every order path away from the history worker in demo mode", async () => {
  const mode = cfg.mode;
  try {
    cfg.mode = "demo";
    const worker = new Bridge(true);
    for (const op of ["demo", "protect", "exit", "snapshot"] as const)
      await expect(worker.call(op, {})).rejects.toThrow("Unavailable");
    expect(worker.child).toBeUndefined();
    expect(worker.starts).toBe(0);
  } finally {
    cfg.mode = mode;
  }
});

it("resumes the failed window once after reconnect and honors pause", async () => {
  const { s, h, bridge } = fixtures();
  const call = vi
    .spyOn(bridge, "call")
    .mockResolvedValueOnce([])
    .mockRejectedValueOnce(Error("NOT_CONNECTED"))
    .mockResolvedValue([]);
  h.control("history-check");
  await vi.waitFor(() => expect(h.state().status).toBe("error"));
  const retry = h.state().retryAt!;
  expect(h.state().pages).toBe(1);
  h.recover(retry - 1);
  expect(call).toHaveBeenCalledTimes(2);
  s.set("control", "stopped");
  h.recover(retry);
  expect(h.state().status).toBe("error");
  s.set("control", "running");
  h.recover(retry);
  h.recover(retry);
  await vi.waitFor(() => expect(h.state().status).toBe("complete"), {
    timeout: 5000,
  });
  expect(call.mock.calls[1]).toEqual(call.mock.calls[2]);
  expect(call).toHaveBeenCalledTimes(7);
  expect(h.state().recovered).toBeTruthy();
  call.mockRejectedValueOnce(Error("IPC_TIMEOUT"));
  h.control("history-check");
  await vi.waitFor(() => expect(h.state().status).toBe("error"));
  h.control("backfill-pause");
  h.recover(Date.now() + 60000);
  expect(h.state().status).toBe("paused");
});

it("yields historical reads and inserts to an in-flight operational poll", async () => {
  let busy = true;
  const { h, bridge } = fixtures(() => busy);
  const call = vi.spyOn(bridge, "call").mockImplementation(async (_, args) => {
    busy = true;
    const { frame, from, to } = args as {
      frame: string;
      from: number;
      to: number;
    };
    return page(frame, from, to, Date.now());
  });
  h.control("backfill");
  await new Promise((resolve) => setTimeout(resolve, 180));
  expect(call).not.toHaveBeenCalled();
  busy = false;
  await vi.waitFor(() => expect(call).toHaveBeenCalledTimes(1));
  expect(h.state().pages).toBe(0);
  busy = false;
  await vi.waitFor(() => expect(h.state().pages).toBeGreaterThan(0));
});
