import {
  TICK_MAX_AGE_MS,
  HEARTBEAT_MAX_AGE_MS,
  COMPONENT_MAX_AGE_MS,
  ageOf,
  isFuture,
  isStale,
} from "./time.js";
import { classify } from "./failure.js";

export type HealthState = "ok" | "stale" | "failed" | "blocked" | "unknown";

export type HealthComponent = {
  state: HealthState;
  at?: number | null;
  lastOk?: number | null;
  ageMs?: number | null;
  reason?: string;
  detail?: Record<string, unknown>;
};

export type Mt5Health = {
  generatedAt: number;
  overall: HealthState;
  components: Record<
    | "brokerAuthentication"
    | "terminalConnectivity"
    | "ipcHeartbeat"
    | "tickFreshness"
    | "observerHeartbeat"
    | "chartEvidence"
    | "clockSynchronization"
    | "accountVerification"
    | "tradingEligibility",
    HealthComponent
  >;
  blockers: {
    code: string;
    reason: string;
    kind: string;
    hint: string;
    source: string;
    at?: number;
  }[];
  lastVerified: number | null;
  lastPoll: number | null;
  evidenceAgeMs: number | null;
  recovery: unknown;
  tradingEligible: boolean;
};

const TICK_CODES = [
  "STALE",
  "FUTURE",
  "NO_TICK",
  "NO_NEW_TICK",
  "TICK_MISMATCH",
  "BAR_ALIGNMENT",
  "POLL_DELAY",
];
const CLOCK_CODES = [
  "CLOCK_DRIFT",
  "TICK_MISMATCH",
  "OFFSET_CHANGED",
  "NO_CLOCK",
  "HEARTBEAT_EXPIRED",
];
const BROKER_CODES = ["NOT_CONNECTED", "ACCOUNT_CHANGED", "ACCOUNT_STATUS"];
const IPC_CODES = [
  "IPC_FAILURE",
  "IPC_TIMEOUT",
  "WORKER_TIMEOUT",
  "WORKER_INTERRUPTED",
  "WORKER_FAILED",
];

