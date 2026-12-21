import { it, expect, vi, afterEach } from "vitest";
import { Store } from "../src/store.js";
import { Runtime } from "../src/runtime.js";
import { cfg, root } from "../src/config.js";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { Bridge, FeedError } from "../src/bridge.js";
import { cadence, period } from "../src/feed.js";
import { monitor } from "../src/feed-monitor.js";
import { snap, later } from "./feed-fixture.js";
import { mt5Health } from "../src/health.js";
import { friendlyError } from "../web/utils.js";
import { mkdtempSync, rmSync } from "node:fs";

const original = cfg.mt5;
let r: Runtime;
function fixture(file = ":memory:") {
  const s = new Store(file);
  r = new Runtime(s, () => {});
  const q = snap();
  const now = vi.spyOn(Date, "now").mockReturnValue(q.at);
  s.set("maintenance", new Date().toISOString().slice(0, 10));
  cfg.mt5 = true;
  const call = vi
    .spyOn(r.bridge, "call")
    .mockRejectedValue(Error("Unexpected request"));
  async function poll(value: typeof q, age = 0) {
    now.mockReturnValue(value.at + age);
    call.mockResolvedValueOnce(value);
    await r.poll();
    clearTimeout(r.timer);
    return r.feed.last;
  }
  return { q, s, now, call, poll };
}
afterEach(() => {
  r?.stop();
  if (r?.s.db.open) r.s.db.close();
  cfg.mt5 = original;
  vi.restoreAllMocks();
});
it("uses elapsed start cadence and incoming tick age across 4.7 + 5 + 0.4 seconds", async () => {
  expect(cadence(period(true), 400)).toBe(2100);
  expect(cadence(period(false), 2000)).toBe(400);
  const { q, poll } = fixture();
  r.select("paper");
  await poll(q);
  const second = later(q);
  expect((await poll(second, 4700))?.verified).toBe(true);
  let next = second;
  for (let i = 0; i < 6; i++) next = later(next);
  expect((await poll(next, 4100))?.verified).toBe(true);
  expect(r.feed.consecutive).toBe(0);
  expect(r.mode).toBe("paper");
});
it("allows intermittent fresh ticks, blocks stale snapshots and resumes Paper after two advances", async () => {
  const { q, poll, s } = fixture();
  r.select("paper");
  const second = later(q);
  await poll(q);
  await poll(second);
  expect(await poll(second, 2900)).toMatchObject({
    verified: true,
    unchanged: true,
  });
  expect((await poll(second, 10001))?.reasons).toEqual(
    expect.arrayContaining(["STALE", "NO_NEW_TICK", "POLL_DELAY"]),
  );
  expect(s.get("clockBlocked", false)).toBe(true);
  expect(r.feed.last?.clock).toBe(true);
  expect(r.connected).toBe(false);
  let fresh = second;
  for (let i = 0; i < 11; i++) fresh = later(fresh);
  await poll(fresh);
  expect(s.get("clockRecovery", null)).toMatchObject({
    count: 1,
    status: "verified",
  });
  expect(r.connected).toBe(false);
  await poll(fresh, 100);
  expect(r.connected).toBe(false);
  await poll(later(fresh));
  expect(s.get("clockRecovery", null)).toMatchObject({
    count: 2,
    status: "verified",
  });
  expect(r.connected).toBe(true);
  expect(r.mode).toBe("paper");
  expect(r.feed.status()).toMatchObject({ consecutive: 0, recoveries: 1 });
});
it("keeps broker, clock, chart, session, worker and heartbeat signals distinct", async () => {
  const { q, call, poll } = fixture();
  for (const reason of [
    "CHART_UNAVAILABLE",
    "NO_CLOCK",
    "HEARTBEAT_EXPIRED",
    "NO_NEW_TICK",
  ]) {
    call.mockRejectedValueOnce(new FeedError(reason, true, q.at, true));
    await r.poll();
    expect(r.feed.last).toMatchObject({
      reasons: [reason],
      broker: true,
      verified: false,
    });
  }
  for (const [error, reason, broker] of [
    ["NOT_CONNECTED", "NOT_CONNECTED", false],
    ["TERMINAL_REQUIRED", "TERMINAL_REQUIRED", null],
    ["IPC_FAILURE", "IPC_FAILURE", null],
    ["Python timeout", "WORKER_TIMEOUT", null],
  ]) {
    call.mockRejectedValueOnce(Error(String(error)));
    await r.poll();
    expect(r.feed.last).toMatchObject({ reasons: [reason], broker });
  }
  const chart = structuredClone(q);
  chart.inspection.template = "wrong";
  expect(await poll(chart)).toMatchObject({
    broker: true,
    charts: false,
    clock: true,
    verified: false,
  });
  const closed = structuredClone(q);
  closed.inspection.session = false;
  expect(await poll(closed)).toMatchObject({
    broker: true,
    session: false,
    reasons: ["SESSION"],
  });
  q.inspection.clock!.sample.trade += 42;
  expect(await poll(q)).toMatchObject({
    broker: true,
    clock: false,
    reasons: ["CLOCK_DRIFT"],
  });
});
it("clears a stale broker disconnect when only the computer clock is wrong", async () => {
  const { q, s, call, poll } = fixture();
  const state = () =>
    s.get<Record<string, unknown>>("inspection", {} as Record<string, unknown>);
  await poll(q);
  call.mockRejectedValueOnce(Error("TERMINAL_REQUIRED"));
  await r.poll();
  expect(state()).toMatchObject({ connected: false, terminal: false });
  call.mockRejectedValueOnce(new FeedError("CLOCK_DRIFT", true, q.at, true));
  await r.poll();
  expect(state()).toMatchObject({
    connected: true,
    terminal: true,
    identity: true,
    reason: "CLOCK_DRIFT",
  });
  const h = mt5Health({
    inspection: state(),
    feed: r.feed.status(),
    clockRecovery: s.get("clockRecovery", null),
    control: "running",
    analysis: null,
    now: Date.now(),
  } as unknown as Parameters<typeof mt5Health>[0]);
  expect(h.components.brokerAuthentication.state).toBe("ok");
  expect(h.components.clockSynchronization).toMatchObject({
    state: "failed",
    reason: "CLOCK_DRIFT",
  });
  // The wrong clock still blocks entries.
  expect(s.get("clockBlocked", false)).toBe(true);
  expect(r.connected).toBe(false);
  // An unverified account never turns into a connected one.
  s.set("inspection", { connected: false, terminal: false });
  call.mockRejectedValueOnce(new FeedError("CLOCK_DRIFT", true, q.at, true));
  await r.poll();
  expect(state().connected).toBeUndefined();
  call.mockRejectedValueOnce(Error("NOT_CONNECTED"));
  await r.poll();
  expect(state().connected).toBe(false);
});
it("names the computer clock and the Windows fix in both languages", () => {
  expect(friendlyError("CLOCK_DRIFT", false).what).toContain("Jam laptop");
  expect(friendlyError("CLOCK_DRIFT", false).next).toContain("Sync now");
  expect(friendlyError("CLOCK_DRIFT", true).what).toContain("Computer clock");
  expect(friendlyError("CLOCK_DRIFT", true).next).toContain("Sync now");
});
it("serializes slow polls, retries busy workers and ignores results after emergency stop", async () => {
  const { q, call } = fixture();
  r.bridge.busy = true;
  await r.poll();
  expect(call).not.toHaveBeenCalled();
  r.bridge.busy = false;
  let finish!: (value: unknown) => void;
  call.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const pending = r.poll();
  await r.poll();
  expect(call).toHaveBeenCalledTimes(1);
  r.control("stop");
  finish(q);
  await pending;
  expect(r.feed.last).toBeUndefined();
  expect(r.connected).toBe(false);
});
it("rejects out-of-order replies even while recovering", async () => {
  const { q, poll, s } = fixture();
  await poll(later(q));
  expect((await poll(q, 1500))?.reasons).toContain("OUT_OF_ORDER");
  expect(s.get("inspection", null)).toMatchObject({
    clock: { at: q.at + 1000 },
  });
});
it("reads only new server observations without writing or opening another worker", async () => {
  const dir = mkdtempSync(root + "/monitor-"),
    file = dir + "/feed.db";
  try {
    const { q, poll, call, s } = fixture(file);
    await poll(q);
    const empty = vi.fn();
    expect(await monitor(file, 0.02, empty)).toBe(false);
    expect(empty).toHaveBeenCalledWith(
      expect.objectContaining({ polls: 0, failed: 0, verified: 0 }),
    );
    const report = vi.fn();
    const pending = monitor(file, 0.15, report);
    await poll(later(q));
    call.mockRejectedValueOnce(Error("NOT_CONNECTED"));
    await r.poll();
    clearTimeout(r.timer);
    expect(await pending).toBe(true);
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({
        polls: 2,
        verified: 1,
        failed: 1,
        causes: { NOT_CONNECTED: 1 },
        latencyMs: expect.objectContaining({
          bridgeMs: expect.objectContaining({ n: 2 }),
        }),
      }),
    );
    expect(call).toHaveBeenCalledTimes(3);
    expect(s.db.prepare("SELECT count(*) n FROM feed_samples").get()).toEqual({
      n: 3,
    });
  } finally {
    r.stop();
    r.s.db.close();
    rmSync(dir, { recursive: true, force: true });
  }
  // File-backed WAL database and two monitor windows: about 2.5 s alone,
  // over 5 s when all suites run in parallel on this machine.
}, 20000);

