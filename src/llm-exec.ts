// Large Language Mermaid (mermaid_py) as the Mermaid of signal sources B and
// C, used only when no promoted model of the older Mermaid exists. The model
// has no order path of its own: it is read over loopback and its choice still
// passes every risk, cost, exposure and revalidation check of the demo.
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { setPriority, constants } from "node:os";
import { join, resolve } from "node:path";
import { root } from "./config.js";
import { base, llmManager, llmManifest } from "./llm.js";
import { instrument } from "./config.js";
import type { Store } from "./store.js";

const raw = process.env.LLM_PORT ?? "8765";
const port = /^\d{4,5}$/.test(raw) && +raw <= 65535 ? +raw : 8765;
// The override for this engine stays valid when serve retrains the model;
// every decision records the model that made it.
export const LLM_OVERRIDE = "llm:any";
export type LlmPrediction = { at: number; action: number; model: string };

type Gate = {
  eligible?: boolean;
  wf_pf_wins?: number;
  wf_trades?: number;
  holdout_pf?: number | null;
  holdout_trades?: number;
};
export function llmExecutionModel(s: Store) {
  const m = llmManifest();
  if (!m) return null;
  const gate = (m.gate ?? {}) as Gate,
    label = (m.label ?? {}) as { stop_atr?: number; reward_r?: number },
    folds = m.folds.filter((f) => f.name.startsWith("wf")).length;
  const reasons: string[] = [];
  // Orders use a 1.5 × ATR stop and a 2R target, the contract it learned.
  if (label.stop_atr !== 1.5 || label.reward_r !== 2)
    reasons.push("LLM_LABEL_CONTRACT");
  // Trained on EURUSD only; another instrument needs its own model.
  if (instrument.base !== "EURUSD") reasons.push("LLM_SYMBOL");
  if ((gate.wf_trades ?? 0) < 100) reasons.push("WALK_FORWARD_TRADES");
  if (!((gate.wf_pf_wins ?? 0) > folds / 2))
    reasons.push("WALK_FORWARD_PROFIT_FACTOR");
  if ((gate.holdout_trades ?? 0) < 30) reasons.push("HOLDOUT_TRADES");
  if (!(Number(gate.holdout_pf) > 1)) reasons.push("HOLDOUT_PROFIT_FACTOR");
  if (!gate.eligible && !reasons.length) reasons.push("LLM_GATE_PROFIT_FACTOR");
  const structural = reasons.filter((r) =>
    ["LLM_LABEL_CONTRACT", "LLM_SYMBOL"].includes(r),
  );
  const performance = reasons.filter((r) => !structural.includes(r));
  const o = s.get<{ model: string; at: number; by: "owner" } | null>(
    "signalOverride",
    null,
  );
  const overridden =
    o?.model === LLM_OVERRIDE && !structural.length && !!performance.length;
  return {
    engine: "llm" as const,
    eligible: !reasons.length || overridden,
    passed: !reasons.length,
    overridable: !structural.length && !!performance.length,
    overridden,
    override: overridden ? o : null,
    // The UI binds the override to this value.
    model: LLM_OVERRIDE,
    version: m.id,
    reasons,
    walkForward: {
      trades: gate.wf_trades ?? null,
      profitFactor: null,
      precision: null,
      baselinePrecision: null,
      baselineProfitFactor: null,
      wins: gate.wf_pf_wins ?? null,
      folds,
    },
    holdout: {
      trades: gate.holdout_trades ?? null,
      profitFactor: gate.holdout_pf ?? null,
      precision: null,
      baselinePrecision: null,
      baselineProfitFactor: null,
    },
    costSource: "mermaid_py",
    gate: { profitFactor: 1, walkForwardTrades: 100, holdoutTrades: 30 },
  };
}

// Mermaid position styles for source C (owner request 2026-12-31).
export const managerStyles = { mermaidSafe: "safe", mermaidBig: "big" } as const;
export type ManagerPolicy = keyof typeof managerStyles;
export const isManagerPolicy = (p?: string): p is ManagerPolicy =>
  !!p && p in managerStyles;
