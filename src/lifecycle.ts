import type { Store } from "./store.js";
import type { Review } from "./workflow.js";
import { randomUUID } from "node:crypto";
import { template } from "./template.js";

const edges = {
  IDLE: "OBSERVING",
  OBSERVING: "ANALYZING WAITING",
  ANALYZING: "WAITING SIGNAL_DETECTED",
  SIGNAL_DETECTED: "VALIDATING_RISK",
  VALIDATING_RISK: "ENTRY_BLOCKED ENTRY_PENDING WAITING",
  ENTRY_BLOCKED: "OBSERVING ANALYZING",
  WAITING: "OBSERVING ANALYZING",
  ENTRY_PENDING: "ENTRY_SUBMITTED ENTRY_BLOCKED ENTRY_UNCERTAIN",
  ENTRY_SUBMITTED: "POSITION_OPEN ENTRY_UNCERTAIN ENTRY_BLOCKED",
  ENTRY_UNCERTAIN: "RECONCILING POSITION_OPEN",
  POSITION_OPEN: "MONITORING_POSITION EXIT_PENDING RECONCILING",
  MONITORING_POSITION: "EXIT_PENDING RECONCILING",
  EXIT_PENDING: "RECONCILING MONITORING_POSITION",
  RECONCILING:
    "POSITION_CLOSED POSITION_OPEN MONITORING_POSITION ENTRY_UNCERTAIN",
  POSITION_CLOSED: "EVALUATING",
  EVALUATING: "COOLDOWN",
  COOLDOWN: "OBSERVING ANALYZING",
  RECOVERING:
    "OBSERVING RECONCILING MONITORING_POSITION POSITION_OPEN ENTRY_UNCERTAIN",
  PAUSED:
    "OBSERVING RECONCILING MONITORING_POSITION POSITION_OPEN ENTRY_UNCERTAIN",
  EMERGENCY_STOPPED: "PAUSED",
  ERROR: "OBSERVING RECONCILING",
};
type State = keyof typeof edges;
type Transition = {
  state: State;
  previous: State;
  reason: string;
  id: string;
  strategy: string;
  source: string;
  evidence: string;
  risk: boolean | null;
  at: number;
};
export function move(s: Store, state: State, reason: string, r?: Review) {
  const prior = s.get<Transition | null>("lifecycle", null);
  const previous = prior?.state ?? "IDLE";
  if (previous === state && prior) return;
  if (
    !edges[previous].split(" ").includes(state) &&
    (previous === "EMERGENCY_STOPPED" ||
      !["RECOVERING", "ERROR", "PAUSED", "EMERGENCY_STOPPED"].includes(state))
  )
    throw Error("Invalid transition");
  const id = r?.id ?? prior?.id ?? randomUUID();
  const row: Transition = {
    state,
    previous,
    reason,
    id,
    at: Date.now(),
    strategy:
      r?.plan.strategy ?? prior?.strategy ?? "trend/2." + template.version,
    source: r?.source ?? prior?.source ?? "quant",
    evidence: r?.id ?? prior?.evidence ?? id,
    risk: r?.validation.approved ?? prior?.risk ?? null,
  };
  s.db.transaction(() => {
    s.set("lifecycle", row);
    s.log("lifecycle", row);
  })();
}
export function decision(
  s: Store,
  r: Review,
  mode: string,
  bar: number,
  enter: boolean,
) {
  const key = "decided:" + mode + ":" + r.source;
  if (s.get(key, 0) >= bar) {
    const current = s.get<Transition | null>("lifecycle", null);
    if (current?.state === "RECOVERING") {
      move(s, "OBSERVING", "market", r);
      move(s, "WAITING", "duplicate", r);
    }
    return false;
  }
  return s.db.transaction(() => {
    s.set(key, bar);
    move(s, "OBSERVING", "market", r);
    move(s, "ANALYZING", "frames", r);
    s.log("trading-plan", {
      mode,
      id: r.id,
      source: r.source,
      plan: r.plan,
      validation: r.validation,
      execution: r.execution,
      analysis: r.analysis,
    });
    if (!r.plan.order) {
      // With sources B and C, say when Mermaid (not strategy A) held back.
      const why = (r as { signal?: { reason?: string } }).signal?.reason;
      move(s, "WAITING", why?.startsWith("mermaid") ? why : "signal", r);
      return false;
    }
    move(s, "SIGNAL_DETECTED", r.plan.action, r);
    move(s, "VALIDATING_RISK", "risk", r);
    if (!r.validation.approved) {
      move(s, "ENTRY_BLOCKED", r.validation.reason ?? "risk", r);
      return false;
    }
    if (!enter) {
      move(s, "WAITING", "observer", r);
      return false;
    }
    move(s, "ENTRY_PENDING", "approved", r);
    return true;
  })();
}
export function closed(s: Store, reason: string) {
  move(s, "RECONCILING", reason);
  move(s, "POSITION_CLOSED", reason);
  move(s, "EVALUATING", reason);
  move(s, "COOLDOWN", "cooldown");
}
