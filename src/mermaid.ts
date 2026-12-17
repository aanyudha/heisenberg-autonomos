import { randomUUID, createHash } from "node:crypto";
import { freemem, cpus } from "node:os";
import { failed, verified } from "./incidents.js";
import { classify } from "./failure.js";
import { portfolio } from "./benchmark.js";
import { cfg, ml, risk } from "./config.js";
import { template, native } from "./template.js";
import { type Snapshot, verifiedTime } from "./analysis.js";
import type { Store } from "./store.js";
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
function validConfig() {
  return (
    cfg.mode === "observer" &&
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
export function summary(s: Store, key = source(s)) {
  const st = state(s, key),
    v = active(st),
    job = s.get<Job | null>("ml:job", null),
    health = s.get<Health | null>("ml:health", null);
  const paused = s.get("ml:paused", false);
  const available = installed(),
    issue = !ml.enabled
      ? "DISABLED"
      : !validConfig()
        ? "WORKSPACE_INCOMPATIBLE"
        : !available
          ? "RUN_MERMAID_SETUP"
          : st.error;
  const ready = !!(
    v &&
    st.integrity &&
    v.info.workspace === workspace &&
    !issue
  );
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
      ready &&
      key === "observed" &&
      current &&
      !!st.info?.latest &&
      !!st.info &&
      Date.now() >= st.info.last &&
      Date.now() - st.info.last < 90000 &&
      !paused &&
      ml.auto,
    active: st.active,
    previous: st.previous,
    candidate: last && !last.promoted ? last.id : null,
    versions: st.versions.slice(0, 30),
    info: st.info,
    degraded: st.degraded,
    cursor: st.cursor,
    integrity: st.integrity,
    latest: s.get<Decision | null>("ml:latest:" + key, null),
    counts: s.get("ml:counts:" + key, { predictions: 0, outcomes: 0 }),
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
function contractKey() {
  return (
    "ml:contract:" +
    createHash("sha256")
      .update(
        JSON.stringify([
          workspace,
          cfg.symbol,
          process.env.MT5_ACCOUNT_LOGIN,
          process.env.MT5_SERVER,
        ]),
      )
      .digest("hex")
  );
}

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
    const c = q.contract;
    if (
      c?.version === 1 &&
      c.symbol === cfg.symbol &&
      c.currency === "USD" &&
      c.at === q.at &&
      c.bid === q.bid &&
      c.ask === q.ask
    ) {
      const key = contractKey();
      const samples = this.s.get<NonNullable<Snapshot["contract"]>[]>(key, []);
      if (!samples.length || q.at - Number(samples.at(-1)?.at) >= 60000)
        this.s.set(key, [...samples.slice(-119), c]);
    }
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
    const approval = action === "promote" || action === "rollback";
    const target = approval
      ? st.versions.find((v) => v.id === version)
      : action === "compare" || action === "evaluate"
        ? candidate
        : action === "doctor"
          ? (champion ?? candidate)
          : champion;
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
      broker:
        key === "observed"
          ? this.s
              .get<NonNullable<Snapshot["contract"]>[]>(contractKey(), [])
              .at(-1)
          : undefined,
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
              !st.active ||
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
      counts = s.get("ml:counts:" + key, { predictions: 0, outcomes: 0 });
    const pending = this.decisions(key, true);
    for (const [at, move] of r.outcomes ?? []) {
      const prev = pending.find((d) => d.at === at);
      if (!prev || !Number.isFinite(move)) continue;
      const row = {
        ...prev,
        resolved: Date.now(),
        move,
        pips: prev.action ? prev.action * move - prev.cost : 0,
      };
      if (
        s.db
          .prepare(
            "UPDATE mermaid_predictions SET body=?,resolved=? WHERE source=? AND at=? AND resolved IS NULL",
          )
          .run(JSON.stringify(row), row.resolved, key, at).changes
      ) {
        counts.outcomes++;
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
    if (
      p &&
      st.active &&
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
        " Tanpa probabilitas terkalibrasi. Evaluasi saat H1 berikutnya tutup.";
      const d: Decision = {
        ...p,
        message,
        source: key,
        saved: Date.now(),
        model: st.active,
        data: st.info.hash,
      };
      if (
        s.db
          .prepare(
            "INSERT OR IGNORE INTO mermaid_predictions VALUES(?,?,?,NULL)",
          )
          .run(key, p.at, JSON.stringify(d)).changes
      ) {
        counts.predictions++;
        s.set("ml:latest:" + key, d);
        s.log("mermaid-shadow", d);
        const warning =
          p.drift ||
          degraded(this.decisions(key).filter((d) => d.model === st.active));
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
  }
}
export type MermaidStatus = ReturnType<typeof summary>;
export type { Decision };
