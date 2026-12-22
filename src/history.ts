import Database from "better-sqlite3";
import { resolve, sep } from "node:path";
import { existsSync, lstatSync, realpathSync, mkdirSync } from "node:fs";
import { failed, verified, retry } from "./incidents.js";
import { classify } from "./failure.js";
import { ml, cfg, root, instrument } from "./config.js";
import type { Store } from "./store.js";
import type { Bridge } from "./bridge.js";

export const historyFrames = ["D1", "H4", "H1", "M30", "M15", "M5"] as const;
export type HistoryFrame = (typeof historyFrames)[number];
export const targets: Record<HistoryFrame, number> = {
  D1: 500,
  H4: 1250,
  H1: 4000,
  M30: 8000,
  M15: 16000,
  M5: 48000,
};
const caps = { D1: 500, H4: 1250, H1: 4900, M30: 8000, M15: 16000, M5: 59000 };
for (const f of historyFrames) {
  const n = Number(process.env["MERMAID_HISTORY_" + f] ?? targets[f]);
  if (!Number.isInteger(n) || n < (f === "H1" ? 600 : 60) || n > caps[f])
    throw Error("Invalid MERMAID_HISTORY_" + f);
  targets[f] = n;
}
export const historyActions = [
  "backfill",
  "backfill-pause",
  "backfill-cancel",
  "history-check",
  "history-sync",
  "history-repair",
  "history-resume",
] as const;
type Command = (typeof historyActions)[number];
const periodMs: Record<HistoryFrame, number> = {
  D1: 86400000,
  H4: 14400000,
  H1: 3600000,
  M30: 1800000,
  M15: 900000,
  M5: 300000,
};
const SLOTS = 4990;
const FLOOR = 1000000800000;
export type AcquireState = {
  status: "idle" | "running" | "paused" | "complete" | "error";
  frame: HistoryFrame | null;
  counts: Record<string, number>;
  targets: Record<string, number>;
  exhausted: HistoryFrame[];
  done: HistoryFrame[];
  topUp: boolean;
  added: number;
  pages: number;
  progress: number;
  error?: string;
  started?: number;
  updated: number;
  cursor?: number;
  empty?: number;
  windowRows?: number;
  mode?: Command;
  from?: number;
  to?: number;
  offset?: number;
  coverage?: Record<string, { first: number; last: number; warm?: number }>;
  common?: [number, number];
  available?: Record<string, number>;
  lastSync?: number;
  nextSync?: number;
  cancelled?: boolean;
  hint?: string;
  recovered?: number;
  retries?: number;
  retryAt?: number;
  lastError?: string;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const zero = () =>
  Object.fromEntries(historyFrames.map((f) => [f, 0])) as Record<
    HistoryFrame,
    number
  >;

export class History {
  db: Database.Database;
  private token = 0;
  private run?: Promise<void>;
  private lastUpdate = 0;

  constructor(
    private s: Store,
    private bridge: Bridge,
    private notify = () => {},
    private completed = () => {},
    private marketBusy = () => false,
  ) {
    mkdirSync(ml.data, { recursive: true });
    const path = resolve(ml.data, "history.db");
    if (
      !realpathSync(ml.data).startsWith(realpathSync(root) + sep) ||
      (existsSync(path) &&
        (lstatSync(path).isSymbolicLink() || lstatSync(path).nlink !== 1))
    )
      throw Error("UNSAFE_STORAGE");
    this.db = new Database(path);
    try {
      this.db.pragma("journal_mode=WAL");
      this.db.exec(`CREATE TABLE IF NOT EXISTS bars(
 tf TEXT NOT NULL,
 raw INTEGER NOT NULL,
 o REAL NOT NULL,
 h REAL NOT NULL,
 l REAL NOT NULL,
 c REAL NOT NULL,
 PRIMARY KEY(tf, raw))`);
      this.db.exec(
        "CREATE TABLE IF NOT EXISTS projection(id INTEGER PRIMARY KEY, offsetMs INTEGER NOT NULL)",
      );
      const st = this.state();
      st.targets = { ...targets };
      if (
        st.status === "error" &&
        st.retries === undefined &&
        st.error &&
        [
          "NOT_CONNECTED",
          "IPC_TIMEOUT",
          "IPC_FAILURE",
          "POLL_DELAY",
          "HEARTBEAT_EXPIRED",
          "NO_CLOCK",
          "CLOCK_DRIFT",
          "WORKER_INTERRUPTED",
          "WORKER_TIMEOUT",
          "HISTORY_UNAVAILABLE",
        ].includes(st.error)
      ) {
        st.retryAt = Date.now();
        st.lastError = st.error;
        st.retries = 0;
      }
      if (st.status === "running") {
        st.status = "paused";
        st.retryAt = Date.now();
        st.lastError = "WORKER_INTERRUPTED";
      }
      st.offset = this.db
        .prepare("SELECT offsetMs FROM projection WHERE id=1")
        .pluck()
        .get() as number | undefined;
      st.counts = this.counts();
      this.bounds(st);
      this.save(st);
    } catch (err) {
      this.db.close();
      throw err;
    }
  }
  state(): AcquireState {
    return this.s.get<AcquireState>("ml:history", {
      status: "idle",
      frame: null,
      counts: zero(),
      targets: { ...targets },
      exhausted: [],
      done: [],
      topUp: false,
      added: 0,
      pages: 0,
      progress: 0,
      updated: 0,
    });
  }
  private save(st: AcquireState) {
    const total = historyFrames.reduce((a, f) => a + targets[f], 0);
    const got = historyFrames.reduce(
      (a, f) => a + Math.min(st.counts[f] ?? 0, targets[f]),
      0,
    );
    st.progress = Math.floor((100 * got) / total);
    st.updated = Date.now();
    this.s.set("ml:history", st);
  }
  counts(): Record<string, number> {
    const out: Record<string, number> = zero();
    const rows = this.db
      .prepare("SELECT tf, COUNT(*) n FROM bars GROUP BY tf")
      .all() as { tf: string; n: number }[];
    for (const row of rows) if (row.tf in out) out[row.tf] = row.n;
    return out;
  }
  private bounds(st: AcquireState) {
    st.coverage = {};
    delete st.common;
    if (st.offset === undefined) return;
    const query = this.db.prepare(
      "SELECT raw FROM bars WHERE tf=? ORDER BY raw ASC LIMIT 1 OFFSET ?",
    );
    for (const f of historyFrames) {
      if (!st.counts[f]) continue;
      const point = (i: number) =>
        Number(query.pluck().get(f, i)) - Number(st.offset);
      const n = f === "H1" ? 200 : 60;
      st.coverage[f] = {
        first: point(0),
        last: point(st.counts[f] - 1) + periodMs[f],
        warm: st.counts[f] >= n ? point(n - 1) + periodMs[f] : undefined,
      };
    }
    const spans = Object.values(st.coverage);
    if (spans.length === historyFrames.length) {
      const start = Math.max(...spans.map((b) => b.warm ?? Infinity)),
        end = Math.min(...spans.map((b) => b.last));
      if (start < end) st.common = [start, end];
    }
  }
  recover(now = Date.now()) {
    const st = this.state();
    if (
      !st.retryAt ||
      st.retryAt > now ||
      st.cancelled ||
      !["paused", "error"].includes(st.status) ||
      this.s.get<string>("control", "running") !== "running" ||
      !cfg.mt5
    )
      return;
    try {
      this.bridge.historyOffset(this.s);
    } catch {
      return;
    }
    this.control("history-resume", undefined, undefined, true);
  }
  tick() {
    const st = this.state();
    if (
      !ml.auto ||
      !cfg.mt5 ||
      st.cancelled ||
      ["paused", "running", "error"].includes(st.status) ||
      (st.nextSync ?? 0) > Date.now()
    )
      return;
    this.control("history-sync");
  }
  control(action: Command, from?: number, to?: number, automatic = false) {
    const st = this.state();
    if (action === "backfill-pause" || action === "backfill-cancel") {
      const pause = action === "backfill-pause";
      if (pause ? st.status !== "running" && !st.retryAt : st.status === "idle")
        throw Error("IDLE");
      this.token++;
      this.save({
        ...st,
        status: pause ? "paused" : "idle",
        cancelled: !pause,
        retryAt: undefined,
        nextSync: undefined,
        ...(pause
          ? {}
          : {
              cursor: undefined,
              frame: null,
              done: [],
              exhausted: [],
              error: undefined,
            }),
      });
      this.s.log("mermaid-history", { action, frame: st.frame });
      this.notify();
      return;
    }
    if (st.status === "running") return;
    // Section 60 RC5: history reads are read-only and independent of
    // TRADING_MODE. The rates bridge itself enforces the pinned demo identity.
    if (this.s.get<string>("control", "running") !== "running")
      throw Error("STOPPED");
    const resume =
      action === "history-resume" ||
      (action === "backfill" && st.status === "paused");
    if (resume && !["paused", "error"].includes(st.status)) throw Error("IDLE");
    if (!resume) {
      if (from !== undefined || to !== undefined) {
        if (
          action !== "backfill" ||
          from === undefined ||
          to === undefined ||
          !Number.isSafeInteger(from) ||
          !Number.isSafeInteger(to) ||
          from < FLOOR ||
          from >= to ||
          to > Date.now() ||
          to - from > 5 * 366 * 86400000
        )
          throw Error("INVALID_RANGE");
      }
      st.counts = this.counts();
      this.bounds(st);
      Object.assign(st, {
        mode: action,
        from,
        to: to ?? Date.now(),
        started: Date.now(),
        cursor: undefined,
        empty: 0,
        windowRows: 0,
        frame: null,
        done: [],
        exhausted: [],
        pages: 0,
        available: action === "history-check" ? {} : st.available,
        topUp: action === "history-sync",
      });
    }
    // A retry can come days later. A sync that read nothing yet must reach
    // the present, not the moment it first failed.
    if (automatic && st.mode === "history-sync" && !st.pages)
      st.to = Date.now();
    this.save({
      ...st,
      status: "running",
      cancelled: false,
      retryAt: undefined,
      retries: automatic ? Math.max(1, st.retries ?? 0) : 0,
      nextSync: undefined,
    });
    retry(this.s, "history:" + st.mode);
    this.s.log("mermaid-history", { action, resume });
    this.notify();
    const mine = ++this.token;
    this.run = (this.run ?? Promise.resolve()).then(() => this.loop(mine));
  }
  async stop() {
    if (!this.db.open) return;
    // Leave the durable running checkpoint distinct from an owner pause.
    this.token++;
    this.bridge.stop();
    await this.run;
    this.db.close();
  }
  private async fetch(
    frame: HistoryFrame,
    from: number,
    to: number,
    mine: number,
    offsetMs: number,
  ) {
    for (let attempt = 0; ; attempt++) {
      if (this.token !== mine) throw Error("CANCELLED");
      if (attempt > 60) throw Error("IPC_TIMEOUT");
      if (!this.bridge.busy) {
        try {
          return await this.bridge.call("rates", { frame, from, to, offsetMs });
        } catch (e) {
          const message = e instanceof Error ? e.message : "Unavailable";
          if (message !== "Unavailable" || attempt >= 60) throw e;
        }
      }
      await sleep(300);
    }
  }
  private insert(
    frame: HistoryFrame,
    raw: unknown,
    offset: number,
    from: number,
    to: number,
    check: boolean,
  ): number {
    if (!Array.isArray(raw) || raw.length > SLOTS + 1)
      throw Error("INVALID_RATES");
    const now = Date.now();
    const stmt = this.db.prepare(
      "INSERT OR IGNORE INTO bars VALUES(?,?,?,?,?,?)",
    );
    const matches = this.db.prepare(
      "SELECT 1 FROM bars WHERE tf=? AND raw=? AND o=? AND h=? AND l=? AND c=?",
    );
    let added = 0;
    this.db.transaction((rows: unknown[]) => {
      let last = 0;
      for (const row of rows) {
        if (!Array.isArray(row) || row.length !== 5)
          throw Error("INVALID_RATES");
        const [at, o, h, l, c] = row as number[];
        if (
          !Number.isSafeInteger(at) ||
          at - last < periodMs[frame] ||
          at % Math.min(periodMs[frame], 900000) ||
          at - offset < from ||
          at - offset >= to ||
          at - offset + periodMs[frame] > now ||
          ![o, h, l, c].every((x) => Number.isFinite(x) && x > 0) ||
          l > Math.min(o, c) ||
          h < Math.max(o, c) ||
          h >= instrument.maxPrice
        )
          throw Error("INVALID_RATES");
        if (!check) {
          const changes = stmt.run(frame, at, o, h, l, c).changes;
          if (!changes && !matches.get(frame, at, o, h, l, c))
            throw Error("INVALID_RATES");
          added += changes;
        }
        last = at;
      }
      if (!check)
        this.db
          .prepare("INSERT OR REPLACE INTO projection VALUES(1,?)")
          .run(offset);
    })(raw as number[][]);
    return added;
  }
  private async loop(mine: number) {
    try {
      for (;;) {
        if (this.token !== mine) break;
        const st = this.state();
        if (st.status !== "running") break;
        if (this.s.get<string>("control", "running") !== "running") {
          this.control("backfill-pause");
          break;
        }
        const frame = historyFrames.find((f) => !st.done.includes(f));
        const check = st.mode === "history-check";
        if (!frame) {
          const now = Date.now();
          this.save({
            ...st,
            status: "complete",
            frame: null,
            cursor: undefined,
            error: undefined,
            hint: undefined,
            recovered:
              st.error || st.retries || st.retryAt !== undefined
                ? now
                : st.recovered,
            retries: 0,
            lastSync: check ? st.lastSync : now,
            nextSync: check
              ? Math.max(now, (st.lastSync ?? 0) + 3600000)
              : now + 3600000,
          });
          this.s.log("mermaid-history", {
            action: "complete",
            counts: st.counts,
            exhausted: st.exhausted,
          });
          verified(this.s, "history:" + st.mode);
          if (!check) this.completed();
          break;
        }
        if (this.marketBusy()) {
          await sleep(100);
          continue;
        }
        const offset = this.bridge.historyOffset(this.s);
        if (
          !Number.isInteger(offset) ||
          offset % 900000 ||
          offset < -43200000 ||
          offset > 50400000
        )
          throw Error("NO_CLOCK");
        if (!st.pages && !check && st.offset !== offset) {
          st.offset = offset;
          this.bounds(st);
        }
        if (
          st.pages &&
          st.offset !== undefined &&
          st.offset !== offset &&
          !check
        )
          throw Error("CLOCK_DRIFT");
        const p = periodMs[frame],
          to = st.cursor ?? st.to ?? Date.now();
        const prior = st.coverage?.[frame];
        // Repair replays the stored span. Sync stops at the prior high water mark
        // only once the target is met. Replayed rows never count as missing pages.
        const full = st.counts[frame] >= targets[frame];
        const floor =
          st.from ??
          (prior && full && !check
            ? st.mode === "history-repair"
              ? prior.first
              : prior.last - p
            : FLOOR);
        const slots = check
          ? Math.min(SLOTS, Math.ceil((7 * 86400000) / p) + 2)
          : Math.min(SLOTS, Math.max(32, targets[frame] + 1));
        if (to <= floor) {
          st.done.push(frame);
          st.cursor = undefined;
          this.bounds(st);
          this.save(st);
          continue;
        }
        const from = Math.max(floor, to - slots * p, FLOOR);
        const rows = await this.fetch(frame, from, to, mine, offset);
        while (this.token === mine && this.marketBusy()) await sleep(100);
        if (this.token !== mine) break;
        if (this.bridge.historyOffset(this.s) !== offset)
          throw Error("CLOCK_DRIFT");
        if (this.s.get<string>("control", "running") !== "running") {
          this.control("backfill-pause");
          break;
        }
        if (!Array.isArray(rows)) throw Error("INVALID_RATES");
        const added = this.insert(frame, rows, offset, from, to, check);
        st.pages++;
        st.windowRows = (st.windowRows ?? 0) + rows.length;
        st.added += added;
        st.frame = frame;
        if (check) st.available = { ...st.available, [frame]: rows.length };
        else {
          st.offset = offset;
          st.counts[frame] += added;
        }
        st.empty = rows.length ? 0 : (st.empty ?? 0) + 1;
        const enough = st.counts[frame] >= targets[frame];
        const done =
          check ||
          from <= floor ||
          (!st.from &&
            (st.empty >= 2 || (enough && (!prior || from <= prior.first))));
        if (done) {
          if (check ? !rows.length : st.from ? st.windowRows === 0 : !enough)
            st.exhausted.push(frame);
          st.done.push(frame);
          st.cursor = undefined;
          st.empty = 0;
          st.windowRows = 0;
          if (!check) this.bounds(st);
        } else st.cursor = from;
        this.save(st);
        if (Date.now() - this.lastUpdate >= 750) {
          this.notify();
          this.lastUpdate = Date.now();
        }
        await sleep(100);
      }
    } catch (e) {
      if (mine === this.token) {
        const f = classify(e instanceof Error ? e.message : "");
        const st = this.state();
        this.save({
          ...st,
          status: "error",
          error: f.reason,
          hint: f.hint,
          lastError: f.reason,
          nextSync: undefined,
          retries: (st.retries ?? 0) + 1,
          retryAt:
            (st.retries ?? 0) < 6 &&
            (["broker", "timestamp", "stale"].includes(f.kind) ||
              f.reason === "HISTORY_UNAVAILABLE")
              ? Date.now() + Math.min(60000, 2000 * 2 ** (st.retries ?? 0))
              : undefined,
        });
        this.s.log("mermaid-history", { action: "error", error: f.reason });
        failed(this.s, "history:" + st.mode, f);
      }
    } finally {
      this.notify();
    }
  }
}