it("rechecks after a real observation gap and treats a chart conflict separately", async () => {
  const { q, poll } = fixture();
  await poll(q);
  await poll(later(q));
  let next = q;
  for (let i = 0; i < 13; i++) next = later(next);
  expect(await poll(next)).toMatchObject({
    reasons: ["POLL_DELAY"],
    verified: false,
    broker: true,
  });
  next = later(next);
  next.inspection.charts!.H1.values[0] += 1;
  expect(await poll(next)).toMatchObject({
    reasons: ["CHART_CONFLICT_H1"],
    charts: false,
    broker: true,
    clock: true,
    verified: false,
  });
});
it("isolates maintenance failures from verified poll health", async () => {
  const { q, poll, s } = fixture();
  await poll(q);
  await poll(later(q));
  s.set("maintenance", "");
  vi.spyOn(s, "consolidate").mockImplementation(() => {
    throw Error("ENOSPC");
  });
  await new Promise((resolve) => setImmediate(resolve));
  await r.maintenance;
  expect(s.get("failure", null)).toMatchObject({ reason: "ENOSPC" });
  expect(r.connected).toBe(true);
  expect(r.feed.last).toMatchObject({
    broker: true,
    verified: true,
    reasons: [],
  });
});
it.runIf(process.platform === "win32")(
  "retains a healthy pipe on rejected evidence and discards mismatched or delayed frames",
  async () => {
    cfg.mt5 = true;
    const bridge = new Bridge();
    function pipe() {
      const stdout = new PassThrough();
      const worker = Object.assign(new EventEmitter(), {
        stdout,
        stdin: new PassThrough(),
        kill: vi.fn(),
      });
      bridge.child = worker as unknown as Bridge["child"];
      return worker;
    }
    const worker = pipe();
    for (const code of [
      "NO_CLOCK",
      "STALE",
      "FUTURE",
      "HEARTBEAT_EXPIRED",
      "NO_NEW_TICK",
    ]) {
      const pending = bridge.call("snapshot");
      worker.stdout.write(
        JSON.stringify({
          id: bridge.seq,
          at: Date.now(),
          error: true,
          code,
          evidence: { connected: true },
        }) + "\n",
      );
      await expect(pending).rejects.toMatchObject({
        message: code,
        connected: true,
      });
    }
    expect(worker.kill).not.toHaveBeenCalled();
    const late = bridge.call("snapshot");
    worker.stdout.write(
      JSON.stringify({ id: bridge.seq, at: Date.now() - 3100, result: {} }) +
        "\n",
    );
    await expect(late).rejects.toThrow("POLL_DELAY");
    expect(worker.kill).toHaveBeenCalled();
    const newer = pipe();
    const mismatched = bridge.call("snapshot");
    newer.stdout.write(
      JSON.stringify({ id: 1, at: Date.now(), result: {} }) + "\n",
    );
    await expect(mismatched).rejects.toThrow("OUT_OF_ORDER");
    expect(newer.kill).toHaveBeenCalled();
  },
);