// A style is usable only when it passed its own test on EURUSD.
export function managerGate(policy: ManagerPolicy) {
  const m = llmManager();
  const g = m?.[managerStyles[policy]];
  const reasons = !m
    ? ["NO_MANAGER"]
    : instrument.base !== "EURUSD"
      ? ["LLM_SYMBOL"]
      : g?.eligible
        ? []
        : (g?.reasons ?? []).length
          ? g!.reasons
          : ["MANAGER_GATE"];
  return { eligible: !reasons.length, reasons, model: m?.id ?? null };
}
export type ManagerAdvice = {
  action: "hold" | "tighten" | "close";
  stop: number | null;
  model: string;
  bar: number;
};
// Advice only: the demo still checks the stop, the distance and the account
// before anything reaches MT5, and SL is never loosened.
export async function askManager(
  p: {
    side: number;
    entry: number;
    stop: number;
    target: number;
    initial: number;
    at: number;
  },
  policy: ManagerPolicy,
  get: typeof fetch = fetch,
): Promise<ManagerAdvice | undefined> {
  const q = new URLSearchParams({
    side: String(p.side),
    entry: String(p.entry),
    stop: String(p.stop),
    take: String(p.target),
    risk: String(p.initial),
    opened: String(p.at),
    style: managerStyles[policy],
  });
  try {
    const r = await get(`http://127.0.0.1:${port}/manage?${q}`, {
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) return;
    const b = (await r.json()) as Partial<ManagerAdvice> & {
      authority?: string;
      eligible?: boolean;
    };
    if (
      b.authority !== "none" ||
      !b.eligible ||
      !["hold", "tighten", "close"].includes(String(b.action)) ||
      !Number.isInteger(b.bar) ||
      !/^[a-f0-9]{12}$/.test(String(b.model)) ||
      (b.action === "tighten" && !Number.isFinite(b.stop))
    )
      return;
    return {
      action: b.action!,
      stop: b.action === "tighten" ? b.stop! : null,
      model: b.model!,
      bar: b.bar!,
    };
  } catch {
    return;
  }
}

const ACTIONS: Record<string, number> = { BUY: 1, SELL: -1, SKIP: 0 };
export function llmPrediction(s: Store, at: number) {
  const p = s.get<LlmPrediction | null>("llm:latest", null);
  return p && p.at === at && [-1, 0, 1].includes(p.action) ? p : undefined;
}
// Keeps the newest prediction for the last closed H1 in the store.
export async function pollLlm(s: Store, get: typeof fetch = fetch) {
  try {
    const r = await get(`http://127.0.0.1:${port}/signal`, {
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) return false;
    const b = (await r.json()) as {
      decisionTime?: number;
      action?: string;
      model?: string;
      authority?: string;
    };
    if (
      b.authority !== "none" ||
      !Number.isInteger(b.decisionTime) ||
      !(String(b.action) in ACTIONS) ||
      !/^[a-f0-9]{12}$/.test(String(b.model))
    )
      return false;
    const prev = s.get<LlmPrediction | null>("llm:latest", null);
    const next = {
      at: b.decisionTime!,
      action: ACTIONS[b.action!],
      model: b.model!,
    };
    if (prev?.at !== next.at || prev.model !== next.model) {
      s.set("llm:latest", next);
      s.log("llm-prediction", next);
    }
    return true;
  } catch {
    return false;
  }
}

// Starts `serve` once when nothing answers on the port, so the owner does not
// need a terminal. It reads history files only and gets no account variables.
const python = resolve(".venv-mermaid/Scripts/python.exe");
const keep = /^(SYSTEMROOT|WINDIR|PATH|TEMP|TMP|USERPROFILE|LOCALAPPDATA)$/i;
let child: ChildProcess | null = null;
export async function ensureServe(
  file = python,
  args = [
    "-m",
    "mermaid_py",
    "serve",
    "--source",
    "history",
    "--port",
    String(port),
  ],
) {
  if (child) return "running";
  try {
    const r = await fetch(`http://127.0.0.1:${port}/health`, {
      signal: AbortSignal.timeout(3000),
    });
    if (r.ok) return "external";
  } catch {
    // nothing listens yet
  }
  if (!existsSync(file)) return "unavailable";
  const p = spawn(file, args, {
    env: {
      ...Object.fromEntries(
        Object.entries(process.env).filter(([k]) => keep.test(k)),
      ),
      MERMAID_PY_DATA: base(),
      MERMAID_PY_SIGNALS: join(root, "backtests", "signals.json"),
      LLM_PORT: String(port),
    },
    stdio: "ignore",
    windowsHide: true,
  });
  child = p;
  p.once("exit", () => {
    if (child === p) child = null;
  });
  p.once("error", () => {
    if (child === p) child = null;
  });
  try {
    if (p.pid) setPriority(p.pid, constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    // courtesy only
  }
  return "started";
}
export function stopServe() {
  child?.kill();
}
