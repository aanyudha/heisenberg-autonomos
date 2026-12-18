import type { Snapshot } from "./analysis.js";
import type { FeedError } from "./bridge.js";
import type { Store } from "./store.js";

export const period = (low: boolean) => (low ? 2500 : 1500);
export function cadence(interval: number, elapsed: number) {
  // Keep one 100 ms history wake-up outside the final 250 ms priority window.
  return Math.max(400, interval - elapsed);
}
export type Sample = {
  at: number;
  durationMs: number;
  bridgeMs: number;
  lateMs: number;
  intervalMs?: number;
  startedWorker: boolean;
  busySkips: number;
  reasons: string[];
  verified: boolean;
  broker: boolean | null;
  terminal: boolean | null;
  tickAt?: number;
  heartbeatAt?: number;
  offset?: number;
  workerMs?: number;
  chartsMs?: number;
  barsMs?: number;
  connectMs?: number;
  terminalMs?: number;
  charts: boolean | null;
  clock: boolean | null;
  session: boolean | null;
  history: boolean;
  research: boolean;
  unchanged: boolean;
};
export class Feed {
  storageError = false;
  last?: Sample;
  lastVerified?: number;
  consecutive = 0;
  recoveries = 0;
  private interrupted = false;
  constructor(private s: Store) {
    s.db.exec(
      "CREATE TABLE IF NOT EXISTS feed_samples(id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL)",
    );
  }
  record(row: Sample) {
    if (row.reasons.length) {
      this.consecutive++;
      this.interrupted = true;
    } else this.consecutive = 0;
    if (row.verified) {
      this.lastVerified = row.at;
      if (this.interrupted) this.recoveries++;
      this.interrupted = false;
    }
    this.last = row;
    this.s.db.transaction(() => {
      const id = Number(
        this.s.db
          .prepare("INSERT INTO feed_samples(body) VALUES(?)")
          .run(JSON.stringify(row)).lastInsertRowid,
      );
      if (id % 64 === 0)
        this.s.db
          .prepare("DELETE FROM feed_samples WHERE id<=?")
          .run(id - 4096);
      if (row.verified) this.s.set("lastVerifiedFeed", this.lastVerified);
    })();
    this.storageError = false;
  }
  status() {
    return {
      storageError: this.storageError,
      last: this.last,
      lastVerified: this.lastVerified,
      consecutive: this.consecutive,
      recoveries: this.recoveries,
    };
  }
}
export function evidence(
  q: Snapshot | undefined,
  reasons: string[],
  error?: FeedError,
) {
  const clock = q?.inspection?.clock;
  const n = (key: string) =>
    typeof q?.contract?.[key] === "number"
      ? (q.contract[key] as number)
      : undefined;
  const disconnected = reasons.includes("NOT_CONNECTED");
  return {
    broker: disconnected
      ? false
      : error?.connected
        ? true
        : (q?.inspection?.connected ?? null),
    terminal: reasons.includes("TERMINAL_REQUIRED")
      ? false
      : disconnected || error?.connected
        ? true
        : (q?.inspection?.terminal ?? null),
    session: reasons.includes("SESSION")
      ? false
      : (q?.inspection?.session ?? error?.session ?? null),
    tickAt: clock?.at,
    heartbeatAt: clock?.sample?.gmt
      ? clock.sample.gmt * 1000
      : error?.heartbeatAt,
    offset: clock?.offsetSeconds,
    workerMs: n("workerMs") ?? error?.workerMs,
    chartsMs: n("chartsMs"),
    barsMs: n("barsMs"),
    connectMs: n("connectMs"),
    terminalMs: n("terminalMs"),
  };
}
