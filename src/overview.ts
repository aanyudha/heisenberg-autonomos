// Read-only facts for the plain-language system summary. Never decides,
// sends or changes anything.
import type { Store } from "./store.js";
import { llmActivity, llmManifest } from "./llm.js";
import { backtestStatus } from "./backtest.js";
import { newsStatus } from "./news.js";

const HOUR = 3600000;
export type HourDecision = {
  // Close time of the H1 candle that was judged.
  close: number;
  mode: string;
  side: number;
  signal: boolean;
  approved: boolean;
  reason: string | null;
  entry: number | null;
  target: number | null;
  barrier: number | null;
};

// One row per closed H1 since local midnight. Around a restart the same candle
// can be judged twice; the demo's own verdict wins over the observer's.
export function today(s: Store, now = Date.now()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const from = start.getTime();
  const rows = s.db
    .prepare(
      `SELECT at, json_extract(body,'$.mode') AS mode,
        json_extract(body,'$.plan.side') AS side,
        json_extract(body,'$.plan.order.entry') AS entry,
        json_extract(body,'$.plan.order.target') AS target,
        json_extract(body,'$.plan.order.barrier') AS barrier,
        json_extract(body,'$.validation.approved') AS approved,
        json_extract(body,'$.validation.reason') AS reason
      FROM events WHERE kind='trading-plan' AND at BETWEEN ? AND ?
        AND json_extract(body,'$.mode')<>'paper' ORDER BY id`,
    )
    .all(from, now) as {
    at: number;
    mode: string;
    side: number;
    entry: number | null;
    target: number | null;
    barrier: number | null;
    approved: number;
    reason: string | null;
  }[];
  const hours = new Map<number, HourDecision>();
  for (const r of rows) {
    const close = Math.floor(r.at / HOUR) * HOUR,
      prior = hours.get(close);
    if (prior?.mode === "demo" && r.mode !== "demo") continue;
    hours.set(close, {
      close,
      mode: r.mode,
      side: r.side,
      signal: r.entry !== null,
      approved: !!r.approved,
      reason: r.reason,
      entry: r.entry,
      target: r.target,
      barrier: r.barrier,
    });
  }
  const count = (sql: string) =>
    (s.db.prepare(sql).get(from, now) as { n: number }).n;
  const closed = s.db
    .prepare(
      `SELECT count(*) AS n, sum(json_extract(body,'$.pnl')) AS pnl
      FROM events WHERE kind='demo-close' AND at BETWEEN ? AND ?`,
    )
    .get(from, now) as { n: number; pnl: number | null };
  return {
    from,
    decisions: [...hours.values()],
    // Positions MT5 confirmed, without the owner's technical test orders.
    opened: count(
      `SELECT count(*) AS n FROM events v WHERE kind='demo-verified'
        AND at BETWEEN ? AND ? AND NOT EXISTS (SELECT 1 FROM events i
          WHERE i.kind='demo-intent' AND json_extract(i.body,'$.source')='technical'
          AND json_extract(i.body,'$.id')=json_extract(v.body,'$.id'))`,
    ),
    closed: closed.n,
    pnl: closed.pnl,
  };
}

export function overview(s: Store, now = Date.now()) {
  const m = llmManifest(),
    gate = m?.gate as
      | {
          eligible?: boolean;
          wf_pf_wins?: number;
        }
      | undefined,
    act = llmActivity(),
    b = backtestStatus(now).result,
    news = newsStatus(now);
  return {
    today: today(s, now),
    ai: m
      ? {
          layers: Number((m.model as { n_layers?: number })?.n_layers) || null,
          arch: String((m.model as { arch?: string })?.arch ?? "transformer"),
          gruHidden:
            Number((m.model as { gru_hidden?: number })?.gru_hidden) || null,
          eligible: !!gate?.eligible,
          wins: gate?.wf_pf_wins ?? null,
          folds: m.folds.filter((f) => f.name.startsWith("wf")).length,
          running: !!act?.alive,
        }
      : null,
    backtest: b
      ? {
          from: b.from,
          to: b.to,
          trades: b.summary.trades,
          pf: b.summary.pf,
          winRate: b.summary.winRate,
        }
      : null,
    // Schedule only. No order decision reads this.
    news: news.available
      ? {
          minutes: news.minutes,
          near: news.near,
          next: news.next.find((e) => e.tier === "high" && e.at > now) ?? null,
        }
      : null,
  };
}
