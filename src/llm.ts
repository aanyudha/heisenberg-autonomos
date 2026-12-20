// Large Language Mermaid (mermaid_py) monitoring: read-only.
// Reads the latest model manifest from <root>/mermaid_py and the loopback-only
// shadow API. Never sends orders, never changes risk or account state, and the
// app keeps working when the Python server is not running.
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { root } from "./config.js";

const raw = process.env.LLM_PORT ?? "8765";
const port = /^\d{4,5}$/.test(raw) && +raw <= 65535 ? +raw : 8765;
const models = () => join(root, "mermaid_py", "models");

type Json = Record<string, unknown>;

function readJson(file: string, max = 2_000_000): Json | undefined {
  try {
    if (!existsSync(file) || statSync(file).size > max) return;
    return JSON.parse(readFileSync(file, "utf8")) as Json;
  } catch {
    return;
  }
}

export function llmManifest() {
  const latest = readJson(join(models(), "latest.json"), 1024);
  const id = latest?.id;
  if (typeof id !== "string" || !/^[a-f0-9]{12}$/.test(id)) return;
  const m = readJson(join(models(), id + ".json"));
  if (!m) return;
  const folds = (m.folds ?? {}) as Record<string, Json>;
  return {
    id,
    created: m.created,
    source: m.source,
    backend: m.backend,
    parameters: m.parameters,
    model: (m.config as Json | undefined)?.model,
    label: (m.config as Json | undefined)?.label,
    threshold: ((m.config as Json | undefined)?.eval as Json | undefined)
      ?.threshold,
    data: m.data,
    costs: m.costs,
    gate: m.gate,
    boostingGate: m.boosting_gate,
    loss: (m.final as Json | undefined)?.history ?? [],
    folds: Object.entries(folds).map(([name, f]) => ({
      name,
      start: f.start,
      end: f.end,
      train: f.train,
      test: f.test,
      epochs: f.epochs,
      transformer: f.transformer,
      boosting: f.boosting,
    })),
  };
}

async function api(path: string, ms: number): Promise<Json | undefined> {
  try {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, {
      signal: AbortSignal.timeout(ms),
    });
    const body = (await r.json()) as Json;
    return r.ok ? body : { error: body?.error ?? r.status };
  } catch {
    return;
  }
}

export async function llmStatus() {
  const health = await api("/health", 1500);
  const signal = health ? await api("/signal", 15000) : undefined;
  return {
    name: "Large Language Mermaid",
    mode: "shadow",
    authority: "none",
    api: { online: !!health, port },
    model: llmManifest() ?? null,
    signal: signal ?? null,
    checked: Date.now(),
  };
}
