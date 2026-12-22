import { resolveSignal } from "./signal.js";
import { randomUUID } from "node:crypto";
import { view } from "./cost-store.js";
import { cfg, instrument } from "./config.js";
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
  technical = false,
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
  const signal = resolveSignal(
    s,
    align(views),
    q.frames.H1.at(-1)![0],
    technical,
  );
  const alignment = signal.alignment;
  cycle.enter("RETRIEVE_HISTORICAL_MEMORY");
  const history = source === "MT5" ? experience(s, alignment.setup.regime) : [];
  cycle.enter("GENERATE_MARKET_ANALYSIS");
  const analysis = report(q, views, alignment, history, source);
  cycle.enter("GENERATE_TRADING_PLAN");
  const a = structuredClone(account);
  mark(a, now);
  const costs =
    cfg.mt5 && source === "MT5"
      ? view(s, undefined, now, q.contract)
      : undefined;
  const selected = costs?.selected;
  const used = selected?.used;
  const blocks = costs
    ? [...costs.sequential.filter((x) => x !== "capitalUSD")]
    : [];
  // Section 60 RC1: trading permission is execution eligibility. It blocks
  // demo entries here (and in Runtime.ready and the Python order path) but
  // never aborts market observation.
  if (
    source === "MT5" &&
    cfg.mode === "demo" &&
    (requireNative ?? (native || cfg.mode === "demo")) &&
    q.inspection?.trading !== true
  )
    blocks.push("tradingPermission");
  if (
    costs &&
    (!q.contract ||
      q.contract.at !== q.at ||
      selected?.name === "gross" ||
      q.contract.trade_tick_value_loss !== q.value ||
      q.contract.trade_tick_value_profit !== q.value ||
      q.contract.trade_tick_size !== q.tick)
  )
    blocks.push("contract");
  const pip = (instrument.pip / q.tick) * q.value;
  const reserve = used
    ? pip *
      (Number(used.commission) +
        Number(used.slippage) +
        Number(used.latency) +
        Math.max(0, Number(used.spread) - (q.ask - q.bid) * instrument.perPip) +
        Math.max(0, Number(used.swapLong), Number(used.swapShort)) *
          (costs?.saved.settings.overnight === "rollover" ? 3 : 24))
    : 0;
  const costFloor = Math.max(
    7 + 2 * q.value,
    Number.isFinite(reserve) ? reserve : 0,
  );
  const market = {
    ...q,
    costFloor,
    margin: Math.max(
      q.margin,
      Number(
        q.contract?.[
          technical || alignment.side > 0 ? "marginBuy" : "marginSell"
        ] ?? q.margin,
      ),
    ),
  };
  const plan = candidate(
    market,
    a,
    alignment,
    history,
    !!a.position || !!q.demo.positions,
    technical,
    signal.contract,
    signal.mermaid?.model,
  );
  cycle.enter("VALIDATE_RISK");
  const validation = assess(market, a, plan, now, conflicts);
  if (!plan.order && signal.reason && plan.action === "WAIT")
    validation.reason = signal.reason;
  const p = validation.proposal;
  const grid = (n: number, unit: number) =>
    Math.abs(n / unit - Math.round(n / unit)) < 1e-7;
  if (
    p &&
    validation.approved &&
    (blocks.length ||
      ![p.entry, p.stop, p.target].every((n) => n > 0 && grid(n, q.tick)) ||
      !grid(p.volume, q.step) ||
      Math.abs(p.target - p.entry) < q.distance ||
      p.margin <= 0)
  ) {
    validation.approved = false;
    validation.reason = p.reason = blocks.includes("tradingPermission")
      ? "permission"
      : blocks.length
        ? "costs"
        : "invalid";
  }
  const execution = {
    costFloor,
    blocks,
    available: q.demo.free,
    expires: q.at + 8000,
    scenario: selected?.name,
    version: costs?.saved.version,
    used,
    sources: selected?.sources,
    spreadCost: p ? ((q.ask - q.bid) / q.tick) * q.value * p.volume : null,
  };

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
    source: technical ? "technical" : "quant",
    signal: {
      source: signal.source,
      reason: signal.reason,
      pending: signal.pending,
      mermaid: signal.mermaid,
    },
    execution,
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
    costFloor?: number;
    policy?: string;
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
    Math.max(
      0,
      (stopDistance / q.tick) * q.value +
        Math.max(p.costFloor ?? 0, 7 + 2 * q.value),
    ) * p.volume;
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
    policy: p.policy ?? "Advisory · fixed demo protection",
  };
}
export function evaluate(
  s: Store,
  channel: "demo" | "paper",
  pnl: number,
  exit: number,
  reason: string,
  at: number,
  outcome?: unknown,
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
    channel: entry?.source === "technical" ? "technical" : channel,
    decision: entry?.id,
    source: entry?.source,
    validation: entry?.validation,
    execution: entry?.execution,
    outcome,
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
  if (entry?.source !== "technical")
    s.remember("outcome", cfg.symbol + " · " + channel, text, "journal", [id]);
  s.set("postTrade", row);
  s.set(channel + "Entry", null);
  s.set(channel + "Monitor", null);
  s.set("control", "paused");
  s.consolidate();
}
