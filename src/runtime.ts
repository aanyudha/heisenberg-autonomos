import type { Mermaid } from "./mermaid.js";
import {
  Cycle,
  review,
  evaluate,
  positionStatus,
  type Review,
} from "./workflow.js";
import { template, prepare, native } from "./template.js";
import type { Snapshot } from "./analysis.js";
import { identity } from "./demo.js";
import { simulate } from "./experiments.js";
import { Demo } from "./demo.js";
import { Store } from "./store.js";
import { cfg, risk } from "./config.js";
import { observeCosts } from "./cost-store.js";
import { Bridge } from "./bridge.js";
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
export class Runtime {
  bridge = new Bridge();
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
  arm() {
    if (
      !this.connected ||
      !native ||
      !this.s.get<Review | null>("analysis", null)?.inspection.charts ||
      cfg.mode !== "demo" ||
      this.s.get<string>("control", "running") !== "running" ||
      this.s.get("intent", null) ||
      this.s.get("managed", null)
    )
      throw Error("Unavailable");
    this.demo.armed = true;
  }
  constructor(
    public s: Store,
    public refresh: () => void,
    private mermaid?: Mermaid,
  ) {
    startup(s);
    Cycle.recover(s);
    s.set("vision", null);
    s.set("analysis", null);
    prepare(s);
    this.demo = new Demo(s, this.bridge);
  }
  start() {
    const s = this.s;
    s.db.transaction(() => {
      s.set("policy", {
        risk,
        mode: cfg.mode,
        symbol: cfg.symbol,
        strategy: "trend/2." + template.version,
      });
      s.set("paper", s.get("paper", initial()));
      s.log("startup", {
        mode: cfg.mode,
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
    if (action === "stop") this.mermaid?.stop();
    const s = this.s;
    if (action === "close") {
      if (!this.connected) throw Error("Missing feed");
      this.consume(validate(s.get("quote", null)), true);
      return;
    }
    this.demo.armed = false;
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
    if (now - q.at > 15000 || now < q.at) throw Error("Stale feed");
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
      const result = step(
        a,
        q,
        now,
        permitted &&
          cfg.mode === "paper" &&
          s.get<string>("control", "running") === "running" &&
          !force,
        force,
        "trend",
        permitted ? { proposal, side: analysis.plan.side } : undefined,
      );
      if (result.action === "BUY" || result.action === "SELL")
        s.set("paperEntry", analysis);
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
          mode: cfg.mode,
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
        s.log("close", result);
        evaluate(s, "paper", result.pnl!, result.price!, result.reason!, now);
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
  async process(q: Snapshot, cycle: Cycle, now = Date.now()) {
    const s = this.s;
    s.set("inspection", q.inspection ?? null);
    const demo = cfg.mode === "demo";
    const a = demo
      ? s.get("demo:" + identity(), initial(q.demo.equity))
      : s.get("paper", initial());
    if (demo) {
      a.equity = q.demo.equity;
      a.balance = q.demo.balance;
    }
    let r: Review;
    try {
      const account =
        cfg.mode === "observer"
          ? {
              ...initial(q.demo.equity),
              balance: q.demo.balance,
              equity: q.demo.equity,
            }
          : a;
      r = review(s, q, account, now, cycle);
    } catch (err) {
      this.demo.armed = false;
      if (
        q.inspection?.identity === true &&
        q.inspection.classification === "demo" &&
        q.inspection.symbol === cfg.symbol
      ) {
        if (demo && (s.get("intent", null) || s.get("managed", null)))
          await this.demo.observe(q, now);
        if (s.get("paper", initial()).position) this.consume(q, false, now);
      }
      throw err;
    }
    s.set("analysis", r);
    if (
      Object.values(q.inspection.charts ?? {}).some(
        (v) => v.status === "prepared",
      )
    )
      s.log("workspace", { change: "repair", evidence: q.inspection.charts });
    if (r.conflicts.length) {
      this.demo.armed = false;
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
    this.consume(q, false, now, r);
    this.connected = true;
    try {
      this.mermaid?.observe(q, r.conflicts);
    } catch {
      s.alert("Mermaid tidak tersedia. Periksa diagnostik.");
    }
    if (demo) await this.demo.observe(q, now, r);
    if (this.ended) return;
    cycle.enter("VERIFY_EXECUTION");
    const pending = s.get("intent", null);
    if (pending && demo) {
      const actual = validate(await this.bridge.call("snapshot"));
      if (this.ended) return;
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
    cycle.end(action, cfg.low ? 5000 : 1500);
    this.failures = 0;
    void this.vision(q);
  }
  async poll() {
    const s = this.s;
    let cycle: Cycle | undefined;
    let inspected: Snapshot | undefined;
    let source = "runtime";
    try {
      if (
        !cfg.mt5 &&
        s.get<string>("control", "running") !== "stopped" &&
        s.get("workflow", { next: 0 }).next <= Date.now()
      ) {
        cycle = new Cycle(s);
        cycle.enter("INSPECT_ENVIRONMENT");
        cycle.end("WAIT", 15000);
      }
      if (
        cfg.mt5 &&
        s.get<string>("control", "running") !== "stopped" &&
        !this.bridge.busy
      ) {
        cycle = new Cycle(s);
        cycle.enter("INSPECT_ENVIRONMENT");
        retry(s, "runtime");
        const raw = (await this.bridge.call("snapshot")) as Snapshot;
        if (
          !this.ended &&
          cfg.mode === "observer" &&
          s.get<string>("control", "running") !== "stopped"
        ) {
          try {
            observeCosts(s, raw);
          } catch {
            s.alert("Mermaid tidak tersedia. Periksa diagnostik.");
          }
        }
        const q = validate(raw) as Snapshot;
        if (this.ended) return;
        if (s.get<string>("control", "running") === "stopped") return;
        inspected = q;
        await this.process(q, cycle);
        if (this.ended) return;
        if (cfg.openai && Date.now() - this.lastAI > 600000) void this.reason();
      }
      if (!this.ended && inspected && this.connected) verified(s, "runtime");
      source = "maintenance";
      const today = new Date().toISOString().slice(0, 10);
      if (s.get("maintenance", "") !== today) {
        s.consolidate();
        reports(s);
        await backup(s);
        if (!this.ended) {
          s.set("maintenance", today);
          verified(s, "maintenance");
        }
      }
    } catch (err) {
      if (this.ended) return;
      this.failures = Math.min(5, this.failures + 1);
      this.connected = false;
      this.demo.armed = false;
      // Intentional shutdown can interrupt an in-flight bridge read.
      if (
        source === "runtime" &&
        s.get<string>("control", "running") === "stopped"
      )
        return;
      const failures = causes(err, inspected?.inspection.clock?.status);
      const { reason } = failures[0];
      if (s.get<string>("control", "running") !== "stopped") {
        cycle?.end("WAIT", Math.min(60000, 2000 * 2 ** this.failures));
        s.set("inspection", {
          ...(inspected?.inspection ?? { terminal: false }),
          reason,
        });
        s.set("analysis", null);
      }
      if (!this.ended) recordFailures(s, source, failures);
    } finally {
      if (!this.ended) {
        this.refresh();
        this.timer = setTimeout(
          () => void this.poll(),
          this.connected
            ? cfg.low
              ? 5000
              : 1500
            : this.failures
              ? Math.min(60000, 2000 * 2 ** this.failures)
              : 15000,
        );
      }
    }
  }
}
