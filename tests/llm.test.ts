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
