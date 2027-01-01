// Large Language Mermaid (mermaid_py) monitoring: read-only.
// Reads the latest model manifest from <root>/mermaid_py and the loopback-only
// shadow API. Never sends orders, never changes risk or account state, and the
// app keeps working when the Python server is not running.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { root } from "./config.js";
import { readCalendar } from "./news.js";

const raw = process.env.LLM_PORT ?? "8765";
const port = /^\d{4,5}$/.test(raw) && +raw <= 65535 ? +raw : 8765;
export const base = () =>
  process.env.MERMAID_PY_DATA || join(root, "mermaid_py");
// Versions trained with the news schedule live in their own folder.
const versions = () => ["models-v2", "models"].map((n) => join(base(), n));
const latest = (dirs: string[]) => {
  for (const dir of dirs) {
    const id = readJson(join(dir, "latest.json"), 1024)?.id;
    if (typeof id === "string" && /^[a-f0-9]{12}$/.test(id)) {
      const m = readJson(join(dir, id + ".json"));
      if (m) return { id, m };
    }
  }
};

type Json = Record<string, unknown>;

function readJson(file: string, max = 2_000_000): Json | undefined {
  try {
    if (!existsSync(file) || statSync(file).size > max) return;
    return JSON.parse(readFileSync(file, "utf8")) as Json;
  } catch {
    return;
  }
}

