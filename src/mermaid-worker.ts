import { alignedSignal } from "./analysis.js";
import { spawn } from "node:child_process";
import fs, { mkdirSync, realpathSync } from "node:fs";
import { resolve, sep } from "node:path";
import { freemem } from "node:os";
import { randomUUID } from "node:crypto";
import { root, ml } from "./config.js";

export const interpreter = resolve(
  process.platform === "win32"
    ? ".venv-mermaid/Scripts/python.exe"
    : ".venv-mermaid/bin/python",
);
export const installed = () => fs.existsSync(interpreter);
export const resources = () => freemem() > (ml.low ? 1536 : 1024) * 1048576;
export type Score = {
  expectancy: number;
  trades: number;
  net_pips: number;
  coverage: number;
  wait: number;
  precision: number | null;
  recall: number | null;
  profitFactor: number | null;
  standardError: number | null;
  mean_per_trade: number | null;
  max_closed_drawdown_pips: number;
  // Triple-barrier reports (Section 60 follow-up). Absent in legacy reports.
  basis?: string;
  grossProfitFactor?: number | null;
  gross_per_trade?: number | null;
  cost_per_trade?: number | null;
  tradeStandardError?: number | null;
  baseline?: {
    precision: number | null;
    mean_per_trade: number | null;
    profitFactor: number | null;
    grossProfitFactor: number | null;
  };
  sides?: Record<string, Slice>;
  sessions?: Record<string, Slice>;
  exits?: Record<string, { share: number | null; mean: number | null }>;
  ambiguous?: number;
};
export type Slice = {
  trades: number;
  precision: number | null;
  mean_per_trade: number | null;
  profitFactor: number | null;
  grossProfitFactor: number | null;
};
export type WindowScore = {
  train_n: number;
  test_n: number;
  last_train_outcome_ms: number;
  first_test_decision_ms: number;
  last_test_decision_ms: number;
  scores: Record<string, Score>;
};
export type PathRow = [
  number,
  number,
  number,
  number[],
  [number, number | null][],
  [number, number | null][],
];
export type Evaluation = {
  id: string;
  data: string;
  model: string;
  version: number;
  pricing: Pricing;
  reason?: string;
  paths?: PathRow[];
  exits: Report["exits"];
  portfolioReason?: string;
  scenarios?: Record<
    string,
    Record<
      string,
      {
        gross: number;
        costs: number;
        net: number;
        active: number;
        usd: number | null;
      }
    >
  >;
};
export type Report = {
  evaluation?: Evaluation;
  basis?: {
    label: string;
    metric: string;
    stopATR: number;
    targetR: number;
    timeoutH1: number;
    ambiguous: string;
    costPips: number;
    costSource: string;
    classes: number[];
  };
  warnings?: string[];
  exitReason?: string | null;
  folds: WindowScore[];
  holdout: WindowScore;
  importance: [string, number][];
  features: string[];
  combined: Record<string, Score>;
  exits: Record<
    string,
    Record<
      string,
      {
        n: number;
        active: number;
        net: number;
        heldHours: number;
        usd: number | null;
        gross?: number;
        costs?: number;
        ambiguous?: number;
        excluded?: number;
        sequential?: {
          trades: number;
          usd: number;
          blocked: Record<string, number>;
        };
      }
    >
  > | null;
  params: Record<string, number | string | number[]>;
  libraries: Record<string, string>;
  data_sha256: string;
};
export type Health = {
  python: string;
  libraries: Record<string, string>;
  heartbeat: boolean;
  integrity: boolean;
};
export type Pricing = {
  configuration?: {
    revision: number;
    scenario: string;
    alternatives: { name: string; factor: number }[];
    sources: Record<string, string>;
  };
  broker?: Record<string, string | number | boolean | null> | null;
  spec?: Record<string, unknown>;
  reason?: string;
};
export type Info = {
  pricing?: Pricing;
  audit?: {
    inventory?: number;
    cap?: number;
    read?: number;
    duplicates?: number;
    omitted?: number;
    pending: number;
    missingSlots: number;
    irregular: number;
    purged?: number;
    holdout?: number;
    unscored?: number;
  };
  indicators?: {
    frame: string;
    count: number;
    opened: number;
    available: number;
    raw: number;
    usable: boolean;
    values: number[];
  }[];
  source: string;
  first: number;
  last: number;
  usable: number;
  matured: number;
  rows: number;
  rejected: number;
  missingByFrame?: Record<string, number>;
  flat?: number;
  reasons?: { warmup: number; gap: number; frames: number; path?: number };
  label?: string;
  total?: number;
  classified?: number;
  gaps: number;
  longGaps: number;
  missing: string[];
  classes: number[];
  ready: boolean;
  clock: string;
  hash: string;
  contract: Record<string, unknown> | null;
  cost: number;
  latest: boolean;
  workspace: string;
  basis: string;
};
export type Prediction = {
  at: number;
  next: number;
  cost: number;
  rsi: number;
  drift: boolean;
  votes: number[];
  action: number;
  trend: number;
  // "triple-barrier net": scored by the simulated six-bar trade.
  label?: string;
};
export type Reply = {
  evaluation?: Evaluation;
  blocker?: string;
  alignment?: number[][];
  health: Health;
  info?: Info;
  report?: Report;
  hash?: string;
  prediction?: Prediction;
  // [opening, H1 move] plus SELL and BUY net pips once the trade closed.
  outcomes?: number[][];
  forward?: { n: number; candidate?: Score; champion?: Score };
};
let locked = false;
export async function worker(
  input: Record<string, unknown>,
  signal: AbortSignal,
  onBeat: (pct?: number) => void = () => {},
) {
  if (locked) throw Error("BUSY");
  if (!installed()) throw Error("RUN_MERMAID_SETUP");
  if (!resources() && input.op === "train") throw Error("LOW_MEMORY");
  for (const dir of [ml.data, ml.models]) {
    mkdirSync(dir, { recursive: true });
    if (!realpathSync(dir).startsWith(realpathSync(root) + sep))
      throw Error("UNSAFE_STORAGE");
  }
  const id = randomUUID(),
    body = JSON.stringify({ ...input, id });
  if (Buffer.byteLength(body) > 1400000) throw Error("SIZE_LIMIT");
  locked = true;
  try {
    return await new Promise<{ id: string; answer: Reply; cpu: number }>(
      (ok, fail) => {
        const { SystemRoot, TEMP, TMP } = process.env;
        const child = spawn(
          interpreter,
          [
            "-I",
            "-u",
            resolve("python/mermaid/worker.py"),
            root,
            ml.data,
            ml.models,
          ],
          {
            windowsHide: true,
            env: {
              SystemRoot,
              TEMP,
              TMP,
              OMP_NUM_THREADS: "1",
              MKL_NUM_THREADS: "1",
              OPENBLAS_NUM_THREADS: "1",
              NUMEXPR_NUM_THREADS: "1",
              BLIS_NUM_THREADS: "1",
            },
          },
        );
        let buffer = "",
          done = false,
          beat = Date.now(),
          size = 0;
        const start = beat;
        const guard = setInterval(() => {
          if (Date.now() - beat > 20000 || Date.now() - start > 180000)
            finish("TIMEOUT");
          if (input.op === "train" && !resources()) finish("LOW_MEMORY");
        }, 1000);
        const cancel = () => finish("CANCELLED");
        function finish(error: string | null, result?: Reply, cpu = 0) {
          if (done) return;
          done = true;
          clearInterval(guard);
          signal.removeEventListener("abort", cancel);
          child.kill();
          if (error || !result) fail(Error(error ?? "IPC"));
          else ok({ id, answer: result, cpu });
        }
        signal.addEventListener("abort", cancel, { once: true });
        child.on("error", () => finish("WORKER_FAILED"));
        child.on("close", () => finish("WORKER_EXIT"));
        child.stdin.on("error", () => finish("IPC"));
        child.stderr.resume();
        child.stdout.setEncoding("utf8");
        child.stdout.on("data", (chunk: string) => {
          size += chunk.length;
          if (size > 1024000) return finish("SIZE_LIMIT");
          buffer += chunk;
          while (buffer.includes("\n")) {
            const n = buffer.indexOf("\n"),
              line = buffer.slice(0, n);
            buffer = buffer.slice(n + 1);
            try {
              const m = JSON.parse(line);
              if (m.id !== id) throw Error();
              beat = Date.now();
              if (m.beat === true) onBeat();
              else if (
                Number.isInteger(m.progress) &&
                m.progress >= 0 &&
                m.progress <= 100
              )
                onBeat(m.progress);
              else if (
                typeof m.error === "string" &&
                /^[A-Z_]{3,40}$/.test(m.error)
              )
                return finish(m.error);
              else {
                const r: Reply = m.result;
                if (!r?.health?.heartbeat || !Number.isFinite(m.cpu))
                  throw Error();
                if (
                  input.op !== "doctor" &&
                  (!r.info ||
                    r.info.source !== input.source ||
                    !Number.isSafeInteger(r.info.last) ||
                    !Number.isSafeInteger(r.info.usable) ||
                    !/^[a-f0-9]{64}$/.test(r.info.hash))
                )
                  throw Error();
                if (
                  input.op === "train" &&
                  (!r.report ||
                    r.report.data_sha256 !== r.info?.hash ||
                    r.report.folds.length !== 4 ||
                    !r.report.holdout.scores.majority ||
                    !/^[a-f0-9]{64}$/.test(r.hash ?? ""))
                )
                  throw Error();
                if (r.report && r.report.features.includes("M15.fast_atr")) {
                  if (!r.alignment || r.alignment.length !== r.info?.usable)
                    throw Error();
                  const view = (direction: number, rsi: number) => ({
                    direction,
                    rsi,
                    exhaustion: rsi <= 30 || rsi >= 70,
                  });
                  for (const [a, b, c, d, y] of r.alignment)
                    if (alignedSignal(view(a, b), view(c, d)) !== y)
                      return finish("ALIGNMENT_MISMATCH");
                  delete r.alignment;
                }
                const p = r.prediction;
                if (
                  p &&
                  (p.at !== r.info?.last ||
                    // Legacy predictions mature after one H1, triple-barrier
                    // predictions after their six-bar trade.
                    (p.label !== undefined && p.label !== "triple-barrier net") ||
                    p.next !==
                      p.at + (p.label === undefined ? 1 : 6) * 3600000 ||
                    p.votes.length !== 3 ||
                    ![p.action, p.trend, ...p.votes].every((x) =>
                      [-1, 0, 1].includes(x),
                    ) ||
                    !Number.isFinite(p.rsi))
                )
                  throw Error();
                return finish(null, r, m.cpu);
              }
            } catch {
              return finish("IPC");
            }
          }
        });
        if (signal.aborted) cancel();
        else child.stdin.end(body + "\n");
      },
    );
  } finally {
    locked = false;
  }
}
