// Large Language Mermaid monitor. Isolated test root (data/test), loopback
// fixture server only, no MT5, no orders.
import { it, expect, afterAll, beforeAll } from "vitest";
import { createServer, type Server } from "node:http";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { root } from "../src/config.js";

const dir = join(root, "mermaid_py", "models");
let server: Server;
let hits: string[] = [];

beforeAll(async () => {
  rmSync(join(root, "mermaid_py"), { recursive: true, force: true });
  server = createServer((req, res) => {
    hits.push(req.method + " " + req.url);
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/health") res.end(JSON.stringify({ ok: true }));
    else if (req.url === "/signal")
      res.end(
        JSON.stringify({
          mode: "shadow",
          authority: "none",
          action: "SKIP",
          probabilities: { BUY: 0.3, SELL: 0.3, SKIP: 0.4 },
          actionable: false,
        }),
      );
    else res.writeHead(404).end("{}");
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  process.env.LLM_PORT = String((server.address() as AddressInfo).port);
});
afterAll(() => {
  server.close();
  rmSync(join(root, "mermaid_py"), { recursive: true, force: true });
});

it("reports no model and offline API without failing", async () => {
  const { llmStatus } = await import("../src/llm.js");
  server.close();
  await new Promise((ok) => setTimeout(ok, 50));
  const s = await llmStatus();
  expect(s.name).toBe("Large Language Mermaid");
  expect(s.authority).toBe("none");
  expect(s.model).toBeNull();
  expect(s.api.online).toBe(false);
  expect(s.signal).toBeNull();
});

it("reads the manifest and the shadow signal with GET only", async () => {
  await new Promise<void>((ok) =>
    server.listen(Number(process.env.LLM_PORT), "127.0.0.1", ok),
  );
  hits = [];
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "latest.json"),
    JSON.stringify({ id: "abcdef012345" }),
  );
  writeFileSync(
    join(dir, "abcdef012345.json"),
    JSON.stringify({
      parameters: 80211,
      backend: "torch",
      config: { model: { n_layers: 4 }, eval: { threshold: 0.45 } },
      gate: { eligible: false, reasons: ["x"] },
      final: { history: [{ epoch: 1, train_loss: 1.1, val_loss: 1.0 }] },
      folds: { wf1: { transformer: { trades: 3, pf: 0.5 } } },
    }),
  );
  const { llmStatus } = await import("../src/llm.js");
  const s = await llmStatus();
  expect(s.api.online).toBe(true);
  expect(s.model?.id).toBe("abcdef012345");
  expect(s.model?.parameters).toBe(80211);
  expect(s.model?.loss).toHaveLength(1);
  expect(s.model?.folds[0].name).toBe("wf1");
  expect(s.signal?.action).toBe("SKIP");
  expect(hits).toEqual(["GET /health", "GET /signal"]);
  writeFileSync(join(dir, "latest.json"), JSON.stringify({ id: "../../x" }));
  expect((await llmStatus()).model).toBeNull();
});

