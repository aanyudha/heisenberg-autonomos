import { pricing } from "./cost-store.js";
import { randomUUID, createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { freemem, cpus } from "node:os";
import { failed, verified } from "./incidents.js";
import { classify } from "./failure.js";
import { portfolio } from "./benchmark.js";
import { cfg, ml, risk } from "./config.js";
import { template, native } from "./template.js";
import { type Snapshot, verifiedTime } from "./analysis.js";
import type { Store } from "./store.js";
import { llmExecutionModel, llmPrediction } from "./llm-exec.js";
import {
  installed,
  worker,
  resources,
  type Info,
  type Prediction,
  type Reply,
  type Report,
  type Health,
} from "./mermaid-worker.js";
import { historyActions, type AcquireState, type History } from "./history.js";

export const sources = ["observed", "archive", "import", "synthetic"] as const;
export type Source = (typeof sources)[number];
export const actions = [
  "source",
  "doctor",
  "validate",
  "train",
  "compare",
  "evaluate",
  "pause",
  "resume",
  "cancel",
  "promote",
  "rollback",
  "predict",
  "advance",
  ...historyActions,
] as const;
export type Action = (typeof actions)[number];
export const workspace = createHash("sha256")
  .update(JSON.stringify(template))
  .digest("hex");
const hour = 3600000;
export const TRADE_LABEL = "triple-barrier net";
type Version = {
  id: string;
  hash: string;
  data: string;
  at: number;
  info: Info;
  automatic: boolean;
  checked?: number;
  promoted?: number;
  forward?: Reply["forward"];
};
type Job = {
  id: string;
  source: Source;
  op: string;
  start: number;
  progress: number;
  end?: number;
  error?: string;
  cpu?: number;
  beat?: number;
};
type Decision = Prediction & {
  source: Source;
  model: string;
  saved: number;
  message: string;
  stage?: "approved" | "candidate";
  research?: boolean;
  pips?: number;
  resolved?: number;
  move?: number;
  data: string;
};
type State = {
  info?: Info;
  active?: string;
  previous?: string;
  versions: Version[];
  cursor: number;
  lastAuto?: number;
  lastBar?: number;
  error?: string;
  integrity?: boolean;
  degraded?: boolean;
};
type Control = {
  action: Action;
  from?: number;
  to?: number;
  source?: Source;
  confirm?: boolean;
  version?: string;
  request: string;
  hours?: number;
};
export interface Provider {
  id: string;
  capabilities: string[];
  enabled: boolean;
  ready: boolean;
  issue?: string;
}
export function providers(ready: boolean, issue?: string): Provider[] {
  return [
    {
      id: "deterministic",
      capabilities: ["indicators", "risk"],
      enabled: true,
      ready: true,
    },
    {
      id: "mermaid",
      capabilities: ["train", "shadow", "evaluate"],
      enabled: ml.enabled,
      ready,
      issue,
    },
    {
      id: "openai",
      capabilities: cfg.chat ? ["advisory", "chat"] : ["advisory"],
      enabled: cfg.openai,
      ready: cfg.openai,
      issue: cfg.aiIssue || undefined,
    },
  ];
}
function state(s: Store, key: Source) {
  return s.get<State>("ml:" + key, { cursor: 2400, versions: [] });
}
function source(s: Store) {
  return s.get<Source>("ml:source", "observed");
}
function active(st: State) {
  return st.versions.find((v) => v.id === st.active);
}
function ref(v?: Version) {
  return v && { id: v.id, data: v.data, hash: v.hash };
}
// Only model-relevant strategy fields invalidate a model. Operational settings
// such as TRADING_MODE, UI colors or role labels are reported separately.
function validConfig() {
  return (
    cfg.symbol === "EURUSD" &&
    template.fast === 20 &&
    template.slow === 50 &&
    template.rsi === 14 &&
    template.atr === 14 &&
    template.low === 30 &&
    template.high === 70 &&
    template.timing === "M15" &&
    template.setup === "H1"
  );
}
// Section 60 M4. Model manifests are read once per id and hash: path
// resolution, integrity, schema, Python environment and lineage are reported
// from the file the Python loader would actually open.
type Manifest = {
  path: string;
  exists: boolean;
  hashMatches: boolean;
  source?: string;
  workspace?: string;
  schema?: number;
  versions?: Record<string, string>;
  lineage?: string;
  featureCount?: number;
  error?: string;
};
const manifests = new Map<string, Manifest>();
function manifest(v: Version): Manifest {
  const key = v.id + ":" + v.hash;
  const cached = manifests.get(key);
  if (cached) return cached;
  const path = resolve(ml.models, v.id + ".json");
  let result: Manifest;
  try {
    if (!/^[a-f0-9-]{36}$/.test(v.id) || !existsSync(path))
      result = {
        path,
        exists: false,
        hashMatches: false,
        error: "MODEL_MISSING",
      };
    else {
      const blob = readFileSync(path);
      const hashMatches =
        createHash("sha256").update(blob).digest("hex") === v.hash;
      const obj = JSON.parse(blob.toString("utf8")) as {
        source?: string;
        workspace?: string;
        schema?: number;
        versions?: Record<string, string>;
        lineage?: string;
        features?: unknown[];
      };
      result = {
        path,
        exists: true,
        hashMatches,
        source: obj.source,
        workspace: obj.workspace,
        schema: obj.schema,
        versions: obj.versions,
        lineage: obj.lineage,
        featureCount: Array.isArray(obj.features)
          ? obj.features.length
          : undefined,
        error: hashMatches ? undefined : "MODEL_INTEGRITY",
      };
    }
  } catch {
    result = {
      path,
      exists: true,
      hashMatches: false,
      error: "MODEL_UNREADABLE",
    };
  }
  manifests.set(key, result);
  return result;
}
// Fields inside the workspace fingerprint (SHA-256 of workspace.json). Only
// the first group changes features or labels; the second is cosmetic but is
// still part of the fingerprint, so editing it also requires a new candidate.
const MODEL_FIELDS = [
  "fast",
  "slow",
  "rsi",
  "low",
  "high",
  "atr",
  "setup",
  "timing",
] as const;
const COSMETIC_FIELDS = ["version", "fastColor", "slowColor", "roles"] as const;
function compatibility(
  st: State,
  health?: Health | null,
  key: Source = "observed",
) {
  const latest = st.versions[0];
  const activeVersion = active(st);
  const expected = {
    workspace,
    symbol: "EURUSD",
    fast: 20,
    slow: 50,
    rsi: 14,
    atr: 14,
    low: 30,
    high: 70,
    setup: "H1",
    timing: "M15",
  };
  const actual = {
    workspace: st.info?.workspace ?? null,
    symbol: cfg.symbol,
    fast: template.fast,
    slow: template.slow,
    rsi: template.rsi,
    atr: template.atr,
    low: template.low,
    high: template.high,
    setup: template.setup,
    timing: template.timing,
  };
  type Mismatch = {
    field: string;
    expected: unknown;
    actual: unknown;
    blocking: boolean;
    hint: string;
  };
  const mismatches: Mismatch[] = [];
  for (const k of Object.keys(expected) as (keyof typeof expected)[]) {
    // A dataset not yet validated has no workspace; that is VALIDATE_DATA.
    if (k === "workspace" && actual.workspace === null) continue;
    if (expected[k] !== actual[k])
      mismatches.push({
        field: "dataset." + k,
        expected: expected[k],
        actual: actual[k],
        blocking: true,
        hint:
          k === "workspace"
            ? "Validate data again for the current workspace. Previous datasets stay intact."
            : "Restore the approved strategy parameters or train a new candidate.",
      });
  }
  const models: Record<string, unknown> = {};
  for (const [label, model] of [
    ["latest", latest],
    ["active", activeVersion],
  ] as const) {
    if (!model) continue;
    const m = manifest(model);
    models[label] = {
      id: model.id,
      workspace: model.info.workspace,
      clock: model.info.clock ?? null,
      checked: !!model.checked,
      promoted: !!model.promoted,
      manifest: {
        path: m.path,
        exists: m.exists,
        hashMatches: m.hashMatches,
        schema: m.schema ?? null,
        source: m.source ?? null,
        versions: m.versions ?? null,
        featureCount: m.featureCount ?? null,
      },
    };
    const check = (
      field: string,
      exp: unknown,
      act: unknown,
      hint: string,
      blocking = true,
    ) => {
      if (JSON.stringify(exp) !== JSON.stringify(act))
        mismatches.push({
          field: label + "." + field,
          expected: exp,
          actual: act,
          blocking,
          hint,
        });
    };
    check(
      "workspace",
      workspace,
      model.info.workspace,
      "Train a new compatible candidate. Do not promote the old model.",
    );
    if (!m.exists)
      check(
        "file",
        "present",
        "missing",
        "Restore the model file from backups or train a new candidate.",
      );
    else {
      check(
        "integrity",
        model.hash,
        m.hashMatches ? model.hash : "different",
        "Restore the model file from backups. Do not edit model files.",
      );
      if (m.hashMatches) {
        check(
          "manifest.workspace",
          workspace,
          m.workspace ?? null,
          "Train a new compatible candidate.",
        );
        check(
          "manifest.schema",
          1,
          m.schema ?? null,
          "Train a new candidate with the current schema.",
        );
        check(
          "manifest.source",
          key,
          m.source ?? null,
          "Use the model with its own data source.",
        );
        if (health?.libraries)
          check(
            "manifest.python",
            health.libraries,
            m.versions ?? null,
            "The Python environment changed. Restore it with npm run mermaid:setup or train a new candidate.",
          );
      }
    }
    if (model.info.clock && model.info.clock !== "terminal session projection")
      check(
        "clock",
        "terminal session projection",
        model.info.clock,
        "Compare the stored time basis before using the model.",
        false,
      );
  }
  return {
    compatible: validConfig() && !mismatches.some((m) => m.blocking),
    expected: { ...expected, schema: 1, python: health?.libraries ?? null },
    actual,
    models,
    mismatches,
    fingerprint: {
      algorithm: "sha256(workspace.json)",
      value: workspace,
      templateId: template.id,
      modelFields: MODEL_FIELDS,
      cosmeticFields: COSMETIC_FIELDS,
    },
    paths: { data: ml.data, models: ml.models },
    // Operational settings never invalidate a model.
    operational: { mode: cfg.mode, mt5: cfg.mt5, native, shadow: true },
  };
}
export function degraded(rows: Decision[]) {
  const last = rows
    .filter((x) => x.pips !== undefined && x.action !== 0)
    .slice(0, 20);
  return last.length === 20 && last.reduce((a, b) => a + b.pips!, 0) < 0;
}
export function retrain(st: State, now: number) {
  const last = st.versions[0];
  return !!(
    ml.retrain &&
    ml.auto &&
    st.info?.ready &&
    (!last || (st.info.last > last.info.last && st.info.matured >= 24)) &&
    (now - Math.max(last?.at ?? 0, st.lastAuto ?? 0) >= 24 * hour ||
      (last &&
        st.info.source === "synthetic" &&
        st.info.last - last.info.last >= 24 * hour))
  );
}
function mermaidBlockers(
  st: State,
  key: Source,
  issue: string | undefined,
  compat: ReturnType<typeof compatibility>,
  ready: boolean,
  research: boolean,
  current: boolean,
  paused: boolean,
) {
  const out: {
    code: string;
    message: string;
    hint: string;
    severity: string;
  }[] = [];
  const add = (
    code: string,
    message: string,
    hint: string,
    severity = "danger",
  ) => out.push({ code, message, hint, severity });
  if (!ml.enabled)
    add(
      "DISABLED",
      "Mermaid is disabled in configuration.",
      "Enable AI_PROVIDER=mermaid and MERMAID_ENABLED=true.",
    );
  if (!validConfig())
    add(
      "WORKSPACE_INCOMPATIBLE",
      "Strategy configuration does not match the approved model schema.",
      "Restore the approved parameters or retrain a new candidate.",
    );
  for (const m of compat.mismatches.filter(
    (x) => x.blocking && x.field.startsWith("dataset."),
  ))
    add(
      "WORKSPACE_" + m.field.slice("dataset.".length).toUpperCase(),
      `Expected ${m.field} = ${String(m.expected)}, actual ${String(m.actual)}.`,
      m.hint,
    );
  if (
    validConfig() &&
    issue &&
    !["WORKSPACE_INCOMPATIBLE", "DISABLED"].includes(issue)
  )
    add(
      issue,
      "Mermaid engine is not ready: " + issue + ".",
      issue === "RUN_MERMAID_SETUP"
        ? "Run npm run mermaid:setup."
        : "Check diagnostics and retry the doctor action.",
    );
  if (!st.info)
    add(
      "VALIDATE_DATA",
      "No validated dataset is stored for this source.",
      "Open Data & Indicators and validate data.",
    );
  else if (!st.info.ready)
    add(
      "INSUFFICIENT_DATA",
      `Dataset is not ready: ${st.info.usable} eligible samples, missing ${st.info.missing.join(", ") || "none"}.`,
      "Complete history for all six frames and validate again.",
      "warning",
    );
  if (st.versions.length && !st.versions[0].checked)
    add(
      "MODEL_NOT_CHECKED",
      "Latest candidate has not been compared yet.",
      "Open Comparison and run Compare before predictions or promotion.",
    );
  for (const m of compat.mismatches.filter(
    (x) => x.blocking && !x.field.startsWith("dataset."),
  ))
    add(
      m.field.endsWith(".workspace")
        ? "MODEL_WORKSPACE_MISMATCH"
        : "MODEL_INCOMPATIBLE",
      `Expected ${m.field} = ${JSON.stringify(m.expected)}, actual ${JSON.stringify(m.actual)}.`,
      m.hint,
    );
  if (!st.active && st.versions[0]?.checked) {
    if (research)
      add(
        "CANDIDATE_RESEARCH_ONLY",
        "Shadow predictions come from the validated candidate as research only.",
        "Compare and promote manually for approved production predictions.",
        "info",
      );
    else
      add(
        "MANUAL_APPROVAL_REQUIRED",
        "No approved active model is active for production predictions.",
        "Open Model history and promote a reviewed candidate manually.",
        "warning",
      );
  }
  if (key === "observed" && !current)
    add(
      "MARKET_EVIDENCE_NOT_CURRENT",
      "Current observed market evidence is unavailable.",
      "Check MT5 health, tick freshness and HAObserver heartbeat.",
      "warning",
    );
  if (paused)
    add(
      "PAUSED",
      "Mermaid learning is paused.",
      "Resume learning to run automatic jobs.",
      "warning",
    );
  if (!ml.auto)
    add(
      "AUTO_LEARNING_OFF",
      "Automatic learning is off.",
      "Set MERMAID_AUTO_LEARNING=true for scheduled collection.",
      "warning",
    );
  if (ready && !out.some((x) => x.severity === "danger")) return out;
  return out;
}
// Section 60 M7: approved and candidate research tallies come from the
// stored prediction rows, so a counter can never mix the two populations.
function tally(s: Store, key: Source) {
  const counts = { predictions: 0, outcomes: 0 },
    researchCounts = { predictions: 0, outcomes: 0 };
  try {
    for (const row of s.db
      .prepare("SELECT body, resolved FROM mermaid_predictions WHERE source=?")
      .all(key) as { body: string; resolved: number | null }[]) {
      const d = JSON.parse(row.body) as { stage?: string; research?: boolean };
      const target =
        d.research || d.stage === "candidate" ? researchCounts : counts;
      target.predictions++;
      if (row.resolved !== null) target.outcomes++;
    }
  } catch {
    // Table not created yet in this profile: nothing recorded.
  }
  return { counts, researchCounts };
}
export function summary(s: Store, key = source(s)) {
  const st = state(s, key),
    v = active(st),
    job = s.get<Job | null>("ml:job", null),
    health = s.get<Health | null>("ml:health", null);
  const paused = s.get("ml:paused", false);
  const compat = compatibility(st, health, key);
  const activeVersion = active(st);
  const latestVersion = st.versions[0];
  const available = installed(),
    issue = !ml.enabled
      ? "DISABLED"
      : !validConfig()
        ? "WORKSPACE_INCOMPATIBLE"
        : activeVersion && activeVersion.info.workspace !== workspace
          ? "WORKSPACE_INCOMPATIBLE"
          : !available
            ? "RUN_MERMAID_SETUP"
            : st.error;
  const ready = !!(
    activeVersion &&
    st.integrity &&
    activeVersion.info.workspace === workspace &&
    !issue
  );
  const research =
    !activeVersion &&
    latestVersion &&
    !!latestVersion.checked &&
    latestVersion.info.workspace === workspace &&
    st.integrity !== false &&
    !issue;
  const evidence = s.get<{
    clock?: { at: number; status: string };
    identity?: boolean;
    reason?: string;
  } | null>("inspection", null);
  const at = evidence?.clock?.at;
  const current = !!(
    at &&
    evidence?.identity &&
    !evidence.reason &&
    evidence.clock?.status === "CURRENT" &&
    Date.now() >= at &&
    Date.now() - at <= 10000
  );
  const status =
    issue ??
    (ready
      ? "SHADOW_READY"
      : v
        ? "CHECK_INTEGRITY"
        : st.versions.length
          ? "CANDIDATE_ONLY"
          : st.info && !st.info.ready
            ? "INSUFFICIENT_DATA"
            : "UNTRAINED");
  const last = st.versions[0];
  return {
    provider: cfg.provider,
    global: cfg.ai,
    enabled: ml.enabled,
    installed: available,
    providers: providers(ready, issue),
    source: key,
    status,
    paused,
    shadow: true,
    execution: false,
    job,
    historyUnavailable: s.get("ml:historyUnavailable", false),
    history: s.get<AcquireState | null>("ml:history", null),
    health,
    cpuCount: cpus().length,
    freeMB: Math.floor(freemem() / 1048576),
    resources: resources(),
    auto: ml.auto,
    retrain: ml.retrain,
    low: ml.low,
    next: last ? Math.max(last.at, st.lastAuto ?? 0) + 24 * hour : null,
    needed: Math.max(
      0,
      last ? 24 - (st.info?.matured ?? 0) : 350 - (st.info?.usable ?? 0),
    ),
    trainingReady: !!(
      ml.enabled &&
      validConfig() &&
      available &&
      resources() &&
      st.info?.ready &&
      !st.info.missing.includes("H1") &&
      st.info.workspace === workspace
    ),
    predictionReady:
      (ready || !!research) &&
      key === "observed" &&
      current &&
      !!st.info?.latest &&
      !!st.info &&
      Date.now() >= st.info.last &&
      Date.now() - st.info.last < 90000 &&
      !paused &&
      ml.auto,
    productionPredictionReady:
      ready &&
      key === "observed" &&
      current &&
      !!st.info?.latest &&
      !!st.info &&
      Date.now() >= st.info.last &&
      Date.now() - st.info.last < 90000 &&
      !paused &&
      ml.auto,
    researchPredictionReady:
      !!research &&
      key === "observed" &&
      current &&
      !!st.info?.latest &&
      !!st.info &&
      Date.now() >= st.info.last &&
      Date.now() - st.info.last < 90000 &&
      !paused &&
      ml.auto,
    compatibility: compat,
    blockers: mermaidBlockers(
      st,
      key,
      issue,
      compat,
      ready,
      !!research,
      current,
      paused,
    ),
    active: st.active,
    previous: st.previous,
    candidate: last && !last.promoted ? last.id : null,
    versions: st.versions.slice(0, 30),
    info: st.info,
    degraded: st.degraded,
    cursor: st.cursor,
    integrity: st.integrity,
    latest: s.get<Decision | null>("ml:latest:" + key, null),
    ...tally(s, key),
    lastCheck: s.get<number | null>("ml:check", null),
  };
}
export async function check(s: Store) {
  const key = source(s),
    st = state(s, key),
    model = active(st) ?? st.versions[0];
  const pending = s.get<Job | null>("ml:job", null);
  if (pending && !pending.end && Date.now() - pending.start < 190000)
    return { ...summary(s), probe: "BUSY" };
  if (ml.enabled)
    try {
      const { answer } = await worker(
        { op: "doctor", source: key, workspace, model: ref(model) },
        new AbortController().signal,
      );
      s.set("ml:health", answer.health);
      s.set("ml:check", Date.now());
      if (model) st.integrity = answer.health.integrity;
      if (
        st.error?.startsWith("MODEL") ||
        [
          "DEPENDENCIES",
          "RUN_MERMAID_SETUP",
          "WORKER_FAILED",
          "IPC",
          "TIMEOUT",
        ].includes(st.error ?? "")
      )
        delete st.error;
    } catch (e) {
      if (e instanceof Error && e.message === "BUSY")
        return { ...summary(s), probe: "BUSY" };
      st.error = reason(e);
      st.integrity = false;
      s.set("ml:health", null);
    }
  const fresh = state(s, key);
  if (
    fresh.active === st.active &&
    fresh.versions[0]?.id === st.versions[0]?.id
  )
    s.set("ml:" + key, { ...fresh, error: st.error, integrity: st.integrity });
  return summary(s);
}
function reason(e: unknown) {
  return e instanceof Error && /^[A-Z_]{3,40}$/.test(e.message)
    ? e.message
    : "LOCAL_STORAGE";
}
// Account pins never cross the ML process boundary.
export class Mermaid {
  controller?: AbortController;
  running?: Promise<void>;
  history?: History;
  constructor(
    public s: Store,
    public notify = () => {},
    recover = true,
  ) {
    s.db
      .exec(`CREATE TABLE IF NOT EXISTS mermaid_jobs(id TEXT PRIMARY KEY, source TEXT, start INTEGER, body TEXT);
 CREATE TABLE IF NOT EXISTS mermaid_predictions(source TEXT, at INTEGER, body TEXT, resolved INTEGER, PRIMARY KEY(source,at));
 CREATE TABLE IF NOT EXISTS mermaid_models(id TEXT PRIMARY KEY, source TEXT, report TEXT);`);
    const job = s.get<Job | null>("ml:job", null);
    if (recover)
      for (const k of sources) {
        const st = state(s, k);
        if (st.active) {
          st.integrity = undefined;
          s.set("ml:" + k, st);
        }
      }
    if (recover && job && !job.end)
      this.record({ ...job, end: Date.now(), error: "INTERRUPTED" });
  }
  record(job: Job) {
    this.s.set("ml:job", job);
    this.s.db
      .prepare("INSERT OR REPLACE INTO mermaid_jobs VALUES(?,?,?,?)")
      .run(job.id, job.source, job.start, JSON.stringify(job));
  }
  decisions(key = source(this.s), pending = false): Decision[] {
    const rows = this.s.db
      .prepare(
        "SELECT body FROM mermaid_predictions WHERE source=? " +
          (pending ? "AND resolved IS NULL " : "") +
          "ORDER BY at DESC LIMIT 128",
      )
      .all(key) as { body: string }[];
    return rows.map((r) => JSON.parse(r.body));
  }
  report(id: string) {
    const row = this.s.db
      .prepare("SELECT report FROM mermaid_models WHERE source=? AND id=?")
      .get(source(this.s), id) as { report: string } | undefined;
    if (!row) return null;
    const report = JSON.parse(row.report) as Report;
    const latest = this.s.get<string | null>("ml:b:latest:" + id, null);
    if (latest) {
      const e = this.s.get<Report["evaluation"]>("ml:b:" + latest, undefined);
      if (e && e.id === latest && e.data === report.data_sha256) {
        report.evaluation = e;
        report.exits = e.exits;
      }
    }
    return report;
  }
  stop() {
    this.controller?.abort();
  }
  control(c: Control) {
    const s = this.s,
      key = source(s),
      st = state(s, key);
    if (c.action === "cancel") {
      this.stop();
      return;
    }
    if (c.action === "pause" || c.action === "resume") {
      s.set("ml:paused", c.action === "pause");
      s.log("mermaid", { action: c.action });
      if (c.action === "resume") this.flushHistory();
      this.notify();
      return;
    }
    if (s.db.prepare("SELECT 1 FROM mermaid_jobs WHERE id=?").get(c.request))
      return;
    const command = historyActions.find((a) => a === c.action);
    if (command) {
      if (!this.history || !ml.enabled || !validConfig())
        throw Error("DISABLED");
      this.history.control(command, c.from, c.to);
      return;
    }
    if (this.controller) throw Error("BUSY");
    if (
      key === "observed" &&
      ["train", "validate"].includes(c.action) &&
      this.history?.state().status === "running"
    )
      throw Error("BUSY");
    if (c.action === "source") {
      if (!c.source || !sources.includes(c.source)) throw Error("SOURCE");
      s.set("ml:source", c.source);
      s.log("mermaid", { source: c.source });
      this.notify();
      return;
    }
    if (!ml.enabled || !validConfig()) throw Error("DISABLED");
    if (
      this.s.get<string>("control", "running") === "stopped" &&
      !["doctor", "validate", "compare", "evaluate"].includes(c.action)
    )
      throw Error("STOPPED");
    if (
      c.action === "train" &&
      key === "synthetic" &&
      st.versions[0]?.data === st.info?.hash &&
      st.versions.length
    )
      throw Error("UNCHANGED_DATA");
    if (["promote", "rollback"].includes(c.action)) {
      const target = st.versions.find((v) => v.id === c.version);
      if (
        !c.confirm ||
        !target?.checked ||
        target.info.workspace !== workspace ||
        target.id === st.active ||
        (c.action === "rollback"
          ? target.id !== st.previous
          : target.id !== st.versions[0]?.id)
      )
        throw Error("APPROVAL_REQUIRED");
    }
    if (
      ["predict", "advance"].includes(c.action) &&
      (key !== "synthetic" || !st.active)
    )
      throw Error("SIMULATION_ONLY");
    if (["compare", "evaluate"].includes(c.action) && !st.versions.length)
      throw Error("UNTRAINED");
    this.launch(key, c.action, c.request, undefined, c.version, c.hours);
  }
  historyReady() {
    this.s.set("ml:validateHistory", true);
    this.flushHistory();
  }
  private flushHistory() {
    if (
      this.controller ||
      this.s.get("ml:historyUnavailable", false) ||
      !this.s.get("ml:validateHistory", false) ||
      this.s.get("ml:paused", false) ||
      this.s.get<string>("control", "running") !== "running" ||
      !ml.enabled ||
      !validConfig() ||
      this.history?.state().status === "running"
    )
      return;
    this.launch(
      "observed",
      "validate",
      randomUUID(),
      undefined,
      undefined,
      1,
      true,
    );
    this.s.set("ml:validateHistory", false);
  }
  observe(q: Snapshot, conflicts: string[]) {
    if (
      this.s.get<string>("control", "running") !== "running" ||
      !ml.enabled ||
      !validConfig() ||
      !cfg.mt5 ||
      this.s.get("ml:paused", false) ||
      !native ||
      !q.inspection.charts ||
      !q.inspection.identity ||
      q.inspection.classification !== "demo" ||
      !q.inspection.connected ||
      q.inspection.symbol !== cfg.symbol ||
      conflicts.length ||
      !verifiedTime(q, Date.now())
    )
      return;
    if (!ml.auto || this.controller) return;
    this.flushHistory();
    if (this.controller) return;
    this.history?.tick();
    const st = state(this.s, "observed");
    const at = q.frames.H1.at(-1)![0];
    if (st.lastBar === at) return;
    const last = this.s.get<Job | null>("ml:job", null);
    if (
      last?.op === "collect" &&
      last.error &&
      last.end &&
      Date.now() - last.end < 60000
    )
      return;
    this.launch("observed", "collect", randomUUID(), q);
  }
  launch(
    key: Source,
    action: Action | "collect",
    id: string,
    q?: Snapshot,
    version?: string,
    hours = 1,
    auto = false,
  ) {
    if (this.controller) throw Error("BUSY");
    const s = this.s,
      st = state(s, key),
      job: Job = {
        id,
        source: key,
        op: action,
        start: Date.now(),
        progress: 1,
      };
    const candidate = st.versions[0],
      champion = active(st);
    const researchCandidate =
      action === "collect" &&
      !champion &&
      candidate?.checked &&
      candidate.info.workspace === workspace &&
      st.integrity !== false
        ? candidate
        : undefined;
    const approval = action === "promote" || action === "rollback";
    const target = approval
      ? st.versions.find((v) => v.id === version)
      : action === "compare" || action === "evaluate"
        ? candidate
        : action === "doctor"
          ? (champion ?? candidate)
          : (champion ?? researchCandidate);
    const cursor = st.cursor + (action === "advance" ? hours : 0);
    const controller = new AbortController();
    s.db.transaction(() => {
      const other = s.get<Job | null>("ml:job", null);
      if (other && !other.end && Date.now() - other.start < 190000)
        throw Error("BUSY");
      this.record(job);
    })();
    this.controller = controller;
    this.notify();
    const op = approval ? "doctor" : action === "advance" ? "predict" : action;
    const payload = {
      op,
      source: key,
      cursor,
      workspace,
      previousHash: candidate?.data,
      since: candidate?.info.last,
      model: ref(["validate", "train"].includes(action) ? undefined : target),
      champion: ref(champion?.id === target?.id ? undefined : champion),
      pending: this.decisions(key, true).map((p) => p.at),
      risk,
      ...(key === "observed" ? pricing(this.s) : {}),
      symbol: cfg.symbol,
      snapshot: q && { frames: q.frames, rawTimes: q.rawTimes },
    };
    this.running = (async () => {
      let schedule = false;
      try {
        const {
          id: modelId,
          answer: r,
          cpu,
        } = await worker(payload, controller.signal, (pct) => {
          job.beat = Date.now();
          job.progress = pct ?? job.progress;
          s.set("ml:job", job);
          this.notify();
        });
        if (controller.signal.aborted || (auto && s.get("ml:paused", false)))
          throw Error("CANCELLED");
        s.db.transaction(() => {
          job.cpu = cpu;
          st.cursor = cursor;
          s.set("ml:health", r.health);
          s.set("ml:check", Date.now());
          if (
            approval ||
            op !== "doctor" ||
            st.error?.startsWith("MODEL") ||
            [
              "TIMEOUT",
              "DEPENDENCIES",
              "IPC",
              "RUN_MERMAID_SETUP",
              "WORKER_FAILED",
            ].includes(st.error ?? "")
          )
            delete st.error;
          if (r.evaluation) {
            const e = r.evaluation,
              version = action === "train" ? modelId : candidate?.id;
            if (
              !version ||
              key !== "observed" ||
              e.version !== 1 ||
              !/^[a-f0-9]{64}$/.test(e.id) ||
              e.model !== (action === "train" ? r.hash : candidate?.hash) ||
              e.data !== (action === "train" ? r.info?.hash : candidate?.data)
            )
              throw Error("EVALUATION_INTEGRITY");
            portfolio(e);
            const id = "ml:b:" + e.id;
            s.db
              .prepare("INSERT OR IGNORE INTO state(k,v) VALUES(?,?)")
              .run(id, JSON.stringify(e));
            s.set("ml:b:latest:" + version, e.id);
          }
          if (r.info) {
            if (key === "observed" && !r.info.ready && st.info?.ready !== false)
              s.alert(
                "Mermaid · INSUFFICIENT_DATA · Periksa cakupan dan validasi di Data & Indikator.",
              );
            st.info = r.info;
          }
          if (r.blocker === "STALE_MODEL") st.error = r.blocker;
          if (
            action === "collect" &&
            q &&
            (r.blocker ||
              !r.prediction ||
              (r.prediction && verifiedTime(q, Date.now())) ||
              !r.info?.latest ||
              Date.now() - (r.info?.last ?? 0) >= 90000)
          )
            st.lastBar = q.frames.H1.at(-1)![0];
          if (target && payload.model) st.integrity = r.health.integrity;
          if (approval && target && r.health.integrity) {
            st.previous = st.active;
            st.active = target.id;
            target.promoted = Date.now();
            st.degraded = false;
          }
          if (action === "train" && r.hash && r.report && r.info) {
            if (candidate?.data === r.info.hash) throw Error("UNCHANGED_DATA");
            r.info.matured = 0;
            st.versions.unshift({
              id: modelId,
              hash: r.hash,
              data: r.info.hash,
              at: Date.now(),
              info: r.info,
              automatic: auto,
            });
            s.db
              .prepare("INSERT INTO mermaid_models VALUES(?,?,?)")
              .run(modelId, key, JSON.stringify(r.report));
            s.alert(
              "Mermaid · " +
                key +
                " · Kandidat dan laporan tersedia. Tinjau sebelum persetujuan manual.",
            );
          }
          if (
            (action === "compare" || action === "evaluate") &&
            candidate &&
            r.forward
          ) {
            candidate.checked = Date.now();
            candidate.forward = r.forward;
          }
          verified(s, "mermaid:" + key + ":" + action);
          this.reconcile(key, st, r, q);
          job.end = Date.now();
          job.progress = 100;
          this.record(job);
          s.log("mermaid", {
            action,
            source: key,
            version: approval ? target?.id : st.versions[0]?.id,
            confirmed: approval,
            automatic: auto,
            job: id,
          });
          schedule =
            (["collect", "advance"].includes(action) ||
              (auto && action === "validate")) &&
            (key !== "observed" ||
              this.history?.state().status !== "running") &&
            s.get<string>("control", "running") === "running" &&
            retrain(st, Date.now()) &&
            !s.get("ml:paused", false) &&
            resources();
          if (schedule) st.lastAuto = Date.now();
          s.set("ml:" + key, st);
        })();
      } catch (e) {
        job.end = Date.now();
        job.error = reason(e);
        s.db.transaction(() => {
          const old = state(s, key);
          if (!["CANCELLED", "UNCHANGED_DATA", "BUSY"].includes(job.error!)) {
            old.error = job.error;
            if (job.error?.startsWith("MODEL")) old.integrity = false;
            if (action === "validate") delete old.info;
            if (action === "doctor") s.set("ml:health", null);
            if (action === "collect") {
              old.error = job.error;
              old.lastBar = undefined;
            }
            failed(s, "mermaid:" + key + ":" + action, {
              ...classify(job.error!),
              kind: "mermaid",
              reason: job.error!,
              message: "Mermaid · " + job.error + " · " + key,
            });
          }
          s.set("ml:" + key, old);
          this.record(job);
          s.log("mermaid", { action, error: job.error });
        })();
      } finally {
        this.controller = undefined;
        this.notify();
        if (schedule && !controller.signal.aborted)
          this.launch(
            key,
            "train",
            randomUUID(),
            undefined,
            undefined,
            1,
            true,
          );
        else if (!controller.signal.aborted) this.flushHistory();
      }
    })();
  }
  reconcile(key: Source, st: State, r: Reply, q?: Snapshot) {
    const s = this.s,
      counts = s.get("ml:counts:" + key, { predictions: 0, outcomes: 0 }),
      researchCounts = s.get("ml:research:" + key, {
        predictions: 0,
        outcomes: 0,
      });
    const pending = this.decisions(key, true);
    for (const [at, move, sell, buy] of r.outcomes ?? []) {
      const prev = pending.find((d) => d.at === at);
      if (!prev || !Number.isFinite(move)) continue;
      // Triple-barrier decisions are scored by their own simulated trade and
      // stay pending until its six bars have closed. Legacy decisions keep
      // the next-H1 move minus cost.
      const trade = prev.label === TRADE_LABEL;
      if (trade && !(Number.isFinite(sell) && Number.isFinite(buy))) continue;
      const row = {
        ...prev,
        resolved: Date.now(),
        move,
        pips: !prev.action
          ? 0
          : trade
            ? prev.action > 0
              ? buy
              : sell
            : prev.action * move - prev.cost,
      };
      if (
        s.db
          .prepare(
            "UPDATE mermaid_predictions SET body=?,resolved=? WHERE source=? AND at=? AND resolved IS NULL",
          )
          .run(JSON.stringify(row), row.resolved, key, at).changes
      ) {
        // Section 60 M7: approved and candidate research results never mix.
        if (prev.stage === "candidate" || prev.research)
          researchCounts.outcomes++;
        else counts.outcomes++;
        s.log("mermaid-outcome", {
          source: key,
          at,
          pips: row.pips,
          model: row.model,
        });
        if (s.get<Decision | null>("ml:latest:" + key, null)?.at === at)
          s.set("ml:latest:" + key, row);
      }
    }
    const p = r.prediction;
    const researchVersion =
      !st.active &&
      st.versions[0]?.checked &&
      st.versions[0].info.workspace === workspace &&
      st.integrity !== false
        ? st.versions[0]
        : undefined;
    const modelVersion = st.active
      ? st.versions.find((v) => v.id === st.active)
      : researchVersion;
    if (
      p &&
      modelVersion &&
      st.info &&
      (key === "synthetic" ||
        (key === "observed" &&
          q &&
          verifiedTime(q, Date.now()) &&
          p.at === q.frames.H1.at(-1)![0] + hour &&
          Date.now() >= p.at &&
          Date.now() - p.at < 90000 &&
          s.get<string>("control", "running") === "running"))
    ) {
      const votes = p.votes
        .map((n) => (n > 0 ? "naik" : n < 0 ? "turun" : "netral"))
        .join(", ");
      const message =
        "RSI H1 " +
        p.rsi.toFixed(2) +
        ". Suara model " +
        votes +
        ". " +
        (p.action ? "Dua atau lebih searah." : "Tidak ada dua suara searah.") +
        " Tanpa probabilitas terkalibrasi. " +
        (p.label === TRADE_LABEL
          ? "Dinilai dari trade simulasi SL 1,5 ATR, TP 2R, maksimal 6 H1."
          : "Evaluasi saat H1 berikutnya tutup.");
      const d: Decision = {
        ...p,
        message:
          (modelVersion && modelVersion.id === st.active
            ? "Approved shadow model. "
            : "Candidate research only. ") + message,
        source: key,
        saved: Date.now(),
        model: modelVersion?.id ?? st.active,
        data: st.info.hash,
        stage:
          modelVersion && modelVersion.id === st.active
            ? "approved"
            : "candidate",
        research: !(modelVersion && modelVersion.id === st.active),
      };
      if (
        s.db
          .prepare(
            "INSERT OR IGNORE INTO mermaid_predictions VALUES(?,?,?,NULL)",
          )
          .run(key, p.at, JSON.stringify(d)).changes
      ) {
        if (d.research) researchCounts.predictions++;
        else counts.predictions++;
        s.set("ml:latest:" + key, d);
        s.log("mermaid-shadow", d);
        const warning =
          p.drift ||
          degraded(
            this.decisions(key).filter((d) => d.model === modelVersion.id),
          );
        if (warning && !st.degraded) {
          st.degraded = true;
          s.alert(
            "Mermaid · " +
              key +
              " · perubahan fitur atau penurunan hasil. Tinjau model bayangan.",
          );
        }
      }
    }
    s.set("ml:counts:" + key, counts);
    s.set("ml:research:" + key, researchCounts);
  }
}
export type MermaidStatus = ReturnType<typeof summary>;
export type { Decision };
// Section 60 follow-up (owner decision 2026-12-19): the owner may select
// Mermaid as a demo signal source (filter or primary). Mermaid itself still
// has no order path: the runtime asks for the approved model's prediction and
// every risk, cost, pinning and revalidation rule applies unchanged. A model
// is eligible only when it was promoted manually, is intact and compatible,
// uses trade-scored labels and its majority decision beats a random side with
// profit factor above 1 after costs in both walk-forward and holdout.
export const EXECUTION_GATE = {
  profitFactor: 1,
  walkForwardTrades: 100,
  holdoutTrades: 30,
} as const;
type GateScore = {
  trades: number | null;
  profitFactor: number | null;
  precision: number | null;
  baselinePrecision: number | null;
  baselineProfitFactor: number | null;
};
export function executionModel(s: Store) {
  const st = state(s, "observed"),
    v = active(st);
  // Without a promoted model of this Mermaid, Large Language Mermaid serves
  // B and C under the same owner override.
  if (!v && ml.enabled) {
    const l = llmExecutionModel(s);
    if (l) return l;
  }
  const reasons: string[] = [];
  let walkForward: GateScore | null = null,
    holdout: GateScore | null = null,
    costSource: string | null = null;
  if (!ml.enabled || !validConfig()) reasons.push("MERMAID_DISABLED");
  if (!v) reasons.push("NO_APPROVED_MODEL");
  else {
    if (v.info.workspace !== workspace)
      reasons.push("MODEL_WORKSPACE_MISMATCH");
    const m = manifest(v);
    if (!m.exists || !m.hashMatches || st.integrity === false)
      reasons.push("MODEL_INTEGRITY");
    if (st.degraded) reasons.push("MODEL_DEGRADED");
    let report: Report | null = null;
    try {
      const row = s.db
        .prepare(
          "SELECT report FROM mermaid_models WHERE source='observed' AND id=?",
        )
        .get(v.id) as { report: string } | undefined;
      report = row ? (JSON.parse(row.report) as Report) : null;
    } catch {
      report = null;
    }
    if (!report) reasons.push("NO_REPORT");
    else {
      costSource = report.basis?.costSource ?? null;
      if (report.basis?.label !== TRADE_LABEL) reasons.push("LEGACY_LABELS");
      const pick = (x: unknown): GateScore => {
        const o = (x ?? {}) as {
          trades?: number;
          profitFactor?: number | null;
          precision?: number | null;
          baseline?: { precision?: number; profitFactor?: number };
        };
        return {
          trades: o.trades ?? null,
          profitFactor: o.profitFactor ?? null,
          precision: o.precision ?? null,
          baselinePrecision: o.baseline?.precision ?? null,
          baselineProfitFactor: o.baseline?.profitFactor ?? null,
        };
      };
      walkForward = pick(report.combined?.majority);
      holdout = pick(report.holdout?.scores?.majority);
      for (const [name, g, min] of [
        ["WALK_FORWARD", walkForward, EXECUTION_GATE.walkForwardTrades],
        ["HOLDOUT", holdout, EXECUTION_GATE.holdoutTrades],
      ] as const) {
        if ((g.trades ?? 0) < min) reasons.push(name + "_TRADES");
        if (!(Number(g.profitFactor) > EXECUTION_GATE.profitFactor))
          reasons.push(name + "_PROFIT_FACTOR");
        if (
          g.precision === null ||
          g.baselinePrecision === null ||
          !(g.precision > g.baselinePrecision)
        )
          reasons.push(name + "_NOT_BETTER_THAN_RANDOM");
      }
    }
  }
  // Owner override (2026-12-20): only the performance reasons (trade count,
  // profit factor, random-side comparison) can be waived, and only for the
  // exact promoted model the owner unlocked. Structural blocks (disabled,
  // no approved model, integrity, workspace, degraded, report, labels) stay.
  const performance = reasons.filter((r) => PERFORMANCE.test(r));
  const structural = reasons.filter((r) => !PERFORMANCE.test(r));
  const o = s.get<SignalOverride | null>("signalOverride", null);
  const overridden =
    !!o &&
    !!v &&
    o.model === v.id &&
    !structural.length &&
    !!performance.length;
  return {
    eligible: !reasons.length || overridden,
    passed: !reasons.length,
    overridable: !!v && !structural.length && !!performance.length,
    engine: "mermaid" as const,
    overridden,
    override: overridden ? o : null,
    model: v?.id ?? null,
    version: v?.id ?? null,
    reasons,
    walkForward,
    holdout,
    costSource,
    gate: EXECUTION_GATE,
  };
}
const PERFORMANCE = /_(TRADES|PROFIT_FACTOR|NOT_BETTER_THAN_RANDOM)$/;
export type SignalOverride = { model: string; at: number; by: "owner" };
// The approved prediction for the H1 bar that closed at `at`, or undefined
// while the shadow worker has not produced it yet.
export function executionPrediction(s: Store, at: number) {
  if (executionModel(s).engine === "llm") return llmPrediction(s, at);
  const st = state(s, "observed");
  const d = s.get<Decision | null>("ml:latest:observed", null);
  if (
    !d ||
    !st.active ||
    d.at !== at ||
    d.model !== st.active ||
    d.stage !== "approved" ||
    d.research ||
    d.label !== TRADE_LABEL ||
    ![-1, 0, 1].includes(d.action)
  )
    return undefined;
  return { action: d.action, model: d.model, at: d.at };
}
