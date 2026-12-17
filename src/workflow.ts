import { randomUUID } from "node:crypto";
import { cfg } from "./config.js";
import { initial, mark } from "./engine.js";
import {
  type Snapshot,
  inspect,
  collect,
  analyse,
  visual,
  align,
  experience,
  report,
  candidate,
  assess,
} from "./analysis.js";
import { template, prepare, frames, native } from "./template.js";
import type { Store } from "./store.js";
export const stages = [
  "INSPECT_ENVIRONMENT",
  "PREPARE_WORKSPACE",
  "VERIFY_CHART_CONFIGURATION",
  "COLLECT_MARKET_DATA",
  "CALCULATE_INDICATORS",
  "CAPTURE_AND_ANALYZE_CHARTS",
  "ANALYZE_MULTIPLE_TIMEFRAMES",
  "RETRIEVE_HISTORICAL_MEMORY",
  "GENERATE_MARKET_ANALYSIS",
  "GENERATE_TRADING_PLAN",
  "VALIDATE_RISK",
  "EXECUTE_OR_WAIT",
  "VERIFY_EXECUTION",
  "MONITOR_POSITION",
  "EVALUATE_OUTCOME",
  "CONSOLIDATE_MEMORY",
  "SCHEDULE_NEXT_OBSERVATION",
] as const;
type Stage = (typeof stages)[number];
export class Cycle {
  id = randomUUID();
  index = -1;
  started = Date.now();
  trace: Stage[] = [];
  constructor(
    private s: Store,
    private key = "workflow",
  ) {}
  enter(stage: Stage) {
    if (this.index + 1 !== stages.indexOf(stage))
      throw Error("Invalid transition");
    if (
      this.s.get<string>("control", "running") === "stopped" ||
      Date.now() - this.started > 45000
    )
      throw Error("Cycle cancelled or expired");
    this.trace.push(stage);
    this.index++;
    this.s.set(this.key, {
      id: this.id,
      stage,
      trace: this.trace,
      started: this.started,
    });
  }
  end(action: string, delay: number) {
    const status = {
      id: this.id,
      stage: stages.at(-1),
      action,
      trace: this.trace,
      next: Date.now() + delay,
      started: this.started,
    };
    this.s.set("workflow", status);
    if (
      this.s.get("lastOutcome", "") !== action ||
      this.s.get("nextLog", 0) < Date.now()
    ) {
      this.s.log("workflow", status);
      this.s.set("lastOutcome", action);
      this.s.set("nextLog", Date.now() + 300000);
    }
  }
  static recover(s: Store) {
    const state = s.get<{ stage: string } | null>("workflow", null);
    if (state && state.stage !== stages.at(-1)) {
      s.log("interrupted", state);
      s.set("workflow", {
        stage: stages.at(-1),
        action: "WAIT",
        next: Date.now(),
      });
    }
  }
}
export function review(
  s: Store,
  q: Snapshot,
  account: ReturnType<typeof initial>,
  now: number,
  cycle: Cycle,
  source = "MT5",
  requireNative?: boolean,
) {
  const errors = inspect(q, now, requireNative, source === "MT5" && cfg.mt5);
  if (errors.length) throw Error(errors.join(" · "));
  cycle.enter("PREPARE_WORKSPACE");
  const active = prepare(s);
  cycle.enter("VERIFY_CHART_CONFIGURATION");
  if (active?.id !== template.id) throw Error("Template mismatch");
  cycle.enter("COLLECT_MARKET_DATA");
  collect(q);
  cycle.enter("CALCULATE_INDICATORS");
  const views = frames.map((k) => analyse(k, q.frames[k]));
  cycle.enter("CAPTURE_AND_ANALYZE_CHARTS");
  const conflicts = visual(q, views, requireNative);
  if (
    source === "MT5" &&
    cfg.mode === "demo" &&
    !cfg.openai &&
    (process.env.OPENAI_VISION_MODEL || cfg.provider === "openai")
  )
    conflicts.push("AI");
  const vision = s.get<{
    bar: number;
    conflict: boolean;
    message: string;
  } | null>("vision", null);
  if (
    source === "MT5" &&
    native &&
    cfg.openai &&
    process.env.OPENAI_VISION_MODEL &&
    (vision?.bar !== q.bars.at(-1)![0] || vision?.conflict)
  )
    conflicts.push("AI");
  cycle.enter("ANALYZE_MULTIPLE_TIMEFRAMES");
  const alignment = align(views);
  cycle.enter("RETRIEVE_HISTORICAL_MEMORY");
  const history = source === "MT5" ? experience(s, alignment.setup.regime) : [];
  cycle.enter("GENERATE_MARKET_ANALYSIS");
  const analysis = report(q, views, alignment, history, source);
  cycle.enter("GENERATE_TRADING_PLAN");
  const a = structuredClone(account);
  mark(a, now);
  const plan = candidate(
    q,
    a,
    alignment,
    history,
    !!a.position || !!q.demo.positions,
  );
  cycle.enter("VALIDATE_RISK");
  const validation = assess(q, a, plan, now, conflicts);
  const action =
    conflicts.length || (plan.order && !validation.approved)
      ? "REJECT_TRADE"
      : plan.action;
  analysis.message +=
    "\nUsulan " +
    plan.action +
    " · hasil " +
    action +
    " · " +
    (validation.reason ?? "risiko disetujui");
  return {
    id: cycle.id,
    views,
    analysis: { ...analysis, proposed: plan.action, action },
    plan,
    validation,
    action,
    conflicts,
    inspection: q.inspection,
    account: q.demo,
    template,
  };
}
export type Review = ReturnType<typeof review>;
export function positionStatus(
  q: Snapshot,
  p: {
    entry: number;
    stop: number;
    target: number;
    volume: number;
    side: number;
  },
  floating: number,
  peak: number,
  trough: number,
  r: Review | null,
) {
  const price = p.side > 0 ? q.bid : q.ask;
  const stopDistance = (price - p.stop) * p.side,
    targetDistance = (p.target - price) * p.side;
  const risk =
    Math.max(0, (stopDistance / q.tick) * q.value + 7 + 2 * q.value) * p.volume;
  const view = r?.views.find((v) => v.key === template.setup);
  const valid = view ? view.direction === p.side : null;
  const favorable = (price - p.entry) * p.side;
  const initialRisk =
    "initial" in p && typeof p.initial === "number"
      ? p.initial
      : Math.abs(p.entry - p.stop);
  const multiple = initialRisk ? favorable / initialRisk : 0;
  const alternatives = {
    HOLD: valid !== false && stopDistance > 0 && targetDistance > 0,
    CLOSE: stopDistance <= 0 || targetDistance <= 0 || valid === false,
    PARTIAL_CLOSE: {
      eligible: p.volume >= 2 * q.minimum && multiple >= 1,
      approved: false,
    },
    MOVE_TO_BREAK_EVEN: multiple >= 1 && p.side * (p.entry - p.stop) > 0,
    TRAILING_STOP: multiple >= 1.5,
    MODIFY_TAKE_PROFIT: {
      eligible: !!view?.exhaustion && multiple > 1,
      approved: false,
    },
  };
  return {
    price,
    floating,
    risk,
    multiple,
    mfe: Math.max(peak, floating),
    peak: Math.max(peak, floating),
    mae: Math.min(trough, floating),
    stopDistance,
    targetDistance,
    valid,
    trend: view?.direction,
    momentum: view?.momentum,
    volatility: view?.volatility,
    alternatives,
    policy: "Advisory · fixed demo protection",
  };
}
export function evaluate(
  s: Store,
  channel: "demo" | "paper",
  pnl: number,
  exit: number,
  reason: string,
  at: number,
) {
  const entry = s.get<Review | null>(channel + "Entry", null);
  const monitor = s.get<ReturnType<typeof positionStatus> | null>(
    channel + "Monitor",
    null,
  );
  const order = entry?.plan.order,
    estimated = entry?.validation.proposal;
  const text =
    cfg.symbol +
    " · " +
    channel +
    " · " +
    (entry?.plan.thesis ?? "tanpa tesis") +
    " · " +
    reason +
    " · hasil bersih USD " +
    pnl.toFixed(2) +
    " · " +
    (monitor?.valid === false
      ? "Tinjau pembalikan tren."
      : "Tinjau waktu masuk dan jarak proteksi.");
  const row = {
    channel,
    entryThesis: entry?.plan.thesis,
    managementReview:
      monitor?.valid === false
        ? "Tinjau pembalikan"
        : "Tidak ada pembalikan terkonfirmasi",
    deviationFromPlan: estimated
      ? pnl - (pnl >= 0 ? estimated.estimatedReward : -estimated.estimatedRisk)
      : null,
    fill: channel === "demo" ? s.get("demoFill", null) : order?.entry,
    at,
    reason,
    exit,
    pnl,
    monitor,
    analysis: entry?.analysis,
    plan: entry?.plan,
    expectedRisk: estimated?.estimatedRisk,
    expectedReward: estimated?.estimatedReward,
    exitVsStop: order ? exit - order.stop : null,
    exitVsTarget: order ? exit - order.target : null,
    entryTiming: entry?.views.find((v) => v.key === template.timing)?.momentum,
    management: entry?.plan.management,
    text,
  };
  const id = s.log("post-trade", row);
  s.remember("outcome", cfg.symbol + " · " + channel, text, "journal", [id]);
  s.set("postTrade", row);
  s.set(channel + "Entry", null);
  s.set(channel + "Monitor", null);
  s.set("control", "paused");
  s.consolidate();
}