it("reports runner activity, versions, shadow outcomes and an honest readiness", async () => {
  const { llmActivity, llmVersions, llmShadow, llmReadiness, llmManifest } =
    await import("../src/llm.js");
  const base = join(root, "mermaid_py");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(base, "status.json"),
    JSON.stringify({ state: "training", progress: 0.5, heartbeat: Date.now() }),
  );
  expect(llmActivity()).toMatchObject({ state: "training", alive: true });
  writeFileSync(
    join(base, "status.json"),
    JSON.stringify({ state: "idle", heartbeat: Date.now() - 600000 }),
  );
  expect(llmActivity()?.alive).toBe(false);
  const manifest = (id: string, created: number, hoTrades: number) => ({
    id,
    created,
    data: { decisions: 4500, last: 1 },
    gate: {
      eligible: false,
      wf_pf_wins: 1,
      wf_trades: 80,
      holdout_pf: 0.8,
      holdout_trades: hoTrades,
    },
    final: { history: [{ val_loss: 1.2 }, { val_loss: 1.1 }] },
    folds: {
      wf1: {
        test: 700,
        transformer: { trades: 40, precision: 0.5, random_precision: 0.4 },
      },
      wf2: {
        test: 700,
        transformer: { trades: 40, precision: 0.3, random_precision: 0.4 },
      },
      holdout: {
        test: 900,
        transformer: {
          trades: hoTrades,
          precision: 0.6,
          random_precision: 0.4,
        },
      },
    },
  });
  writeFileSync(
    join(dir, "aaaaaaaaaaa1.json"),
    JSON.stringify(manifest("aaaaaaaaaaa1", 1, 9)),
  );
  writeFileSync(
    join(dir, "aaaaaaaaaaa2.json"),
    JSON.stringify(manifest("aaaaaaaaaaa2", 2, 0)),
  );
  const v = llmVersions();
  expect(v.map((x) => x.id)).toEqual(
    expect.arrayContaining(["aaaaaaaaaaa1", "aaaaaaaaaaa2"]),
  );
  expect(v.find((x) => x.id === "aaaaaaaaaaa1")?.valLoss).toBe(1.1);
  writeFileSync(
    join(dir, "latest.json"),
    JSON.stringify({ id: "aaaaaaaaaaa1" }),
  );
  const r = llmReadiness(llmManifest());
  expect(r?.eligible).toBe(false);
  expect(r?.checks.find((c) => c.key === "holdoutTrades")).toMatchObject({
    value: 9,
    ok: false,
  });
  // 9 trades in 900 holdout bars: 30 / (0.01 * 0.2) = 15000 decisions needed.
  expect(r?.extraDecisions).toBe(15000 - 4500);
  writeFileSync(
    join(dir, "latest.json"),
    JSON.stringify({ id: "aaaaaaaaaaa2" }),
  );
  expect(llmReadiness(llmManifest())?.weeks).toBeNull();
  // Versions trained with the news schedule are newer and win.
  const v2 = join(base, "models-v2");
  mkdirSync(v2, { recursive: true });
  writeFileSync(
    join(v2, "bbbbbbbbbbb1.json"),
    JSON.stringify(manifest("bbbbbbbbbbb1", 3, 9)),
  );
  writeFileSync(
    join(v2, "latest.json"),
    JSON.stringify({ id: "bbbbbbbbbbb1" }),
  );
  expect(llmManifest()?.id).toBe("bbbbbbbbbbb1");
  expect(llmVersions().map((x) => x.id)).toEqual(
    expect.arrayContaining(["aaaaaaaaaaa1", "bbbbbbbbbbb1"]),
  );
  rmSync(v2, { recursive: true });
  writeFileSync(
    join(base, "predictions.json"),
    JSON.stringify([
      {
        decisionTime: 1,
        action: "BUY",
        probabilities: {},
        outcome: {
          status: "done",
          label: "BUY",
          correct: true,
          pips: 10,
          buyPips: 10,
          sellPips: -6,
        },
      },
      {
        decisionTime: 2,
        action: "SELL",
        probabilities: {},
        outcome: {
          status: "done",
          label: "BUY",
          correct: false,
          pips: -5,
          buyPips: 8,
          sellPips: -5,
        },
      },
      { decisionTime: 3, action: "SKIP", probabilities: {}, outcome: null },
    ]),
  );
  const sh = llmShadow();
  expect(sh).toMatchObject({
    logged: 3,
    resolved: 2,
    pending: 1,
    trades: 2,
    pf: 2,
    pips: 5,
  });
  expect(sh.accuracy).toBe(0.5);
  expect(sh.randomPrecision).toBe(0.5);
  expect(sh.recent[0].decisionTime).toBe(3);
});

it("summarises the strategy A lessons without an authority field", async () => {
  const { llmLessons } = await import("../src/llm.js");
  const meta = join(root, "mermaid_py", "meta");
  expect(llmLessons()).toBeNull();
  mkdirSync(meta, { recursive: true });
  writeFileSync(join(meta, "latest.json"), '{"id":"abcdef012345"}');
  writeFileSync(
    join(meta, "abcdef012345.json"),
    JSON.stringify({
      created: 1,
      data: { signals: 400, wins: 100, room: 40, first: 1, last: 2 },
      config: { model: { n_layers: 4 } },
      gate: { eligible: false, reasons: ["x"] },
      insights: [
        { group: "room", key: "enough", signals: 40, pf: 1.1, win: 0.3 },
      ],
      folds: {
        wf1: {
          start: 1,
          end: 2,
          transformer: { signals: 80, trades: 20, pf: 0.5, random_pf: 0.9 },
        },
      },
    }),
  );
  writeFileSync(
    join(root, "mermaid_py", "meta-predictions.json"),
    JSON.stringify([
      { take: true, pips: 20 },
      { take: false, pips: -10 },
    ]),
  );
  expect(llmLessons()).toMatchObject({
    layers: 4,
    insights: [{ group: "room", key: "enough", pf: 1.1 }],
    folds: [{ name: "wf1", taken: 20, signals: 80, pf: 0.5, allPf: 0.9 }],
    later: { signals: 2, taken: 1, pips: 20, allPips: 10 },
  });
});
