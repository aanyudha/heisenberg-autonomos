import type { Incident } from "../src/incidents.js";
// A browser transport outage is local to this tab. Only a new authenticated
// stream message followed by a successful state read can close it.
export function streamTransition(
  prior: Incident | undefined,
  healthy: boolean,
  at: number,
): Incident | undefined {
  if (healthy) {
    if (!prior || prior.recovered) return prior;
    return {
      ...prior,
      status: "RESOLVED",
      recovered: at,
      acknowledged: undefined,
    };
  }
  if (prior && !prior.recovered)
    return { ...prior, count: prior.count + 1, last: at };
  return {
    id: "stream-" + at,
    source: "stream",
    kind: "stream",
    reason: "STREAM",
    first: at,
    last: at,
    count: 1,
    status: "ACTIVE",
    severity: "warning",
  };
}
export function savedStream(): Incident | undefined {
  try {
    const item = JSON.parse(sessionStorage.getItem("ha.stream") ?? "null");
    if (
      item?.source === "stream" &&
      item.reason === "STREAM" &&
      Number.isSafeInteger(item.first) &&
      Number.isSafeInteger(item.last)
    )
      return item;
  } catch {
    /* unavailable tab storage */
  }
}