// Position manager trained with each Mermaid model (manage-v1, 2026-12-31).
export type ManagerGate = { eligible: boolean; reasons: string[] };
export type ManagerRun = {
  seed: number;
  pips: number;
  pf: number | null;
  winsVsFixed: number;
};
// One test of a style: the repetitions and the five demo exit modes' total pips.
// A model trained by the runner has one test; the frozen check has one per entry seed.
export type ManagerTest = {
  entrySeed: string | null;
  runs: ManagerRun[];
  baselines: Record<string, number>;
};
const num = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
function managerTests(g: Json | undefined): ManagerTest[] {
  const run = (r: Json): ManagerRun => ({
    seed: num(r.seed) ?? 0,
    pips: num(r.pips) ?? 0,
    pf: num(r.pf),
    winsVsFixed: num(r.wins_vs_fixed) ?? 0,
  });
  const base = (b: unknown) =>
    Object.fromEntries(
      Object.entries((b ?? {}) as Json).filter(([, v]) => num(v) !== null),
    ) as Record<string, number>;
  const runs = g?.runs;
  if (Array.isArray(runs))
    return [
      {
        entrySeed: null,
        runs: (runs as Json[]).map(run),
        baselines: base(g?.baselines),
      },
    ];
  if (runs && typeof runs === "object")
    return Object.entries(runs as Record<string, Json[]>).map(([k, v]) => ({
      entrySeed: k,
      runs: Array.isArray(v) ? v.map(run) : [],
      baselines: base(((g?.baselines ?? {}) as Json)[k]),
    }));
  return [];
}
export function llmManager() {
  const found = latest([join(base(), "manage-v1")]);
  if (!found) return null;
  const g = (found.m.gate ?? {}) as Record<string, Partial<ManagerGate>>;
  const style = (k: string): ManagerGate => ({
    eligible: g[k]?.eligible === true,
    reasons: Array.isArray(g[k]?.reasons) ? (g[k]!.reasons as string[]) : [],
  });
  return {
    id: found.id,
    created: found.m.created as number | undefined,
    entryModel: found.m.entry_model as string | undefined,
    states: num(found.m.states),
    safe: style("safe"),
    big: style("big"),
    tests: {
      safe: managerTests(
        (found.m.gate as Json | undefined)?.safe as Json | undefined,
      ),
      big: managerTests(
        (found.m.gate as Json | undefined)?.big as Json | undefined,
      ),
    },
  };
}
export function llmManifest() {
  const found = latest(versions());
  if (!found) return;
  const { id, m } = found;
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

type Metrics = {
  trades?: number;
  pf?: number | null;
  precision?: number | null;
  random_precision?: number | null;
};
type Gate = {
  eligible?: boolean;
  wf_pf_wins?: number;
  wf_trades?: number;
  holdout_pf?: number | null;
  holdout_trades?: number;
};

// What the runner inside `serve` is doing now (idle, predicting, training).
export function llmActivity() {
  const st = readJson(join(base(), "status.json"), 200_000);
  if (!st) return null;
  const beat = Number(st.heartbeat ?? 0);
  return {
    ...st,
    alive: Date.now() - beat < 180_000 && st.state !== "stopped",
  };
}

// A training run started from the dashboard, in its own process.
export function llmLearn() {
  const st = readJson(join(base(), "learn.json"), 200_000) as
    | {
        state: string;
        detail?: string;
        progress?: number | null;
        heartbeat?: number;
      }
    | undefined;
  if (!st) return null;
  const busy = !["done", "error"].includes(st.state);
  return busy && Date.now() - Number(st.heartbeat ?? 0) > 1_800_000
    ? { ...st, state: "error", detail: "INTERRUPTED" }
    : st;
}

// One row per trained version, oldest first: learning progress over time.
export function llmVersions() {
  const files = versions().flatMap((dir) => {
    try {
      return readdirSync(dir)
        .filter((n) => /^[a-f0-9]{12}\.json$/.test(n))
        .map((n) => join(dir, n));
    } catch {
      return [];
    }
  });
  return files
    .map((file) => readJson(file))
    .filter((m): m is Json => !!m)
    .map((m) => {
      const g = (m.gate ?? {}) as Gate;
      const folds = (m.folds ?? {}) as Record<string, Json>;
      const ho = (folds.holdout?.transformer ?? {}) as Metrics;
      const hist = ((m.final as Json | undefined)?.history ?? []) as {
        val_loss: number;
      }[];
      const d = (m.data ?? {}) as Json;
      return {
        id: String(m.id),
        created: Number(m.created),
        backend: m.backend,
        h1: d.h1 ?? null,
        decisions: d.decisions ?? null,
        dataEnd: d.last ?? null,
        wfWins: g.wf_pf_wins ?? null,
        wfTrades: g.wf_trades ?? null,
        holdoutPF: g.holdout_pf ?? null,
        holdoutTrades: g.holdout_trades ?? null,
        holdoutPrecision: ho.precision ?? null,
        randomPrecision: ho.random_precision ?? null,
        valLoss: hist.length ? Math.min(...hist.map((h) => h.val_loss)) : null,
        eligible: !!g.eligible,
        arch: archOf(m),
        activated: m.activated !== false,
      };
    })
    .sort((a, b) => a.created - b.created)
    .slice(-30);
}

type Prediction = {
  model: string;
  decisionTime: number;
  action: "BUY" | "SELL" | "SKIP";
  probabilities: Record<string, number>;
  outcome: null | {
    status: string;
    label?: string;
    correct?: boolean;
    pips?: number | null;
    buyPips?: number;
    sellPips?: number;
  };
};

// Shadow predictions against what really happened (six-bar trade).
export function llmShadow() {
  const raw = (() => {
    try {
      const f = join(base(), "predictions.json");
      if (!existsSync(f) || statSync(f).size > 5_000_000) return [];
      return JSON.parse(readFileSync(f, "utf8")) as Prediction[];
    } catch {
      return [];
    }
  })();
  const done = raw.filter((p) => p.outcome?.status === "done");
  const trades = done.filter((p) => p.action !== "SKIP");
  const pnl = trades.map((p) => Number(p.outcome?.pips ?? 0));
  const win = pnl.filter((x) => x > 0).reduce((a, b) => a + b, 0);
  const loss = -pnl.filter((x) => x < 0).reduce((a, b) => a + b, 0);
  const both = done.flatMap((p) => [
    Number(p.outcome?.buyPips ?? 0),
    Number(p.outcome?.sellPips ?? 0),
  ]);
  return {
    logged: raw.length,
    resolved: done.length,
    pending: raw.filter((p) => !p.outcome).length,
    skipped: raw.filter((p) => p.outcome && p.outcome.status !== "done").length,
    accuracy: done.length
      ? done.filter((p) => p.outcome?.correct).length / done.length
      : null,
    trades: trades.length,
    precision: trades.length
      ? pnl.filter((x) => x > 0).length / trades.length
      : null,
    randomPrecision: both.length
      ? both.filter((x) => x > 0).length / both.length
      : null,
    pf: loss > 0 ? win / loss : null,
    pips: pnl.reduce((a, b) => a + b, 0),
    recent: raw.slice(-25).reverse(),
  };
}

// How far the current model is from the gate, and an honest lower bound on
// when the trade-count conditions can be met at today's signal rate. Profit
// factor cannot be forecast: it is reported, never extrapolated.
export function llmReadiness(m: ReturnType<typeof llmManifest>) {
  if (!m) return null;
  const g = (m.gate ?? {}) as Gate;
  const folds = m.folds as {
    name: string;
    test?: number;
    transformer?: Metrics;
  }[];
  const wf = folds.filter((f) => f.name.startsWith("wf"));
  const ho = folds.find((f) => f.name === "holdout");
  const wfTest = wf.reduce((a, f) => a + Number(f.test ?? 0), 0);
  const wfRate = wfTest ? Number(g.wf_trades ?? 0) / wfTest : 0;
  const hoRate = ho?.test ? Number(g.holdout_trades ?? 0) / ho.test : 0;
  const n = Number((m.data as Json | undefined)?.decisions ?? 0);
  const needed =
    wfRate > 0 && hoRate > 0
      ? Math.max(100 / (wfRate * 0.64), 30 / (hoRate * 0.2))
      : null;
  const extra = needed === null ? null : Math.max(0, Math.ceil(needed - n));
  const majority = wf.length ? Math.floor(wf.length / 2) + 1 : 3;
  const wfPrec = wf.filter(
    (f) =>
      f.transformer?.precision != null &&
      f.transformer?.random_precision != null &&
      f.transformer.precision > f.transformer.random_precision,
  ).length;
  const hoM = (ho?.transformer ?? {}) as Metrics;
  return {
    eligible: !!g.eligible,
    checks: [
      {
        key: "wfPF",
        value: g.wf_pf_wins ?? 0,
        target: majority,
        ok: (g.wf_pf_wins ?? 0) >= majority,
      },
      {
        key: "holdoutPF",
        value: g.holdout_pf ?? null,
        target: 1,
        ok: Number(g.holdout_pf) > 1,
      },
      {
        key: "wfTrades",
        value: g.wf_trades ?? 0,
        target: 100,
        ok: (g.wf_trades ?? 0) >= 100,
      },
      {
        key: "holdoutTrades",
        value: g.holdout_trades ?? 0,
        target: 30,
        ok: (g.holdout_trades ?? 0) >= 30,
      },
      {
        key: "wfPrecision",
        value: wfPrec,
        target: majority,
        ok: wfPrec >= majority,
      },
      {
        key: "holdoutPrecision",
        value: hoM.precision ?? null,
        target: hoM.random_precision ?? null,
        ok:
          hoM.precision != null &&
          hoM.random_precision != null &&
          hoM.precision > hoM.random_precision,
      },
    ],
    decisions: n,
    extraDecisions: extra,
    // About 120 H1 candles per trading week.
    weeks: extra === null ? null : Math.ceil(extra / 120),
  };
}

// Lessons from the strategy A backtest: which trend signals look worth taking.
export function llmLessons() {
  const found = latest(["meta-v2", "meta"].map((n) => join(base(), n)));
  if (!found) return null;
  const { id, m } = found;
  const later = (() => {
    try {
      const f = join(base(), "meta-predictions.json");
      if (!existsSync(f) || statSync(f).size > 5_000_000) return [];
      return JSON.parse(readFileSync(f, "utf8")) as {
        take: boolean;
        pips: number;
      }[];
    } catch {
      return [];
    }
  })();
  const taken = later.filter((p) => p.take);
  const folds = (m.folds ?? {}) as Record<
    string,
    { start: number; end: number; transformer: Metrics & { signals: number } }
  >;
  return {
    id,
    created: Number(m.created),
    data: m.data as {
      signals: number;
      wins: number;
      room: number;
      first: number;
      last: number;
    },
    layers: ((m.config as Json | undefined)?.model as Json | undefined)
      ?.n_layers,
    gate: m.gate as { eligible: boolean; reasons: string[] },
    insights: (m.insights ?? []) as {
      group: "side" | "room" | "spread" | "news";
      key: string;
      signals: number;
      pf: number | null;
      win: number | null;
    }[],
    folds: Object.entries(folds).map(([name, f]) => ({
      name,
      start: f.start,
      end: f.end,
      signals: f.transformer.signals,
      taken: f.transformer.trades ?? 0,
      pf: f.transformer.pf ?? null,
      allPf: (f.transformer as { random_pf?: number | null }).random_pf ?? null,
    })),
    // Signals that appeared only after the judging version was trained.
    later: {
      signals: later.length,
      taken: taken.length,
      pips: taken.reduce((a, p) => a + p.pips, 0),
      allPips: later.reduce((a, p) => a + p.pips, 0),
    },
  };
}

// Signal brain of a manifest: old manifests have no arch and are transformers.
export function archOf(m: Json | undefined): string {
  const a =
    m?.arch ??
    ((m?.config as Json | undefined)?.model as Json | undefined)?.arch;
  return typeof a === "string" && /^[a-z]{2,16}$/.test(a) ? a : "transformer";
}
const nums = (v: unknown) =>
  Array.isArray(v) ? v.map((x) => (typeof x === "boolean" ? x : num(x))) : [];

// Architecture card on Mermaid Logic (1 Jan 2027): what the active model and the
// newest trained model contain, the frozen-data test of each part and the news file.
// Read-only; nothing here is used for trading decisions.
export function llmArchitecture() {
  const dir = join(base(), "models-v2");
  const act = latest(versions());
  const tid = readJson(join(dir, "trained.json"), 1024)?.id;
  const trained =
    typeof tid === "string" && /^[a-f0-9]{12}$/.test(tid)
      ? readJson(join(dir, tid + ".json"))
      : undefined;
  const brief = (m: Json | undefined) => {
    if (!m) return null;
    const g = (m.gate ?? {}) as Gate & { reasons?: string[] };
    const folds = (m.folds ?? {}) as Record<string, Json>;
    const stack = (m.stack ?? null) as Json | null;
    return {
      id: String(m.id),
      arch: archOf(m),
      created: num(m.created),
      activated: m.activated !== false,
      eligible: !!g.eligible,
      reasons: Array.isArray(g.reasons) ? g.reasons.map(String) : [],
      wfWins: num(g.wf_pf_wins),
      holdoutPF: num(g.holdout_pf),
      holdoutTrades: num(g.holdout_trades),
      news: stack ? ((stack.news ?? null) as Json | null) : null,
      folds: Object.entries(folds).map(([name, f]) => {
        const b = (f.brains ?? {}) as Record<string, Metrics>;
        return {
          name,
          pf: num((f.transformer as Metrics | undefined)?.pf),
          trades: num((f.transformer as Metrics | undefined)?.trades),
          judged: f.judged === true,
          guardUnknown: num(f.guard_unknown),
          transformerPF: num(b.transformer?.pf),
          gruPF: num(b.gru?.pf),
          averagePF: num(b.average?.pf),
        };
      }),
    };
  };
  const sum = readJson(join(base(), "brains", "summary.json"), 200_000);
  const parts = (sum?.parts ?? {}) as Record<string, Json>;
  const research = sum
    ? {
        kind: String(sum.kind ?? ""),
        seeds: nums(sum.seeds) as number[],
        parts: Object.fromEntries(
          Object.entries(parts).map(([k, v]) => [
            k,
            Object.fromEntries(
              Object.entries(v ?? {}).map(([f, a]) => [f, nums(a)]),
            ),
          ]),
        ) as Record<string, Record<string, (number | boolean | null)[]>>,
        time: Object.fromEntries(
          Object.entries((sum.time ?? {}) as Json).map(([k, v]) => [
            k,
            Array.isArray(v) ? nums(v) : num(v),
          ]),
        ),
      }
    : null;
  const raw = readJson(
    join(base(), "..", "news", "raw", "fred-first-release.json"),
    2_000_000,
  );
  let latestRelease: number | null = null;
  let releases = 0;
  const now = Date.now();
  const calendar = readCalendar()?.events ?? [];
  const series: NewsSeries[] = [];
  for (const [name, v] of Object.entries(
    (raw?.series ?? {}) as Record<string, Json>,
  )) {
    let last: Json | null = null;
    let count = 0;
    for (const r of (Array.isArray(v?.rows) ? v.rows : []) as Json[]) {
      const at = num(r.at);
      if (at == null || r.missing) continue;
      releases++;
      count++;
      if (latestRelease == null || at > latestRelease) latestRelease = at;
      if (!last || at > (num(last.at) ?? 0)) last = r;
    }
    if (!/^[A-Za-z ]{2,32}$/.test(name)) continue;
    const next = calendar.find(
      (e) => e.currency === "USD" && e.name === name && e.at > now,
    );
    series.push({
      name,
      count,
      at: last ? num(last.at) : null,
      period: last && typeof last.period === "string" ? last.period : null,
      value: last ? num(last.value) : null,
      prevPeriod:
        last && typeof last.prev_period === "string" ? last.prev_period : null,
      prev: last ? num(last.prev) : null,
      next: next?.at ?? null,
    });
  }
  return {
    planned: "stack",
    active: brief(act?.m),
    trained: brief(trained),
    research,
    news: {
      available: !!raw,
      releases,
      latest: latestRelease,
      series,
      calendarChecked: readCalendar()?.checked ?? null,
      checked: num(raw?.checked) ?? num(raw?.created),
      error: typeof raw?.error === "string" ? raw.error : null,
      errorAt: num(raw?.errorAt),
    },
  };
}

// Latest US first release per series (ALFRED file downloaded once with the owner's
// approval; not refreshed automatically) and the next scheduled release.
export type NewsSeries = {
  name: string;
  count: number;
  at: number | null;
  period: string | null;
  value: number | null;
  prevPeriod: string | null;
  prev: number | null;
  next: number | null;
};

// Neuron values of the active model for the Mermaid Logic animation (serve /explain).
// Display only: the signal and the app never read it.
export async function llmExplain() {
  const health = await api("/health", 1500);
  if (!health) return { error: "OFFLINE" };
  return (await api("/explain", 20000)) ?? { error: "OFFLINE" };
}

export async function llmStatus() {
  const health = await api("/health", 1500);
  const signal = health ? await api("/signal", 15000) : undefined;
  const model = llmManifest() ?? null;
  return {
    name: "Large Language Mermaid",
    mode: "shadow",
    authority: "none",
    api: { online: !!health, port },
    activity: llmActivity(),
    learn: llmLearn(),
    model,
    readiness: llmReadiness(model ?? undefined),
    versions: llmVersions(),
    shadow: llmShadow(),
    lessons: llmLessons(),
    manager: llmManager(),
    architecture: llmArchitecture(),
    signal: signal ?? null,
    checked: Date.now(),
  };
}