export type HealthMemory = Record<string, number>;
type ChartInput = {
  at?: number;
  rawAt?: number;
  status?: string;
  capturedAt?: number;
  visibleAt?: number;
  viewport?: string;
};
type ClockInput = {
  status?: string;
  at?: number | null;
  checkedAt?: number;
  offsetSeconds?: number;
  rawAgeMs?: number;
  tickAgeMs?: number | null;
  sample?: { gmt?: number; trade?: number; current?: number };
};
export type InspectionInput = {
  terminal?: boolean;
  connected?: boolean;
  identity?: boolean;
  classification?: string;
  symbol?: string;
  currency?: string;
  session?: boolean;
  trading?: boolean;
  observedAt?: number;
  failedAt?: number;
  reason?: string;
  clock?: ClockInput | null;
  charts?: Record<string, ChartInput | undefined> | null;
};
export type FeedInput = {
  last?: {
    at?: number;
    reasons?: string[];
    heartbeatAt?: number;
    tickAt?: number;
  } | null;
  lastVerified?: number | null;
};
type FrameStatus = {
  ok: boolean;
  missing?: boolean;
  at?: number | null;
  rawAt?: number | null;
  status?: string | null;
  capturedAt?: number | null;
  visibleAt?: number | null;
  viewport?: string;
};
// One source of truth for MT5 health. Each component is judged only by its own
// evidence. `memory` keeps the last successful time per component across polls
// and restarts, so a later failure never erases when a component was last ok.
export function mt5Health(
  input: {
    inspection: InspectionInput | null | undefined;
    feed: FeedInput | null | undefined;
    clockRecovery: unknown;
    control?: string;
    analysis?: { conflicts?: unknown } | null;
    frames?: string[];
    now?: number;
  },
  memory: HealthMemory = {},
): Mt5Health {
  const now = input.now ?? Date.now();
  const inspection = input.inspection ?? {};
  const feed = input.feed ?? {};
  const last = feed.last ?? null;
  const reasons: string[] = Array.isArray(last?.reasons)
    ? last.reasons
    : inspection.reason
      ? [String(inspection.reason)]
      : [];
  const has = (...codes: string[]) => reasons.some((r) => codes.includes(r));
  const clock = inspection.clock;
  const observedAt = inspection.observedAt ?? clock?.checkedAt ?? null;
  const tickAt = clock?.at ?? last?.tickAt ?? null;
  const heartbeatAt =
    last?.heartbeatAt ??
    (clock?.sample?.gmt ? clock.sample.gmt * 1000 : null);
  const lastVerified = feed.lastVerified ?? null;
  const evidenceAgeMs = ageOf(tickAt ?? observedAt ?? last?.at, now) ?? null;
  const frameKeys = input.frames ?? [
    "D1",
    "H4",
    "H1",
    "M30",
    "M15",
    "M5",
  ];

  const brokerFailed = has(...BROKER_CODES);
  const brokerKnown =
    typeof inspection.connected === "boolean" ||
    typeof inspection.identity === "boolean";
  const brokerOk =
    !brokerFailed &&
    inspection.connected === true &&
    inspection.identity === true &&
    inspection.classification === "demo";
  const broker: HealthComponent = brokerFailed
    ? { state: "failed", reason: reasons.find((r) => BROKER_CODES.includes(r)), at: observedAt }
    : brokerOk
      ? { state: "ok", at: observedAt, lastOk: observedAt }
      : brokerKnown
        ? {
            state: "failed",
            reason:
              inspection.connected === false
                ? "NOT_CONNECTED"
                : inspection.classification && inspection.classification !== "demo"
                  ? "ACCOUNT_STATUS"
                  : "ACCOUNT_CHANGED",
            at: observedAt,
          }
        : { state: "unknown", at: observedAt };

  const terminalOk = inspection.terminal === true;
  const terminal: HealthComponent = has("TERMINAL_REQUIRED")
    ? { state: "failed", reason: "TERMINAL_REQUIRED", at: observedAt }
    : terminalOk
      ? { state: "ok", at: observedAt, lastOk: observedAt }
      : typeof inspection.terminal === "boolean"
        ? { state: "failed", at: observedAt }
        : { state: "unknown", at: observedAt };

  const ipcFailed = has(...IPC_CODES);
  const ipcOk = !!last && last.at !== undefined && !ipcFailed;
  const ipc: HealthComponent = ipcFailed
    ? { state: "failed", reason: reasons.find((r) => IPC_CODES.includes(r)), at: last?.at }
    : ipcOk
      ? { state: "ok", at: last?.at, lastOk: last?.at }
      : last
        ? { state: "ok", at: last.at, lastOk: last.at }
        : { state: "unknown" };

  const tickFailed = has(...TICK_CODES);
  const tickFuture = tickAt !== null && isFuture(tickAt, now);
  const tickStale = tickAt !== null && isStale(tickAt, now, TICK_MAX_AGE_MS);
  const tick: HealthComponent =
    tickFailed
      ? {
          state: reasons.includes("STALE") || reasons.includes("NO_TICK")
            ? "stale"
            : "failed",
          reason: reasons.find((r) => TICK_CODES.includes(r)),
          at: tickAt,
          ageMs: ageOf(tickAt, now) ?? null,
        }
      : tickFuture
        ? { state: "failed", reason: "FUTURE", at: tickAt, ageMs: ageOf(tickAt, now) ?? null }
        : tickAt === null
          ? { state: "unknown" }
          : tickStale
            ? { state: "stale", at: tickAt, ageMs: ageOf(tickAt, now) ?? null }
            : {
                state: "ok",
                at: tickAt,
                lastOk: last?.at ?? tickAt,
                ageMs: ageOf(tickAt, now) ?? null,
                detail: {
                  rawAgeMs: clock?.rawAgeMs ?? null,
                  tickAgeMs: clock?.tickAgeMs ?? null,
                  offsetSeconds: clock?.offsetSeconds ?? null,
                },
              };

  const heartbeat = heartbeatAt === null ? null : heartbeatAt;
  const observer: HealthComponent = has("HEARTBEAT_EXPIRED", "NO_CLOCK")
    ? {
        state: "failed",
        reason: reasons.find((r) => ["HEARTBEAT_EXPIRED", "NO_CLOCK"].includes(r)),
        at: heartbeat,
        ageMs: ageOf(heartbeat, now) ?? null,
      }
    : heartbeat === null
      ? { state: "unknown" }
      : isFuture(heartbeat, now)
        ? {
            state: "failed",
            reason: "FUTURE",
            at: heartbeat,
            ageMs: ageOf(heartbeat, now) ?? null,
          }
        : isStale(heartbeat, now, HEARTBEAT_MAX_AGE_MS)
          ? { state: "stale", at: heartbeat, ageMs: ageOf(heartbeat, now) ?? null }
          : {
              state: "ok",
              at: heartbeat,
              lastOk: heartbeat,
              ageMs: ageOf(heartbeat, now) ?? null,
            };

  const charts = inspection.charts;
  const conflicts: string[] = Array.isArray(input.analysis?.conflicts)
    ? (input.analysis!.conflicts as string[])
    : [];
  const chartReason =
    reasons.find(
      (r) =>
        r.startsWith("CHART_") ||
        ["BARS_UNAVAILABLE", "BAR_ALIGNMENT", "CHART"].includes(r),
    ) ?? null;
  const frameStatus: Record<string, FrameStatus> = {};
  let chartsOk = !!charts;
  for (const key of frameKeys) {
    const e = charts?.[key];
    const ok =
      !!e &&
      ["prepared", "verified"].includes(String(e.status)) &&
      !conflicts.includes(key);
    frameStatus[key] = e
      ? {
          ok,
          at: e.at ?? null,
          rawAt: e.rawAt ?? null,
          status: e.status ?? null,
          capturedAt: e.capturedAt ?? null,
          visibleAt: e.visibleAt ?? null,
          viewport: e.viewport ?? (e.visibleAt ? "verified" : "unverified"),
        }
      : { ok: false, missing: true };
    if (!ok) chartsOk = false;
  }
  const chartAt = Math.max(
    0,
    ...Object.values(frameStatus).map((x) =>
      typeof x.capturedAt === "number" ? x.capturedAt : typeof x.at === "number" ? x.at : 0,
    ),
  );
  const chartEvidence: HealthComponent = chartReason || conflicts.length
    ? {
        state: "failed",
        reason: chartReason ?? "CHART_CONFLICT",
        at: observedAt,
        detail: { frames: frameStatus, conflicts },
      }
    : !charts
      ? { state: "unknown", at: observedAt }
      : chartsOk &&
          Object.values(frameStatus).some((x) => x?.viewport !== "verified")
        ? {
            // Values match, but the deployed HAObserver cannot prove the
            // screenshot shows the latest bar. Not hidden, not a failure.
            state: "stale",
            reason: "CHART_VIEWPORT_UNVERIFIED",
            at: observedAt,
            detail: { frames: frameStatus, conflicts },
          }
      : chartsOk
        ? {
            state: "ok",
            at: observedAt ?? (chartAt || null),
            lastOk: observedAt ?? (chartAt || null),
            detail: { frames: frameStatus, conflicts },
          }
        : {
            state: "failed",
            reason: "CHART_UNAVAILABLE",
            at: observedAt,
            detail: { frames: frameStatus, conflicts },
          };

  const clockFailed = has(...CLOCK_CODES);
  const clockOk =
    !clockFailed &&
    clock &&
    clock.status === "CURRENT" &&
    Number.isSafeInteger(clock.offsetSeconds);
  const clockSync: HealthComponent = clockFailed
    ? {
        state: "failed",
        reason: reasons.find((r) => CLOCK_CODES.includes(r)),
        at: clock?.checkedAt ?? null,
      }
    : clockOk
      ? {
          state: "ok",
          at: clock?.checkedAt ?? null,
          lastOk: clock?.checkedAt ?? null,
          detail: {
            status: clock.status,
            offsetSeconds: clock.offsetSeconds,
            rawAgeMs: clock.rawAgeMs,
            tickAgeMs: clock.tickAgeMs,
            brokerTime: clock.sample?.trade ?? null,
            utcTime: clock.sample?.gmt ?? null,
            localTime: clock.sample?.current ?? null,
          },
        }
      : clock
        ? {
            state: "failed",
            reason: clock.status ?? "CLOCK_DRIFT",
            at: clock.checkedAt ?? null,
          }
        : { state: "unknown" };

  const accountFailed = has("ACCOUNT_CHANGED", "ACCOUNT_STATUS");
  const accountKnown =
    typeof inspection.identity === "boolean" ||
    typeof inspection.classification === "string";
  const accountOk =
    !accountFailed &&
    inspection.identity === true &&
    inspection.classification === "demo";
  const account: HealthComponent = accountFailed
    ? {
        state: "failed",
        reason: reasons.find((r) => ["ACCOUNT_CHANGED", "ACCOUNT_STATUS"].includes(r)),
        at: observedAt,
      }
    : accountOk
      ? {
          state: "ok",
          at: observedAt,
          lastOk: observedAt,
          detail: {
            classification: inspection.classification,
            symbol: inspection.symbol ?? null,
            currency: inspection.currency ?? null,
          },
        }
      : accountKnown
        ? { state: "failed", reason: "ACCOUNT_CHANGED", at: observedAt }
        : { state: "unknown" };

  const sessionOpen = inspection.session === true;
  const tradingPermitted = inspection.trading === true;
  const tradingEligible =
    tradingPermitted &&
    sessionOpen &&
    accountOk &&
    !has("SESSION") &&
    input.control !== "stopped";
  const trading: HealthComponent = has("SESSION")
    ? { state: "blocked", reason: "SESSION", at: observedAt }
    : inspection.trading === false
      ? { state: "blocked", reason: "TRADING_PERMISSION", at: observedAt }
      : !sessionOpen
        ? {
            state: typeof inspection.session === "boolean" ? "blocked" : "unknown",
            reason: inspection.session === false ? "SESSION" : undefined,
            at: observedAt,
          }
        : tradingEligible
          ? {
              state: "ok",
              at: observedAt,
              lastOk: observedAt,
              detail: { trading: tradingPermitted, session: sessionOpen },
            }
          : {
              state: "blocked",
              reason: input.control === "stopped" ? "EMERGENCY_STOPPED" : "TRADING_PERMISSION",
              at: observedAt,
            };

  const blockers: Mt5Health["blockers"] = [];
  for (const reason of [...new Set(reasons)]) {
    if (/^CHART_CONFLICT_/.test(reason)) {
      const f = classify("CHART_UNAVAILABLE");
      blockers.push({
        code: "CHART_CONFLICT_" + reason.slice("CHART_CONFLICT_".length),
        reason,
        kind: "chart",
        hint: f.hint,
        source: "runtime",
        at: last?.at,
      });
      continue;
    }
    const f = classify(reason);
    blockers.push({
      code: f.reason,
      reason,
      kind: f.kind,
      hint: f.hint,
      source: "runtime",
      at: last?.at,
    });
  }
  if (inspection.reason && !reasons.length) {
    const f = classify(String(inspection.reason));
    blockers.push({
      code: f.reason,
      reason: String(inspection.reason),
      kind: f.kind,
      hint: f.hint,
      source: "runtime",
      at: inspection.failedAt,
    });
  }

  // Healthy states carried from an older observation age to "stale" instead
  // of staying green. Failures and blocks keep their own state.
  const aged = (c: HealthComponent) =>
    c.state === "ok" &&
    typeof c.at === "number" &&
    isStale(c.at, now, COMPONENT_MAX_AGE_MS)
      ? { ...c, state: "stale" as const, reason: c.reason ?? "EVIDENCE_EXPIRED", ageMs: ageOf(c.at, now) ?? null }
      : c;
  const raw = {
    brokerAuthentication: broker,
    terminalConnectivity: terminal,
    ipcHeartbeat: ipc,
    tickFreshness: tick,
    observerHeartbeat: observer,
    chartEvidence,
    clockSynchronization: clockSync,
    accountVerification: account,
    tradingEligibility: trading,
  };
  const components = Object.fromEntries(
    Object.entries(raw).map(([key, value]) => {
      const c = aged(value);
      if (c.state === "ok" && typeof c.at === "number" && Number.isFinite(c.at))
        memory[key] = Math.max(memory[key] ?? 0, c.at);
      return [key, { ...c, lastOk: memory[key] ?? null }];
    }),
  ) as Mt5Health["components"];
  const required: HealthState[] = (
    [
      "brokerAuthentication",
      "terminalConnectivity",
      "ipcHeartbeat",
      "tickFreshness",
      "observerHeartbeat",
      "chartEvidence",
      "clockSynchronization",
      "accountVerification",
    ] as const
  ).map((k) => components[k].state);
  const overall: HealthState = required.some((s) => s === "failed")
    ? "failed"
    : blockers.length || required.some((s) => s === "stale")
      ? "stale"
      : required.some((s) => s === "unknown")
        ? "unknown"
        : "ok";

  return {
    generatedAt: now,
    overall,
    components,
    blockers,
    lastVerified,
    lastPoll: last?.at ?? null,
    evidenceAgeMs,
    recovery: input.clockRecovery ?? null,
    tradingEligible,
  };
}
