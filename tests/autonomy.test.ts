import { it, expect, vi, afterEach } from "vitest";
import { cfg } from "../src/config.js";
import { Runtime } from "../src/runtime.js";
import { Store } from "../src/store.js";
import { illustration } from "../src/illustration.js";
import { analyse } from "../src/analysis.js";
import { Cycle } from "../src/workflow.js";
import { save } from "../src/cost-store.js";
import { frames } from "../src/template.js";
import { identity } from "../src/demo.js";

vi.mock("../src/template.js", async (original) => ({
  ...(await original<typeof import("../src/template.js")>()),
  native: true,
}));
const original = { ...cfg };
const stores: Store[] = [];
afterEach(() => {
  Object.assign(cfg, original);
  vi.restoreAllMocks();
  for (const s of stores.splice(0)) s.db.close();
});

function sample(seconds: number) {
  const q = illustration();
  q.at += seconds * 1000;
  const gmt = q.at / 1000;
  q.inspection.clock = {
    at: q.at,
    rawAt: q.at,
    rawSeconds: gmt,
    checkedAt: q.at,
    offsetSeconds: 0,
    tickAgeMs: 0,
    status: "CURRENT",
    sample: { gmt, trade: gmt, current: gmt },
  };
  q.rawTimes = Object.fromEntries(
    frames.map((k) => [k, q.frames[k].map((x) => x[0])]),
  );
  q.inspection.desktop = q.inspection.trading = true;
  q.inspection.charts = Object.fromEntries(
    frames.map((k) => {
      const v = analyse(k, q.frames[k]);
      return [
        k,
        {
          at: v.at,
          rawAt: v.at,
          values: [v.close, v.fast, v.slow, v.rsi, v.atr],
          status: "verified",
        },
      ];
    }),
  );
  q.contract = {
    at: q.at,
    symbol: "EURUSD",
    currency: "USD",
    version: 1,
    digits: 5,
    point: 0.00001,
    bid: q.bid,
    ask: q.ask,
    trade_contract_size: 100000,
    trade_tick_size: q.tick,
    trade_tick_value_loss: 1,
    trade_tick_value_profit: 1,
    volume_min: 0.01,
    volume_max: 10,
    volume_step: 0.01,
    marginBuy: 1100,
    marginSell: 1100,
    trade_stops_level: 10,
    trade_freeze_level: 0,
  };
  return q;
}
async function setup() {
  const s = new Store(":memory:");
  stores.push(s);
  cfg.mt5 = true;
  cfg.mode = "demo";
  const r = new Runtime(s, () => {});
  const call = vi
    .spyOn(r.bridge, "call")
    .mockRejectedValue(Error("Unexpected bridge operation"));
  const clock = vi.spyOn(Date, "now");
  async function poll(seconds: number) {
    const q = sample(seconds);
    clock.mockReturnValue(q.at);
    const c = new Cycle(s);
    c.enter("INSPECT_ENVIRONMENT");
    await r.process(q, c, q.at);
    return q;
  }
  await poll(0);
  expect(r.ready()).toBeFalsy();
  await poll(1);
  expect(r.ready()).toBeFalsy();
  save(s, 0, {
    commission: 0.4,
    slippage: 0.2,
    spread: 1,
    latency: 0,
    swapLong: 0,
    swapShort: 0,
    lot: 0.1,
  });
  const q = await poll(2);
  expect(r.panel().plan?.execution.blocks).toEqual([]);
  expect(r.ready()).toBe(true);
  return { r, s, q, call, poll, clock };
}
it("rotates a single-use challenge and sends only after explicit start", async () => {
  const { r, s, call, poll, clock } = await setup();
  // Mermaid styles need source C and a style that passed its test.
  expect(() => r.setPolicy("mermaidSafe")).toThrow("Unavailable");
  expect(() => r.setPolicy("mermaidBig")).toThrow("Unavailable");
  expect(r.panel().manager.mermaidSafe.eligible).toBe(false);
  r.setPolicy("trailing");
  await r.authorize("prepare-demo", "");
  const token = r.prepared!.token;
  await r.authorize("arm-demo", token);
  await expect(r.authorize("start-demo", token)).rejects.toThrow();
  expect(call).not.toHaveBeenCalled();
  await r.authorize("start-demo", r.prepared!.token);
  const fresh = sample(3);
  call
    .mockResolvedValueOnce(fresh)
    .mockImplementationOnce(async (op, input) => {
      expect(op).toBe("demo");
      expect(s.get("intent", null)).toEqual(input);
      Object.assign(fresh.demo, input, {
        positions: 1,
        owned: 1,
        ticket: 1,
        identifier: 2,
        tag: (input as { id: number }).id,
      });
      return { retcode: 10009 };
    })
    .mockResolvedValueOnce(fresh);
  await poll(3);
  expect(s.get("managed", null)).toBeTruthy();
  expect(call.mock.calls.filter(([op]) => op === "demo")).toHaveLength(1);
  expect(r.armed).toBe(false);
  r.control("pause");
  const held = sample(5);
  clock.mockReturnValue(held.at);
  Object.assign(held.demo, fresh.demo);
  held.bid = held.demo.entry + 1.6 * (held.demo.entry - held.demo.stop);
  held.ask = held.bid + 0.0001;
  const review = s.get<import("../src/workflow.js").Review>("analysis", null!);
  call.mockResolvedValueOnce({ retcode: 10009 });
  await r.demo.observe(held, held.at, review);
  const change = s.get("adjustment", { stop: 0 });
  expect(change.stop).toBeGreaterThan(held.demo.entry);
  expect(call.mock.calls.at(-1)![0]).toBe("protect");
  expect(s.get("managed", { stop: 0 }).stop).toBe(held.demo.stop);
  held.demo.stop = change.stop;
  await r.demo.observe(held, held.at, review);
  expect(s.get("adjustment", null)).toBeNull();
  expect(s.get("managed", { stop: 0 }).stop).toBe(change.stop);
  r.control("stop");
  expect(r.demo.managementExpiry).toBeNull();
});
it("expires a preview and rejects replay after emergency stop", async () => {
  const { r, q, clock, call } = await setup();
  await r.authorize("preview-test", "");
  const p = r.prepared!;
  expect(p.preview?.source).toBe("technical");
  expect(p.preview?.validation.approved).toBe(true);
  clock.mockReturnValue(q.at + 9000);
  await expect(r.authorize("confirm-test", p.token)).rejects.toThrow();
  r.control("stop");
  expect(r.prepared).toBeUndefined();
  await expect(r.authorize("confirm-test", p.token)).rejects.toThrow();
  expect(call).not.toHaveBeenCalled();
});
it("isolates a technical round trip from learning and strategy reports", async () => {
  const { r, q, s, call } = await setup();
  await r.authorize("preview-test", "");
  const p = r.prepared!;
  call.mockResolvedValueOnce(q).mockResolvedValueOnce({ retcode: 10009 });
  await r.authorize("confirm-test", p.token);
  await expect(r.authorize("confirm-test", p.token)).rejects.toThrow();
  const intent = s.get("intent", { id: 0 });
  Object.assign(q.demo, {
    exitTag: intent.id,
    exitAt: q.at,
    exitPnl: 2,
    exitReason: 5,
    exitPrice: 1.11,
    exitDeal: 33,
  });
  await r.demo.observe(q, q.at);
  expect(s.recent("technical-close")).toHaveLength(1);
  expect(s.recent("demo-close")).toHaveLength(0);
  expect(s.find("EURUSD").filter((x) => x.category === "outcome")).toHaveLength(
    0,
  );
});
it("keeps an owner demo session until Stop and re-arms only when ready", async () => {
  const { r, s, q, clock, call } = await setup();
  await r.authorize("prepare-demo", "");
  await r.authorize("arm-demo", r.prepared!.token);
  await r.authorize("start-demo", r.prepared!.token);
  expect(r.session).toBeTruthy();
  expect(r.panel().session).toEqual({ since: q.at });
  // The five-minute entry window lapses; the session stays.
  clock.mockReturnValue(q.at + 301000);
  expect(r.armed).toBe(false);
  const ready = vi.spyOn(r, "ready") as unknown as {
    mockReturnValue(v: boolean): void;
  };
  ready.mockReturnValue(false);
  r.continueSession();
  expect(r.armed).toBe(false);
  ready.mockReturnValue(true);
  r.continueSession();
  expect(r.armed).toBe(true);
  expect(r.mode).toBe("demo");
  // The post-trade pause is lifted; an owner pause is not.
  r.disarm();
  ready.mockReturnValue(false);
  s.set("lifecycle", { state: "COOLDOWN" });
  s.set("control", "paused");
  r.continueSession();
  expect(s.get("control", "")).toBe("running");
  s.set("lifecycle", { state: "PAUSED" });
  s.set("control", "paused");
  r.continueSession();
  expect(s.get("control", "")).toBe("paused");
  // An account change or an uncertain entry ends the session.
  r.session!.binding = "other";
  r.continueSession();
  expect(r.session).toBeUndefined();
  r.session = { since: q.at, binding: identity() };
  const log = vi.spyOn(s, "log");
  s.set("lifecycle", { state: "ENTRY_UNCERTAIN" });
  r.continueSession();
  expect(r.session).toBeUndefined();
  expect(log).toHaveBeenCalledWith("demo-session", {
    action: "end",
    reason: "UNCERTAIN",
  });
  // Start Observer and Emergency Stop end it and grant nothing.
  s.set("control", "running");
  s.set("lifecycle", { state: "WAITING" });
  await r.authorize("prepare-demo", "").catch(() => {});
  r.session = { since: q.at, binding: "x" };
  r.select("observer");
  expect(r.session).toBeUndefined();
  ready.mockReturnValue(true);
  r.continueSession();
  expect(r.armed).toBe(false);
  expect(call).not.toHaveBeenCalled();
});
