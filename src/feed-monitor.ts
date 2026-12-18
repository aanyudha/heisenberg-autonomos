import Database from "better-sqlite3";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import type { Sample } from "./feed.js";

function distribution(xs: (number | undefined)[]) {
  const sorted = xs
    .filter((x): x is number => Number.isFinite(x))
    .sort((a, b) => a - b);
  if (!sorted.length) return null;
  const percentile = (p: number) =>
    Math.round(sorted[Math.ceil(sorted.length * p) - 1]);
  return {
    n: sorted.length,
    p50: percentile(0.5),
    p95: percentile(0.95),
    p99: percentile(0.99),
    max: percentile(1),
  };
}
export function summarize(rows: Sample[]) {
  const last = rows.at(-1);
  let interrupted = false,
    recoveries = 0,
    consecutive = 0;
  for (const row of rows) {
    if (row.reasons.length) {
      interrupted = true;
      consecutive++;
    } else consecutive = 0;
    if (row.verified && interrupted) {
      recoveries++;
      interrupted = false;
    }
  }
  const failed = rows.filter((r) => r.reasons.length);
  const verified = rows.filter((r) => r.verified).length;
  const causes = new Map<string, number>();
  for (const row of failed)
    for (const cause of row.reasons)
      causes.set(cause, 1 + (causes.get(cause) ?? 0));
  const group = (key: "history" | "research" | "startedWorker") => ({
    polls: rows.filter((r) => r[key]).length,
    failed: failed.filter((r) => r[key]).length,
  });
  const keys = [
    "durationMs",
    "intervalMs",
    "lateMs",
    "bridgeMs",
    "workerMs",
    "connectMs",
    "terminalMs",
    "chartsMs",
    "barsMs",
  ] as const;
  return {
    recoveries,
    consecutive,
    lastVerified: rows.findLast((r) => r.verified)?.at ?? null,
    latest: last
      ? {
          at: last.at,
          broker: last.broker,
          terminal: last.terminal,
          clock: last.clock,
          charts: last.charts,
          session: last.session,
          offsetSeconds: last.offset ?? null,
          reasons: last.reasons,
          verified: last.verified,
        }
      : null,
    polls: rows.length,
    verified,
    failed: failed.length,
    pending: rows.length - verified - failed.length,
    causes: Object.fromEntries(causes),
    unchanged: rows.filter((r) => r.unchanged).length,
    busySkips: rows.reduce((a, r) => a + r.busySkips, 0),
    history: group("history"),
    research: group("research"),
    workerStarts: group("startedWorker"),
    latencyMs: Object.fromEntries(
      keys.map((k) => [k, distribution(rows.map((r) => r[k]))]),
    ),
    tickAgeMs: distribution(
      rows.map((r) => (r.tickAt === undefined ? undefined : r.at - r.tickAt)),
    ),
    heartbeatAgeMs: distribution(
      rows.map((r) =>
        r.heartbeatAt === undefined ? undefined : r.at - r.heartbeatAt,
      ),
    ),
  };
}
export async function monitor(
  file: string,
  seconds = 900,
  report = (result: unknown) => console.log(JSON.stringify(result)),
) {
  const db = new Database(file, {
    readonly: true,
    fileMustExist: true,
    timeout: 1000,
  });
  try {
    db.pragma("query_only=ON");
    let cursor = (
      db
        .prepare("SELECT coalesce(max(id),0) AS id FROM feed_samples")
        .get() as { id: number }
    ).id;
    const query = db.prepare(
      "SELECT id,body FROM feed_samples WHERE id>? ORDER BY id",
    );
    const start = performance.now(),
      end = start + seconds * 1000;
    let next = start + 60000,
      last = start,
      longest = 0,
      missing = 0;
    const rows: Sample[] = [];
    for (;;) {
      await sleep(Math.min(1000, Math.max(0, end - performance.now())));
      for (const row of query.all(cursor) as { id: number; body: string }[]) {
        missing += row.id - cursor - 1;
        cursor = row.id;
        rows.push(JSON.parse(row.body));
        longest = Math.max(longest, performance.now() - last);
        last = performance.now();
      }
      const now = performance.now();
      if (now >= next || now >= end) {
        report({
          elapsedSeconds: Math.round((now - start) / 1000),
          missingRows: missing,
          secondsSinceUpdate: Math.round((now - last) / 1000),
          maxObservedSilenceMs: Math.round(Math.max(longest, now - last)),
          ...summarize(rows),
        });
        next += 60000;
      }
      if (now >= end) return rows.length > 0 && !missing && now - last <= 10000;
    }
  } finally {
    db.close();
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const args = process.argv.slice(2);
  const seconds =
    args.length === 0
      ? 900
      : args.length === 2 && args[0] === "--seconds"
        ? Number(args[1])
        : NaN;
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 900)
    throw Error("Use --seconds 1..900");
  console.error(
    "Listening for new server observations for " +
      seconds +
      " s. Cumulative reports every minute and at completion.",
  );
  try {
    if (
      !(await monitor(
        process.env.HA_TEST === "1" ? "data/test/forex.db" : "data/forex.db",
        seconds,
      ))
    ) {
      console.error(
        "Incomplete coverage or no recent observations. Check the running server.",
      );
      process.exitCode = 1;
    }
  } catch {
    console.error(
      "Cannot read feed telemetry. Start the updated local server first.",
    );
    process.exitCode = 1;
  }
}
