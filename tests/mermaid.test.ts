import { it, expect, vi, afterEach } from "vitest";
import { Store } from "../src/store.js";
import { ml } from "../src/config.js";
import { Mermaid, summary, degraded, type Decision } from "../src/mermaid.js";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { analyse } from "../src/analysis.js";
import { interpreter, installed } from "../src/mermaid-worker.js";
import { Bridge } from "../src/bridge.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});
it("blocks implicit paid access, vision and chat even for legacy AI_ENABLED", async () => {
  const s = new Store(":memory:");
  const network = vi.fn();
  vi.stubGlobal("fetch", network);
  vi.stubEnv("AI_ENABLED", "true");
  vi.stubEnv("OPENAI_ENABLED", "false");
  vi.stubEnv("OPENAI_VISION_MODEL", "fixture");
  vi.resetModules();
  const local = await import("../src/config.js");
  expect(local.cfg.openai).toBe(false);
  expect(local.cfg.chat).toBe(false);
  const ai = await import("../src/ai.js");
  await ai.advise(s, new AbortController().signal);
  await ai
    .inspectVision(s, new AbortController().signal, "fixture")
    .catch(() => null);
  expect(network).not.toHaveBeenCalled();
  expect(s.get("usage", null)).toBeNull();
  s.db.close();
});
it("rejects unknown and unsafe settings, honors global off", async () => {
  vi.stubEnv("AI_ENABLED", "false");
  vi.stubEnv("OPENAI_ENABLED", "true");
  vi.stubEnv("AI_CHAT_ENABLED", "true");
  vi.resetModules();
  const local = await import("../src/config.js");
  expect(local.ml.enabled || local.cfg.openai || local.cfg.chat).toBe(false);
  for (const [key, value] of [
    ["AI_PROVIDER", "unknown"],
    ["MERMAID_AUTO_PROMOTION", "true"],
    ["MERMAID_SHADOW_MODE", "false"],
    ["MERMAID_MODEL_PATH", "../private"],
    ["MERMAID_MAX_WORKERS", "2"],
  ]) {
    vi.stubEnv(key, value);
    vi.resetModules();
    await expect(import("../src/config.js")).rejects.toThrow();
    vi.unstubAllEnvs();
  }
});
it("recovers interrupted jobs and enforces one worker, cancellation and idempotency", async () => {
  const s = new Store(":memory:"),
    old = ml.enabled;
  ml.enabled = true;
  const call = vi
    .spyOn(Bridge.prototype, "call")
    .mockRejectedValue(Error("forbidden"));
  try {
    s.set("ml:job", {
      id: "fixture",
      source: "synthetic",
      op: "train",
      start: 1,
    });
    const engine = new Mermaid(s);
    expect(summary(s).job?.error).toBe("INTERRUPTED");
    expect(summary(s).active).toBeUndefined();
    const request = randomUUID();
    engine.control({
      action: "source",
      source: "synthetic",
      request: randomUUID(),
    });
    engine.control({ action: "train", request });
    expect(() => engine.control({ action: "train", request })).not.toThrow();
    expect(() =>
      engine.control({ action: "train", request: randomUUID() }),
    ).toThrow("BUSY");
    engine.stop();
    await engine.running;
    expect(summary(s).job?.error).toBe(
      installed() ? "CANCELLED" : "RUN_MERMAID_SETUP",
    );
    expect(call).not.toHaveBeenCalled();
    expect(() =>
      engine.control({ action: "promote", request: randomUUID() }),
    ).toThrow("APPROVAL_REQUIRED");
  } finally {
    ml.enabled = old;
    s.db.close();
  }
});
it("keeps the dashboard independent of an absent interpreter", async () => {
  const fs = await import("node:fs");
  const original = fs.default.existsSync;
  vi.spyOn(fs.default, "existsSync").mockImplementation((path) =>
    String(path) === interpreter ? false : original(path),
  );
  const s = new Store(":memory:"),
    old = ml.enabled;
  ml.enabled = true;
  try {
    const engine = new Mermaid(s);
    engine.control({ action: "doctor", request: randomUUID() });
    await engine.running;
    expect(summary(s).job?.error).toBe("RUN_MERMAID_SETUP");
    expect(summary(s).predictionReady).toBe(false);
  } finally {
    ml.enabled = old;
    s.db.close();
  }
});
it("flags persistent negative shadow results", () => {
  const history = Array.from(
    { length: 20 },
    () => ({ pips: -1, action: 1 }) as Decision,
  );
  expect(degraded(history)).toBe(true);
  expect(degraded(history.slice(1))).toBe(false);
});
it.runIf(installed())(
  "matches actual analyse() with identical input",
  () => {
    const [bars, values] = JSON.parse(
      execFileSync(
        interpreter,
        [
          "-I",
          "-c",
          "import sys,json;sys.path.insert(0,'python/mermaid');import mermaid as m;b=m.synthetic();print(json.dumps([b.tolist(),m.indicators(b)[-1].tolist()]))",
        ],
        { encoding: "utf8" },
      ),
    );
    const v = analyse("H1", bars);
    [v.fast, v.slow, v.rsi, v.atr].forEach((x, i) =>
      expect(x).toBeCloseTo(values[i], 10),
    );
  },
  30000,
);

it("replays B through margin, capital and the independent net reward gate", async () => {
  const { portfolio } = await import("../src/benchmark.js");
  const scenario = (capitalUSD: number, marginBuy: number) => {
    const e: import("../src/mermaid-worker.js").Evaluation = {
      id: "fixture",
      model: "fixture",
      data: "fixture",
      version: 1,
      pricing: {
        broker: {
          marginBuy,
          marginSell: 1000,
          trade_stops_level: 0,
          trade_freeze_level: 0,
          trade_tick_value_profit: 1,
          trade_tick_value_loss: 1,
          point: 0.00001,
        },
        spec: {
          capitalUSD,
          spread: 1,
          lot: 0.1,
          tick: 0.00001,
          tickValueLoss: 1,
          step: 0.01,
          minimum: 0.01,
          maximum: 10,
          commission: 0.5,
          slippage: 0.1,
          latency: 0.1,
          swapLong: 0,
        },
      },
      paths: [[Date.UTC(2025, 0, 6), 1.1, 0.001, [1], [], [[1, 100]]]],
      exits: {
        buy: { hold: { n: 1, active: 1, heldHours: 1, net: 1, usd: 100 } },
      },
    };
    portfolio(e);
    expect(e.paths).toBeUndefined();
    return e.exits!.buy.hold.sequential;
  };
  expect(scenario(100, 1000)?.blocked.margin).toBe(1);
  expect(scenario(1, 1)?.blocked.capital).toBe(1);
  expect(scenario(10000, 1000)).toEqual({
    trades: 0,
    usd: 0,
    blocked: { reward: 1 },
  });
});
