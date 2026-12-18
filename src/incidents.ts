import { randomUUID } from "node:crypto";
import type { Store } from "./store.js";
import { label } from "./messages.js";
import { classify, type Failure } from "./failure.js";
export type Incident = {
  id: string;
  source: string;
  kind: string;
  reason: string;
  first: number;
  last: number;
  count: number;
  severity: "danger" | "warning" | "info";
  status: "ACTIVE" | "RECOVERING" | "RESOLVED" | "UNKNOWN" | "HISTORICAL";
  recovered?: number;
  acknowledged?: number;
};
type Ledger = {
  rows: Incident[];
  success?: number;
  failure?: number;
  recovery?: number;
  day?: string;
  attempts?: number;
  since?: number;
  downtime?: number;
};
const key = "incidents:v1";
const day = (at: number) => new Date(at).toDateString();
export const open = (i: Incident) =>
  i.status === "ACTIVE" || i.status === "RECOVERING";
function read(s: Store) {
  return s.get<Ledger>(key, { rows: [] });
}
function write(s: Store, l: Ledger) {
  l.rows = [
    ...l.rows.filter(open),
    ...l.rows
      .filter((i) => !open(i))
      .sort((a, b) => (b.recovered ?? b.last) - (a.recovered ?? a.last))
      .slice(0, 100),
  ];
  s.set(key, l);
}
export function startup(s: Store) {
  const l = read(s),
    old = s.get<Failure | null>("failure", null);
  if (
    old &&
    !l.rows.some(
      (i) => open(i) && ["runtime", "maintenance", "charts"].includes(i.source),
    )
  )
    l.rows.push({
      id: "legacy-" + old.at,
      source: "runtime",
      kind: old.kind,
      reason: old.reason,
      first: old.at,
      last: old.at,
      count: 1,
      status: "ACTIVE",
      severity: "danger",
    });
  for (const i of l.rows) if (open(i)) i.status = "ACTIVE";
  if (
    s.get<string>("control", "running") === "stopped" &&
    !l.rows.some((i) => open(i) && i.source === "emergency")
  ) {
    const event = s.recent("control", 1)[0];
    if (event && (event.body as { action?: string }).action === "stop")
      l.rows.push({
        id: "emergency-" + event.id,
        reason: "EMERGENCY",
        kind: "control",
        source: "emergency",
        first: event.at,
        last: event.at,
        count: 1,
        status: "ACTIVE",
        severity: "danger",
      });
  }
  // Offline time cannot be attributed to a verified outage.
  delete l.since;
  write(s, l);
}
type Cause = Omit<Failure, "at">;
export function failed(s: Store, source: string, f: Cause, at = Date.now()) {
  recordFailures(s, source, [f], at);
}
function syncFailure(s: Store, l: Ledger) {
  // Compatibility projection for older safety views. Never used to correlate events.
  const latest = l.rows
    .filter(
      (i) => open(i) && ["runtime", "maintenance", "charts"].includes(i.source),
    )
    .sort((a, b) => b.last - a.last)[0];
  s.set(
    "failure",
    latest
      ? {
          ...classify(latest.reason),
          message: label(latest.reason, false, latest.kind),
          kind: latest.kind,
          reason: latest.reason,
          at: latest.first,
        }
      : null,
  );
}
export function recordFailures(
  s: Store,
  source: string,
  causes: Cause[],
  at = Date.now(),
) {
  if (!causes.length) return;
  s.db.transaction(() => {
    const l = read(s);
    for (const row of l.rows)
      if (row.source === source && open(row)) row.status = "ACTIVE";
    const unique = new Map(causes.map((f) => [f.kind + "|" + f.reason, f]));
    for (const f of unique.values()) {
      let i = l.rows.find(
        (i) =>
          open(i) &&
          i.source === source &&
          i.kind === f.kind &&
          i.reason === f.reason,
      );
      if (i) {
        i.last = Math.max(at, i.last);
        i.count++;
      } else {
        i = {
          id: randomUUID(),
          kind: f.kind,
          reason: f.reason,
          source,
          first: at,
          last: at,
          count: 1,
          status: "ACTIVE",
          severity: [
            "runtime",
            "charts",
            "maintenance",
            "emergency",
            "execution",
          ].includes(source)
            ? "danger"
            : "warning",
        };
        l.rows.push(i);
        const body = {
          incidentId: i.id,
          source,
          kind: f.kind,
          reason: f.reason,
          code: f.reason,
        };
        s.log("failure", { ...body, hint: f.hint });
        s.log("alert", { ...body, message: f.message });
      }
    }
    if (source === "runtime") {
      l.failure = at;
      l.since ??= at;
      l.attempts = (l.day === day(at) ? (l.attempts ?? 0) : 0) + 1;
      l.day = day(at);
    }
    if (["runtime", "charts", "maintenance"].includes(source))
      syncFailure(s, l);
    write(s, l);
  })();
}
export function retry(s: Store, source: string) {
  const l = read(s);
  let changed = false;
  for (const i of l.rows)
    if (i.source === source && i.status === "ACTIVE") {
      i.status = "RECOVERING";
      changed = true;
    }
  if (changed) write(s, l);
}
// A completed check may certify one reason or the full set of checks run by that source.
export function verified(
  s: Store,
  source: string,
  at = Date.now(),
  reason?: string,
) {
  s.db.transaction(() => {
    const l = read(s);
    let recovered = false;
    for (const i of l.rows)
      if (
        i.source === source &&
        open(i) &&
        at >= i.last &&
        (!reason || i.reason === reason)
      ) {
        i.status = "RESOLVED";
        i.recovered = at;
        delete i.acknowledged;
        recovered = true;
        s.log("failure-recovered", {
          incidentId: i.id,
          kind: i.kind,
          reason: i.reason,
          source,
          downMs: at - i.first,
        });
        if (source === "runtime") {
          s.set("lastRecovered", {
            ...classify(i.reason),
            kind: i.kind,
            reason: i.reason,
            at: i.first,
            recoveredAt: at,
          });
        }
      }
    if (
      source === "runtime" &&
      !l.rows.some((i) => open(i) && i.source === source)
    ) {
      if (!reason || recovered) l.success = at;
      if (recovered) {
        l.recovery = at;
        if (l.since !== undefined) l.downtime = at - l.since;
        else delete l.downtime;
        delete l.since;
      }
    }
    if (recovered && ["runtime", "charts", "maintenance"].includes(source))
      syncFailure(s, l);
    if (recovered || source === "runtime") write(s, l);
  })();
}
export function acknowledge(s: Store, at = Date.now()) {
  s.db.transaction(() => {
    const l = read(s);
    for (const i of l.rows) i.acknowledged ??= at;
    write(s, l);
    s.set("ack", at);
  })();
}
export function reliability(s: Store) {
  const l = read(s);
  return {
    ...l,
    attempts:
      l.day === day(Date.now())
        ? l.attempts
        : l.success || l.failure
          ? 0
          : undefined,
  };
}
