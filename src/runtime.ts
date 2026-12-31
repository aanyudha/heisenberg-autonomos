import { randomUUID } from "node:crypto";
import { decision, move, closed } from "./lifecycle.js";
import { type Policy, policies } from "./engine.js";
import type { Mermaid } from "./mermaid.js";
import {
  Cycle,
  review,
  evaluate,
  positionStatus,
  type Review,
} from "./workflow.js";
import { template, prepare, native } from "./template.js";
import { Feed, cadence, period, evidence } from "./feed.js";
import {
  clockEvidence,
  timeFailure,
  verifiedClock,
  verifiedTime,
  type Snapshot,
} from "./analysis.js";
import { identity } from "./demo.js";
import { simulate } from "./experiments.js";
import { Demo } from "./demo.js";
import { Store } from "./store.js";
import { cfg, risk, symbolFile } from "./config.js";
import { instrumentNames } from "./instrument.js";
import { renameSync, writeFileSync } from "node:fs";
import { observeCosts } from "./cost-store.js";
import { executionModel } from "./mermaid.js";
import { selectedSource, signalSources } from "./signal.js";
import { isManagerPolicy, managerGate } from "./llm-exec.js";
import { llmManager } from "./llm.js";
import { FeedError, Bridge } from "./bridge.js";
import {
  type Quote,
  initial,
  step,
  metrics,
  indicators,
  validate,
} from "./engine.js";
import { advise, inspectVision } from "./ai.js";
import { backup, reports } from "./files.js";
import {
  failed,
  recordFailures,
  reliability,
  open,
  verified,
  startup,
  retry,
} from "./incidents.js";
import { classify, causes } from "./failure.js";
import { isFuture, isStale } from "./time.js";
export class Runtime {
  bridge = new Bridge();
  feed: Feed;
  private polling = false;
  private previousStart?: number;
  private due?: number;
  private skips = 0;
  private generation = 0;
  private lastTick?: number;
  private lastResponse?: number;
  private gap?: string;
  private conflicts: string[] = [];
  private lastCheck?: number;
  maintenance?: Promise<void>;
  private nextMaintenance = 0;
  private retryDelay = 0;
  get priority() {
    return (
      cfg.mt5 &&
      (this.polling ||
        (this.due !== undefined && this.due - performance.now() < 250))
    );
  }
  mode = cfg.mode === "paper" ? "paper" : "observer";
  get policy() {
    return this.s.get<Policy>("management", "fixed");
  }
  // Owner-approved standing demo authorization (2026-12-19): one
  // Prepare → Confirm → Start keeps the pinned demo trading until Stop,
  // Start Observer, Start Paper, Emergency Stop, an account change, an
  // uncertain order or a restart (memory only, so startup stays Observer).
  // Each entry is still armed for at most five minutes and only while every
  // readiness, cost, risk and exposure check passes.
  session?: { since: number; binding: string };
  endSession(reason: string) {
    if (!this.session) return;
    this.session = undefined;
    this.s.log("demo-session", { action: "end", reason });
  }
  // Called each verified demo cycle before execution.
  continueSession() {
    const s = this.s,
      session = this.session;
    if (!session) return;
    if (session.binding !== identity())
      return this.endSession("ACCOUNT_CHANGED");
    const state = s.get<{ state: string } | null>("lifecycle", null)?.state;
    if (state === "ENTRY_UNCERTAIN") return this.endSession("UNCERTAIN");
    const exposed = !!s.get("intent", null) || !!s.get("managed", null);
    // The post-trade pause is lifted automatically inside a session; loss
    // cooldown, streak, daily, weekly and drawdown limits still apply.
    if (
      !exposed &&
      state === "COOLDOWN" &&
      s.get<string>("control", "running") === "paused"
    ) {
      s.set("control", "running");
      s.log("control", {
        action: "resume",
        automatic: true,
        reason: "session",
      });
    }
    const managed = s.get<{ source?: string } | null>("managed", null);
    if (managed && managed.source !== "technical")
      this.demo.extendManagement(Date.now() + 300000);
    if (!this.prepared && !this.armed && !exposed && this.ready()) {
      this.mode = "demo";
      this.demo.authorize(Date.now() + 300000);
    }
  }
  select(mode: string) {
    if (
      !["paper", "observer"].includes(mode) ||
      this.s.get<string>("control", "running") === "stopped" ||
      (mode === "paper" &&
        (this.s.get("managed", null) || this.s.get("intent", null)))
    )
      throw Error("Unavailable");
    this.disarm();
    this.endSession(mode === "paper" ? "PAPER" : "OBSERVER");
    this.demo.revokeManagement();
    this.mode = mode;
    this.s.log("operation", { mode });
  }
  setSignalSource(value: string) {
    if (
      !(signalSources as readonly string[]).includes(value) ||
      (value !== "trend" && !executionModel(this.s).eligible) ||
      this.s.get("intent", null) ||
      this.s.get("managed", null) ||
      this.s.get("paper", initial()).position
    )
      throw Error("Unavailable");
    this.disarm();
    this.s.set("signalSource", value);
    this.s.log("signal-source", { source: value });
    // Mermaid styles belong to source C; other sources return to Fixed SL/TP.
    if (value !== "mermaid" && isManagerPolicy(this.policy)) {
      this.s.set("management", "fixed");
      this.s.log("management", { policy: "fixed", reason: "source" });
    }
  }
  // Owner-only override of the Mermaid performance gate for B/C. Bound to the
  // promoted model id; risk limits, SL/TP, costs and account pinning are not
  // touched. Turning it off returns the source to A (trend).
  setSignalOverride(value: string) {
    const exposed =
      this.s.get("intent", null) ||
      this.s.get("managed", null) ||
      this.s.get("paper", initial()).position;
    const g = executionModel(this.s);
    if (exposed) throw Error("Unavailable");
    if (value === "off") {
      this.disarm();
      this.s.set("signalOverride", null);
      if (selectedSource(this.s) !== "trend")
        this.s.set("signalSource", "trend");
      this.s.log("signal-override", {
        enabled: false,
        by: "owner",
        model: g.model,
      });
      return;
    }
    if (!g.overridable || value !== "on:" + g.model) throw Error("Unavailable");
    this.disarm();
    const o = {
      model: g.model as string,
      at: Date.now(),
      by: "owner" as const,
    };
    this.s.set("signalOverride", o);
    this.s.log("signal-override", {
      enabled: true,
      ...o,
      reasons: g.reasons,
      walkForwardPF: g.walkForward?.profitFactor ?? null,
      holdoutPF: g.holdout?.profitFactor ?? null,
    });
  }
  setPolicy(value: string) {
    if (
      !policies.includes(value as Policy) ||
      (isManagerPolicy(value) &&
        (selectedSource(this.s) !== "mermaid" ||
          !managerGate(value).eligible)) ||
      this.s.get("intent", null) ||
      this.s.get("managed", null) ||
      this.s.get("paper", initial()).position
    )
      throw Error("Unavailable");
    this.disarm();
    this.s.set("management", value);
    this.s.log("management", { policy: value });
  }
  // The owner's instrument choice for the next start. Refused while anything
  // is open or armed, so no position is left behind on the other instrument.
  setInstrument(value: string) {
    const demo = this.s.get<{ positions?: number; pending?: number } | null>(
      "demo",
      null,
    );
    if (
      !(instrumentNames as string[]).includes(value) ||
      this.armed ||
      this.prepared ||
      this.s.get("intent", null) ||
      this.s.get("managed", null) ||
      this.s.get("paper", initial()).position ||
      demo?.positions ||
      demo?.pending
    )
      throw Error("Unavailable");
    const tmp = symbolFile + "." + process.pid + ".tmp";
    writeFileSync(tmp, JSON.stringify({ symbol: value, at: Date.now() }));
    renameSync(tmp, symbolFile);
    this.s.log("instrument", { next: value, active: cfg.symbol });
  }
  disarm() {
    this.prepared = undefined;
    this.demo.armed = false;
    if (this.mode === "demo") this.mode = "observer";
  }
  connected = false;
  timer?: NodeJS.Timeout;
  request?: AbortController;
  ended = false;
  lastAI = 0;
  failures = 0;
  demo: Demo;
  get armed() {
    return this.demo.armed;
  }
  prepared?: {
    token: string;
    expires: number;
    binding: string;
    preview?: Review;
    confirmed: boolean;
  };
  // Why the demo cannot be prepared now; empty when it can.
  notReady() {
    const r = this.s.get<Review | null>("analysis", null);
    const why: string[] = [];
    if (this.mode === "paper") why.push("paper");
    if (cfg.mode !== "demo" || !native) why.push("config");
    if (!this.connected) why.push("connection");
    if (!r) return [...why, "analysis"];
    if (!r.inspection.charts) why.push("charts");
    if (r.conflicts.length) why.push("conflicts");
    if (!r.inspection.trading) why.push("permission");
    if (r.execution.blocks.length) why.push("costs");
    // An open position (also a manual one) no longer blocks starting: the
    // session keeps running and new entries wait until it closes.
    if (Date.now() > r.execution.expires) why.push("expired");
    if (this.s.get<string>("control", "running") !== "running")
      why.push("control");
    if (
      this.s.get("intent", null) ||
      this.s.get("managed", null) ||
      this.s.get("paper", initial()).position
    )
      why.push("pending");
    if (this.s.get("clockBlocked", true)) why.push("clock");
    return why;
  }
  ready() {
    return this.notReady().length === 0;
  }
  async authorize(action: string, token: string) {
    const s = this.s;
    if (!this.ready()) throw Error("Unavailable");
    if (action === "prepare-demo" || action === "preview-test") {
      this.disarm();
      let preview: Review | undefined;
      if (action === "preview-test") {
        const q = s.get<Snapshot>("quote", null!);
        const cycle = new Cycle(s, "technical");
        cycle.enter("INSPECT_ENVIRONMENT");
        const account = s.get("demo:" + identity(), initial(q.demo.equity));
        preview = review(
          s,
          q,
          { ...account, equity: q.demo.equity, balance: q.demo.balance },
          Date.now(),
          cycle,
          "MT5",
          true,
          true,
        );
      }
      this.prepared = {
        token: randomUUID(),
        binding: identity(),
        expires: preview?.execution.expires ?? Date.now() + 300000,
        preview,
        confirmed: false,
      };
      return;
    }
    const p = this.prepared;
    if (
      !p ||
      p.token !== token ||
      p.binding !== identity() ||
      p.expires <= Date.now()
    )
      throw Error("Expired");
    if (action === "arm-demo" && !p.preview && !p.confirmed) {
      p.confirmed = true;
      p.token = randomUUID();
      return;
    }
    if (action === "start-demo" && p.confirmed && !p.preview) {
      this.prepared = undefined;
      this.mode = "demo";
      this.session = { since: Date.now(), binding: p.binding };
      this.s.log("demo-session", { action: "start" });
      this.demo.authorize(p.expires);
      return;
    }
    if (action === "confirm-test" && p.preview?.validation.approved) {
      this.prepared = undefined;
      this.demo.authorize(p.expires);
      try {
        await this.demo.observe(
          s.get<Snapshot>("quote", null!),
          Date.now(),
          p.preview,
        );
      } finally {
        this.disarm();
      }
      return;
    }
    throw Error("Unavailable");
  }
  private lastDecided() {
    const row = this.s.db
      .prepare(
        `SELECT at, json_extract(body,'$.state') AS state,
          json_extract(body,'$.reason') AS reason
        FROM events WHERE kind='lifecycle' AND (
          json_extract(body,'$.state') IN ('ENTRY_BLOCKED','ENTRY_SUBMITTED')
          OR (json_extract(body,'$.state')='WAITING'
            AND (json_extract(body,'$.reason') IN ('signal','observer')
              OR json_extract(body,'$.reason') LIKE 'mermaid%')))
        ORDER BY id DESC LIMIT 1`,
      )
      .get() as { at: number; state: string; reason: string } | undefined;
    return row ?? null;
  }
  panel() {
    const p = this.prepared;
    const r = this.s.get<Review | null>("analysis", null);
    const login = process.env.MT5_ACCOUNT_LOGIN;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const demoToday = this.s.db
      .prepare(
        "SELECT sum(json_extract(body,'$.pnl')) as total FROM events WHERE kind='demo-close' AND coalesce(json_extract(body,'$.at'),at)>=?",
      )
      .get(today.getTime()) as { total: number | null };
    return {
      demoToday: demoToday.total,
      managementUntil: this.demo.managementExpiry,
      enabled: cfg.mode === "demo",
      // Account type as MT5 reports it; auto trading only runs on the demo.
      accountKind: cfg.mt5 ? this.bridge.accountKind : null,
      ready: !!this.ready(),
      policy: this.policy,
      signal: {
        source: selectedSource(this.s),
        model: executionModel(this.s),
      },
      manager: {
        model: llmManager()?.id ?? null,
        mermaidSafe: managerGate("mermaidSafe"),
        mermaidBig: managerGate("mermaidBig"),
      },
      mask: this.connected && login ? "••••" + login.slice(-2) : null,
      broker: this.connected
        ? this.s.get<Snapshot | null>("quote", null)?.contract?.broker
        : null,
      expires: this.demo.expiry,
      session: this.session ? { since: this.session.since } : null,
      source: r?.source,
      lastReceipt: this.s.recent("demo-receipt", 1)[0]?.body as
        { retcode?: number; unsent?: boolean } | undefined,
      prepared:
        p && p.expires > Date.now()
          ? {
              token: p.token,
              confirmed: p.confirmed,
              expires: p.expires,
              preview: p.preview,
            }
          : null,
      state: this.s.get("lifecycle", { state: "IDLE", reason: "startup" }),
      timeline: this.s.recent("lifecycle", 12),
      // Short quote gaps fill the timeline within minutes, so the last H1
      // decision is read on its own. Display only.
      decided: this.lastDecided(),
      outcomes: this.s.recent("post-trade", 15),
      unresolved:
        !!this.s.get("intent", null) || !!this.s.get("adjustment", null),
      managed: this.s.get<{ id: number; at: number; policy: Policy } | null>(
        "managed",
        null,
      ),
      plan: r
        ? { validation: r.validation, plan: r.plan, execution: r.execution }
        : null,
    };
  }
  constructor(
    public s: Store,
    public refresh: () => void,
    private mermaid?: Mermaid,
  ) {
    this.feed = new Feed(s);
    startup(s);
    move(
      s,
      s.get<string>("control", "running") === "stopped"
        ? "EMERGENCY_STOPPED"
        : "RECOVERING",
      "startup",
    );
    s.set("clockBlocked", true);
    s.set("clockRecovery", {
      status: cfg.mt5 ? "refreshing" : "unavailable",
      count: 0,
    });
    Cycle.recover(s);
    s.set("vision", null);
    s.set("analysis", null);
    prepare(s);
    this.demo = new Demo(s, this.bridge);
  }
  start() {
    const s = this.s;
    this.mode = "observer";
    s.db.transaction(() => {
      s.set("policy", {
        risk,
        mode: this.mode,
        symbol: cfg.symbol,
        strategy: "trend/2." + template.version,
      });
      s.set("paper", s.get("paper", initial()));
      s.log("startup", {
        mode: this.mode,
        restart: !!s.recent("startup", 1).length,
      });
      s.log("decision", { action: "WAIT", reason: "Awaiting verified quote" });
      if (!cfg.mt5) {
        s.set("inspection", {
          terminal: false,
          reason: cfg.mt5Issue || "MT5 nonaktif",
        });
        if (s.get<string>("control", "running") !== "stopped") {
          const cycle = new Cycle(s);
          cycle.enter("INSPECT_ENVIRONMENT");
          cycle.end("WAIT", 15000);
        }
        s.alert("MT5 belum terhubung. Entri dinonaktifkan.");
      }
    })();
    void this.poll();
  }
  stop() {
    this.ended = true;
    clearTimeout(this.timer);
    this.request?.abort();
    this.bridge.stop();
  }
  control(action: string) {
    if (action === "stop") {
      this.mermaid?.stop();
      const history = this.mermaid?.history;
      if (history?.state().retryAt) history.control("backfill-pause");
    }
    const s = this.s;
    if (action === "close") {
      if (!this.connected) throw Error("Missing feed");
      this.consume(validate(s.get("quote", null)), true);
      return;
    }
    if (action === "stop") this.endSession("EMERGENCY_STOP");
    this.disarm();
    const old = s.get<string>("control", "running");
    const next =
      action === "stop"
        ? "stopped"
        : action === "reset" && old === "stopped"
          ? "paused"
          : old === "stopped"
            ? old
            : action === "resume"
              ? "running"
              : "paused";
    s.db.transaction(() => {
      s.set("control", next);
      move(
        s,
        next === "stopped"
          ? "EMERGENCY_STOPPED"
          : next === "paused"
            ? "PAUSED"
            : "RECOVERING",
        action,
      );
      if (action === "stop")
        failed(s, "emergency", {
          ...classify(""),
          reason: "EMERGENCY",
          message: "Penghentian darurat aktif.",
        });
      if (action === "reset" && old === "stopped" && next === "paused")
        verified(s, "emergency");
      s.log("control", { action, old, next });
    })();
    if (
      next !== "running" &&
      this.mermaid?.history?.state().status === "running"
    )
      this.mermaid.history.control("backfill-pause");
    if (next === "stopped") {
      this.generation++;
      s.set("clockBlocked", true);
      s.set("clockRecovery", { status: "unavailable", count: 0 });
      this.demo.revokeManagement();
      this.connected = false;
      this.request?.abort();
      this.bridge.stop();
      this.s.set("workflow", {
        action: "CANCELLED",
        stage: "SCHEDULE_NEXT_OBSERVATION",
      });
    }
  }
  async history() {
    if (!this.connected || this.armed) throw Error("Unavailable");
    const rows = await this.bridge.call("history");
    if (!Array.isArray(rows) || rows.length > 4000)
      throw Error("Invalid history");
    this.s.db.transaction(() => {
      let added = 0;
      for (const row of rows) {
        if (
          !["deal", "order"].includes(row?.kind) ||
          row.symbol !== cfg.symbol ||
          !Number.isSafeInteger(row.ticket)
        )
          throw Error("Invalid history");
        added += this.s.importManual(JSON.stringify(row), "MT5-" + row.kind);
      }
      this.s.log("import", { source: "MT5", added });
    })();
  }
  async capture(focus = false) {
    if (!this.connected || !cfg.desktop) throw Error("Desktop disabled");
    this.s.log("desktop", { action: focus ? "focus" : "capture" });
    const image = await this.bridge.call(focus ? "focus" : "capture");
    if (
      typeof image !== "string" ||
      !image.startsWith("iVBOR") ||
      image.length > 5000000
    )
      throw Error("Invalid capture");
    this.s.log("capture", { source: "MT5" });
    return image;
  }
  async reason() {
    if (
      this.request ||
      this.ended ||
      this.s.get<string>("control", "running") === "stopped"
    )
      return;
    if (!cfg.openai) {
      this.s.alert("AI tidak aktif. Pesan tersimpan secara lokal.");
      return;
    }
    this.request = new AbortController();
    this.lastAI = Date.now();
    try {
      await advise(this.s, this.request.signal);
    } catch {
      if (!this.ended) this.s.alert("AI tidak tersedia. Tidak ada eksekusi.");
    } finally {
      this.request = undefined;
      if (!this.ended) this.refresh();
    }
  }
  consume(q: Quote, force = false, now = Date.now(), analysis?: Review) {
    const s = this.s;
    if (isStale(q.at, now, 15000)) throw Error("Stale feed");
    if (isFuture(q.at, now)) throw Error("FUTURE");
    s.db.transaction(() => {
      const a = s.get("paper", initial());
      const prior = s.get<Quote | null>("quote", null);
      if (prior && prior.at > q.at) throw Error("Out of order");
      const bar = q.bars.at(-1)![0];
      const changed = prior?.bars.at(-1)?.[0] !== bar;
      const proposal = analysis?.validation.proposal;
      const permitted =
        !!analysis?.validation.approved &&
        !!proposal &&
        !analysis.conflicts.length;
      const held = a.position;
      const allowed =
        this.mode === "paper" &&
        !held &&
        !!analysis &&
        !force &&
        s.get<string>("control", "running") === "running" &&
        !s.get("managed", null) &&
        !s.get("intent", null) &&
        decision(
          s,
          analysis,
          this.mode,
          (q as Snapshot).frames.H1.at(-1)![0],
          true,
        );
      const result = step(
        a,
        { ...q, costFloor: analysis?.execution.costFloor },
        now,
        permitted &&
          allowed &&
          (!cfg.mt5 ||
            (verifiedTime(q as Snapshot, Date.now()) &&
              Date.now() <= analysis.execution.expires)) &&
          s.get<string>("control", "running") === "running" &&
          !force,
        force,
        "trend",
        permitted ? { proposal, side: analysis.plan.side } : undefined,
        this.policy,
        !!held &&
          !!analysis &&
          !analysis.conflicts.length &&
          analysis.views.find((v) => v.key === template.setup)?.direction ===
            -held.side,
      );
      if (result.action === "BUY" || result.action === "SELL") {
        s.set("paperEntry", analysis);
        move(s, "ENTRY_SUBMITTED", "paper");
        move(s, "POSITION_OPEN", "paper");
      } else if (allowed) move(s, "ENTRY_BLOCKED", result.reason ?? "risk");
      if (a.position) move(s, "MONITORING_POSITION", "paper");
      if (a.position)
        s.set(
          "paperMonitor",
          positionStatus(
            q as Snapshot,
            a.position,
            a.equity - a.balance,
            a.position.mfe,
            a.position.mae,
            analysis ?? null,
          ),
        );
      if (
        analysis &&
        (changed || s.get("reportAction", "") !== analysis.action)
      ) {
        s.set("reportAction", analysis.action);
        s.log("market-analysis", {
          ...analysis.analysis,
          plan: analysis.plan,
          validation: analysis.validation,
          conflicts: analysis.conflicts,
        });
      }

      s.set("paper", a);
      s.set("quote", q);
      s.set("demo", q.demo);
      const market = {
        at: q.at,
        bid: q.bid,
        ask: q.ask,
        closes: q.bars.slice(-120).map((b) => b[4]),
        indicators:
          analysis?.views.map(({ key, fast, slow, rsi, atr, regime }) => ({
            key,
            fast,
            slow,
            rsi,
            atr,
            regime,
          })) ?? indicators(q.bars),
      };
      s.set("market", market);
      if (changed || !["WAIT", "HOLD"].includes(result.action)) {
        const prev = s.recent("decision", 1)[0];
        const priorBody = prev?.body as
          { ask?: number; bid?: number; action: string } | undefined;
        if (
          changed &&
          priorBody?.action === "WAIT" &&
          priorBody.ask &&
          priorBody.bid
        )
          s.log("evaluation", {
            source: prev.id,
            hypothetical: true,
            horizonMs: now - prev.at,
            buyPerLot:
              ((q.bid - priorBody.ask) / q.tick) * q.value - 7 - 2 * q.value,
            sellPerLot:
              ((priorBody.bid - q.ask) / q.tick) * q.value - 7 - 2 * q.value,
          });
        s.log("decision", {
          ...result,
          strategy: "trend/2." + template.version,
          mode: this.mode,
          bid: q.bid,
          ask: q.ask,
          bar,
          indicators: market.indicators,
          clock: analysis?.inspection.clock,
          chartTimes:
            analysis?.inspection.charts &&
            Object.fromEntries(
              Object.entries(analysis.inspection.charts).map(
                ([key, { at, rawAt }]) => [key, { at, rawAt }],
              ),
            ),
          equity: a.equity,
        });
      }
      if (result.action === "CLOSE") {
        if (s.get("lifecycle", { state: "" }).state === "MONITORING_POSITION")
          move(s, "EXIT_PENDING", result.reason!);
        closed(s, result.reason!);
        s.log("close", {
          ...result,
          symbol: cfg.symbol,
          strategy: "trend/2." + template.version,
          costs: (held?.costFloor ?? 7 + 2 * q.value) * (held?.volume ?? 0),
          duration: held ? now - held.opened : null,
        });
        evaluate(s, "paper", result.pnl!, result.price!, result.reason!, now, {
          position: held,
          duration: held ? now - held.opened : null,
          costs: (held?.costFloor ?? 7 + 2 * q.value) * (held?.volume ?? 0),
        });
        const values = s
          .recent("close", 100)
          .reverse()
          .map((x) => (x.body as { pnl: number }).pnl);
        const stats = metrics(values);
        s.set("stats", stats);
        s.log("performance", { paper: stats });
        if (values.length >= 5 && metrics(values.slice(-5)).net < 0) {
          s.alert(
            "Tinjau strategi. Lima transaksi kertas terakhir merugi secara agregat.",
          );
          s.set("control", "paused");
        }
        s.consolidate();
      }
      if (proposal?.reason === "capital" && changed) {
        s.log("capital", {
          required: proposal.required,
          equity: a.equity,
          shortfall: Math.max(0, proposal.required - a.equity),
          method: "max(minimum lot loss / risk fraction, twice minimum margin)",
        });
        s.alert(
          "Modal simulasi tidak mencukupi. Tunggu atau tinjau ukuran kontrak.",
        );
      }
    })();
  }
  replay() {
    const q = validate(this.s.get("quote", null));
    simulate(this.s, "MT5", q);
  }
  async vision(q: Snapshot) {
    if (
      !cfg.openai ||
      !native ||
      !process.env.OPENAI_VISION_MODEL ||
      this.request ||
      !q.inspection.charts
    )
      return;
    const bar = q.bars.at(-1)![0];
    if (this.s.get<{ bar: number } | null>("vision", null)?.bar === bar) return;
    this.request = new AbortController();
    const signal = this.request.signal;
    const set = (conflict: boolean, message: string) => {
      if (!this.ended && !signal.aborted) {
        const result = { bar, conflict, message };
        this.s.set("vision", result);
        this.s.log("visual", result);
      }
    };
    try {
      set(true, "Menunggu pemeriksaan grafik");
      const image = await this.bridge.call("chart", template.timing);
      if (
        typeof image !== "string" ||
        !image.startsWith("iVBOR") ||
        image.length > 4000000
      )
        throw Error();
      const result = await inspectVision(this.s, signal, image);
      set(result.conflict, result.message);
    } catch {
      set(true, "Verifikasi gambar tidak tersedia");
    } finally {
      this.request = undefined;
    }
  }
  clock(q: Snapshot, now: number) {
    const s = this.s,
      c = q.inspection.clock;
    const invalid = timeFailure(q, now);
    if (!c || invalid) throw Error(invalid ?? "NO_CLOCK");
    const checked = performance.now();
    const prev = s.get("clockRecovery", {
      count: 0,
      checkedAt: 0,
      marketOnly: false,
      at: 0,
      offset: 0,
      status: "refreshing",
    });
    const count =
      prev.offset === c.offsetSeconds &&
      prev.at <= q.at &&
      this.lastCheck !== undefined &&
      checked - this.lastCheck <= 10000 &&
      now - prev.checkedAt <= 10000
        ? Math.min(2, prev.count + Number(q.at > prev.at))
        : 1;
    // Recheck two advancing ticks even if only the market evidence failed.
    // Keep the independent clock indication steady through that recheck.
    const marketOnly =
      prev.marketOnly && prev.count < 2 && prev.offset === c.offsetSeconds;
    this.lastCheck = checked;
    this.lastTick = q.at;
    s.set("clockBlocked", count < 2);
    s.set("clockRecovery", {
      count,
      checkedAt: now,
      at: q.at,
      offset: c.offsetSeconds,
      marketOnly: marketOnly && count < 2,
      status: marketOnly
        ? "verified"
        : count < 2
          ? "recovering"
          : prev.count === 1
            ? "recovered"
            : "verified",
    });
    if (count < 2) {
      this.disarm();
      this.demo.revokeManagement();
      if (prev.count >= 2) {
        const reason =
          prev.offset !== c.offsetSeconds ? "OFFSET_CHANGED" : "POLL_DELAY";
        this.gap = reason;
        failed(s, "runtime", classify(reason));
        move(s, "RECOVERING", reason);
      }
    }
    return count === 2;
  }
  async process(q: Snapshot, cycle: Cycle, now = Date.now()) {
    const s = this.s;
    if (this.lastTick !== undefined && q.at < this.lastTick)
      throw Error("OUT_OF_ORDER");
    if (q.inspection)
      s.set("inspection", {
        ...q.inspection,
        observedAt: Date.now(),
        reason: undefined,
      });
    else s.set("inspection", null);
    const demo = cfg.mode === "demo" || !!this.expected();
    const a =
      demo && this.mode !== "paper"
        ? s.get("demo:" + identity(), initial(q.demo.equity))
        : s.get("paper", initial());
    if (demo && this.mode !== "paper") {
      a.equity = q.demo.equity;
      a.balance = q.demo.balance;
    }
    let r: Review;
    try {
      const account =
        this.mode === "observer" && !demo
          ? {
              ...initial(q.demo.equity),
              balance: q.demo.balance,
              equity: q.demo.equity,
            }
          : a;
      r = s.db.transaction(() => review(s, q, account, now, cycle))();
    } catch (err) {
      this.disarm();
      this.demo.revokeManagement();
      if (
        q.inspection?.identity === true &&
        q.inspection.classification === "demo" &&
        q.inspection.symbol === cfg.symbol
      ) {
        if (demo && (s.get("intent", null) || s.get("managed", null)))
          await this.demo.observe(q, now);
        if (
          s.get("paper", initial()).position &&
          (!cfg.mt5 || verifiedTime(q, now))
        )
          this.consume(q, false, now);
      }
      throw err;
    }
    this.conflicts = r.conflicts;
    if (cfg.mt5 && !this.clock(q, Date.now())) {
      if (this.expected()) await this.demo.observe(q, now);
      if (s.get("paper", initial()).position) this.consume(q, false, now);
      this.connected = false;
      s.set("analysis", null);
      cycle.end("WAIT", cadence(1000, Date.now() - cycle.started));
      this.failures = 0;
      return;
    }
    s.set("analysis", r);
    if (
      Object.values(q.inspection.charts ?? {}).some(
        (v) => v.status === "prepared",
      )
    )
      s.log("workspace", { change: "repair", evidence: q.inspection.charts });
    if (r.conflicts.length) {
      this.disarm();
      this.demo.revokeManagement();
      recordFailures(
        s,
        "charts",
        r.conflicts.map((frame) => ({
          ...classify("CHART_UNAVAILABLE"),
          reason: "CHART_CONFLICT_" + frame,
          message: "Konflik grafik " + frame + ". Entri diblokir.",
        })),
      );
    }
    if (q.inspection.charts) {
      // A clean readback for H1 does not prove recovery for a missing M5.
      for (const row of reliability(s).rows) {
        if (row.source !== "charts" || !open(row)) continue;
        const frame = row.reason.slice("CHART_CONFLICT_".length);
        if (q.inspection.charts[frame] && !r.conflicts.includes(frame))
          verified(s, "charts", now, row.reason);
      }
    }
    cycle.enter("EXECUTE_OR_WAIT");
    const free =
      !s.get("paper", initial()).position &&
      !s.get("intent", null) &&
      !s.get("managed", null);
    // A bar waiting for the approved Mermaid prediction is not decided yet.
    if (
      free &&
      !r.signal.pending &&
      this.mode === "observer" &&
      s.get<string>("control", "running") === "running"
    )
      decision(s, r, "observer", q.frames.H1.at(-1)![0], false);
    this.consume(q, false, now, r);
    this.connected = true;
    if (demo) {
      if (
        this.mode === "demo" &&
        this.armed &&
        !r.validation.approved &&
        !r.signal.pending &&
        free &&
        s.get<string>("control", "running") === "running"
      )
        decision(s, r, "demo", q.frames.H1.at(-1)![0], false);
      if ((this.prepared || this.armed) && !this.ready()) this.disarm();
      if (s.get<string>("control", "running") !== "stopped")
        this.continueSession();
      await this.demo.observe(q, now, r);
      if (!this.armed && this.mode === "demo") this.mode = "observer";
    }
    if (this.ended || s.get<string>("control", "running") === "stopped") return;
    cycle.enter("VERIFY_EXECUTION");
    const pending = s.get("intent", null);
    if (
      pending &&
      free &&
      demo &&
      s.get<string>("control", "running") !== "stopped"
    ) {
      const actual = validate(
        await this.bridge.call("snapshot", this.expected()),
      );
      if (this.ended || s.get<string>("control", "running") === "stopped")
        return;
      await this.demo.observe(actual);
    }
    cycle.enter("MONITOR_POSITION");
    const action = s.get("intent", null)
      ? "WAIT"
      : s.get("managed", null) || s.get("paper", initial()).position
        ? "HOLD"
        : r.action === "REJECT_TRADE"
          ? r.action
          : "WAIT";
    cycle.enter("EVALUATE_OUTCOME");
    cycle.enter("CONSOLIDATE_MEMORY");
    if (s.get("postTrade", null) && s.get<string>("control", "") === "paused")
      s.consolidate();
    cycle.enter("SCHEDULE_NEXT_OBSERVATION");
    cycle.end(action, cadence(period(cfg.low), Date.now() - cycle.started));
    this.failures = 0;
    void this.vision(q);
  }
  expected() {
    return this.s.get("managed", null) ?? this.s.get("intent", null);
  }
  private background(q?: Snapshot) {
    if (
      this.ended ||
      this.priority ||
      this.s.get<string>("control", "running") === "stopped"
    )
      return;
    const s = this.s;
    if (
      q &&
      this.connected &&
      this.lastTick === q.at &&
      verifiedTime(q, Date.now())
    ) {
      try {
        this.mermaid?.history?.recover();
        this.mermaid?.observe(
          q,
          s.get<Review | null>("analysis", null)?.conflicts ?? [],
        );
      } catch {
        s.alert("Mermaid tidak tersedia. Periksa diagnostik.");
      }
    }
    const today = new Date().toISOString().slice(0, 10);
    if (
      this.maintenance ||
      performance.now() < this.nextMaintenance ||
      s.get("maintenance", "") === today
    )
      return;
    this.nextMaintenance = performance.now() + 60000;
    this.maintenance = Promise.resolve().then(async () => {
      try {
        s.consolidate();
        reports(s);
        await backup(s);
        if (!this.ended) {
          s.set("maintenance", today);
          verified(s, "maintenance");
        }
      } catch (err) {
        if (!this.ended) recordFailures(s, "maintenance", causes(err));
      } finally {
        this.maintenance = undefined;
      }
    });
  }
  async poll() {
    const s = this.s;
    let cycle: Cycle | undefined;
    let inspected: Snapshot | undefined;
    if (this.ended || this.polling) return;
    clearTimeout(this.timer);
    const started = performance.now(),
      generation = this.generation;
    const late = Math.max(0, started - (this.due ?? started));
    const intervalMs =
      this.previousStart === undefined
        ? undefined
        : started - this.previousStart;
    const cold = this.bridge.starts;
    const previous = this.lastTick;
    const active = () =>
      !this.ended &&
      generation === this.generation &&
      s.get<string>("control", "running") !== "stopped";
    if (cfg.mt5 && active() && this.bridge.busy) {
      this.skips++;
      this.timer = setTimeout(() => void this.poll(), 200);
      return;
    }
    this.polling = true;
    let attempted = false,
      bridgeMs = 0;
    let signal: FeedError | undefined;
    let history = false;
    const research = !!this.mermaid?.controller;
    let reasons: string[] = [];
    try {
      if (!active()) return;
      if (!cfg.mt5) {
        if (s.get("workflow", { next: 0 }).next <= Date.now()) {
          cycle = new Cycle(s);
          cycle.enter("INSPECT_ENVIRONMENT");
          cycle.end("WAIT", 15000);
        }
        return;
      }
      history = this.mermaid?.history?.state().status === "running";
      attempted = true;
      this.gap = undefined;
      this.conflicts = [];
      this.previousStart = started;
      cycle = new Cycle(s);
      cycle.enter("INSPECT_ENVIRONMENT");
      retry(s, "runtime");
      const before = performance.now();
      let raw: Snapshot;
      try {
        raw = (await (this.expected()
          ? this.bridge.call("snapshot", this.expected())
          : this.bridge.call("snapshot"))) as Snapshot;
      } finally {
        bridgeMs = performance.now() - before;
      }
      if (!active()) return;
      const stamp = raw?.inspection?.clock?.checkedAt;
      if (
        (previous !== undefined && raw?.at < previous) ||
        (stamp !== undefined &&
          this.lastResponse !== undefined &&
          stamp < this.lastResponse)
      )
        throw Error("OUT_OF_ORDER");
      // Cost quotes are read-only evidence. Collect them in the demo
      // deployment too (runtime stays observer until the owner arms), so
      // spread evidence and the broker contract do not go stale.
      if (cfg.mode === "observer" || (cfg.mode === "demo" && !this.armed)) {
        try {
          observeCosts(s, raw);
        } catch {
          s.alert("Mermaid tidak tersedia. Periksa diagnostik.");
        }
      }
      inspected = validate(raw) as Snapshot;
      if (stamp !== undefined && verifiedClock(inspected, Date.now()))
        this.lastResponse = stamp;
      await this.process(inspected, cycle);
      if (!active()) return;
      if (this.connected) {
        const expired = timeFailure(inspected, Date.now());
        if (expired) throw Error(expired);
        verified(s, "runtime");
        if (cfg.openai && Date.now() - this.lastAI > 600000) void this.reason();
      } else {
        if (this.gap) reasons = [this.gap];
      }
    } catch (err) {
      if (!active()) return;
      this.failures++;
      this.connected = false;
      this.disarm();
      this.demo.revokeManagement();
      if (err instanceof FeedError) signal = err;
      const failures = causes(err, inspected?.inspection?.clock?.status);
      reasons = [...new Set(failures.map((f) => f.reason))];
      if (
        reasons.includes("STALE") &&
        inspected?.at === previous &&
        previous !== undefined
      )
        reasons.push("NO_NEW_TICK");
      if (signal?.session === false && !reasons.includes("SESSION"))
        reasons.push("SESSION");
      if (
        inspected &&
        inspected.inspection?.clock?.status === "CURRENT" &&
        reasons.includes("STALE")
      )
        reasons.push("POLL_DELAY");
      const reason = reasons[0];
      const waitingForTick = reasons.every((code) =>
        ["NO_NEW_TICK", "STALE", "NO_TICK", "POLL_DELAY"].includes(code),
      );
      this.retryDelay = Math.min(
        waitingForTick ? 5000 : 60000,
        1000 * 2 ** Math.min(6, this.failures - 1),
      );
      if (this.expected()) this.demo.critical("UNVERIFIED_PROTECTION");
      move(s, "RECOVERING", reason);
      s.set("clockBlocked", true);
      const clockOK = inspected && clockEvidence(inspected, Date.now());
      s.set("clockRecovery", {
        count: 0,
        offset: inspected?.inspection?.clock?.offsetSeconds,
        marketOnly: !!clockOK,
        status: clockOK
          ? "verified"
          : ["NO_NEW_TICK", "NO_TICK", "STALE"].includes(reason)
            ? "stale"
            : reason === "NO_CLOCK" || reason === "HEARTBEAT_EXPIRED"
              ? "observer"
              : "unavailable",
        reason,
        retryAt: Date.now() + this.retryDelay,
      });
      cycle?.end("WAIT", this.retryDelay);
      if (reason !== "OUT_OF_ORDER") {
        const previous = s.get<Record<string, unknown> | null>(
          "inspection",
          null,
        );
        const nextInspection: Record<string, unknown> = inspected?.inspection
          ? { ...inspected.inspection, observedAt: Date.now() }
          : { ...(previous ?? {}) };
        // The worker re-verified the terminal and its broker link before it
        // rejected the market evidence. Clear an older disconnected flag, but
        // never claim a connection whose account identity was not recorded.
        if (signal?.connected === true) {
          nextInspection.terminal = true;
          nextInspection.connected =
            nextInspection.identity === true ? true : undefined;
        }
        // Connection failures change only their own component. Market
        // evidence failures must not erase a healthy account or terminal.
        if (reasons.includes("NOT_CONNECTED")) nextInspection.connected = false;
        if (reasons.includes("TERMINAL_REQUIRED")) {
          nextInspection.terminal = false;
          nextInspection.connected = false;
        }
        if (
          reasons.includes("ACCOUNT_CHANGED") ||
          reasons.includes("ACCOUNT_STATUS")
        )
          nextInspection.identity = false;
        nextInspection.reason = reason;
        nextInspection.failedAt = Date.now();
        s.set("inspection", nextInspection);
      }
      s.set("analysis", null);
      recordFailures(
        s,
        "runtime",
        reasons.map(
          (code) => failures.find((f) => f.reason === code) ?? classify(code),
        ),
      );
    } finally {
      this.polling = false;
      if (!this.ended) {
        const elapsed = performance.now() - started;
        const delay =
          active() && cfg.mt5
            ? this.failures
              ? this.retryDelay
              : cadence(this.connected ? period(cfg.low) : 1000, elapsed)
            : 15000;
        this.due = performance.now() + delay;
        this.timer = setTimeout(() => void this.poll(), delay);
        if (attempted && active()) {
          try {
            this.feed.record({
              at: Date.now(),
              durationMs: elapsed,
              bridgeMs,
              intervalMs,
              lateMs: late,
              startedWorker: this.bridge.starts > cold,
              busySkips: this.skips,
              reasons: [
                ...reasons,
                ...this.conflicts.map((k) => "CHART_CONFLICT_" + k),
              ],
              verified: this.connected && !this.conflicts.length,
              charts:
                reasons.some((x) =>
                  ["CHART", "CHART_UNAVAILABLE", "BAR_ALIGNMENT"].includes(x),
                ) || this.conflicts.length
                  ? false
                  : inspected?.inspection?.charts
                    ? true
                    : null,
              clock: inspected
                ? clockEvidence(inspected, Date.now())
                : reasons.some((x) =>
                      ["NO_CLOCK", "CLOCK_DRIFT", "HEARTBEAT_EXPIRED"].includes(
                        x,
                      ),
                    )
                  ? false
                  : null,
              unchanged: !!inspected && inspected.at === previous,
              history,
              research,
              ...evidence(inspected, reasons, signal),
            });
          } catch {
            this.feed.storageError = true;
          }
          this.skips = 0;
        }
        this.refresh();
        if (active()) setImmediate(() => this.background(inspected));
      }
    }
  }
}
