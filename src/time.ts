// One canonical boundary for market time comparisons. Broker offsets are
// measured, never hardcoded. A bounded sub-second lead is treated as clock
// skew; larger future values and stale values stay blocked.
export const FUTURE_SKEW_MS = 1000;
export const TICK_MAX_AGE_MS = 10000;
export const HEARTBEAT_MAX_AGE_MS = 12000;
export const EVIDENCE_MAX_AGE_MS = 15000;
// Connection evidence older than the longest failure backoff (60 s) plus one
// poll is no longer current. It is shown as stale, never as connected.
export const COMPONENT_MAX_AGE_MS = 90000;

export function isFuture(at: number, now: number, tolerance = FUTURE_SKEW_MS) {
  return at - now > tolerance;
}

export function isStale(at: number, now: number, maxAge: number) {
  return now - at > maxAge;
}

export function ageOf(at: number | undefined | null, now: number) {
  return typeof at === "number" && Number.isFinite(at) ? now - at : undefined;
}
