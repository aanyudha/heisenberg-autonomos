import type { Store } from "./store.js";

export type ReportQuery = {
  from?: number;
  to?: number;
  channel?: string;
  symbol?: string;
};

type CloseRow = {
  at?: number;
  pnl?: number;
  reason?: string;
  channel?: string;
  strategy?: string;
  symbol?: string;
  costs?: number;
};

function round(n: number, digits = 2) {
  const p = 10 ** digits;
  return Math.round(n * p) / p;
}

/**
 * Read-only aggregation over the existing decision journal and close events.
 * Missing evidence stays null. Nothing here changes trading state.
 */
export function reportSummary(s: Store, q: ReportQuery = {}) {
  const from = Number.isFinite(q.from) ? q.from! : 0;
  const to = Number.isFinite(q.to) ? q.to! : Number.MAX_SAFE_INTEGER;
  const channel = q.channel ?? "paper";
  const rows = s.db
    .prepare(
      "SELECT id,at,kind,body FROM events WHERE kind IN ('close','demo-close') AND at>=? AND at<=? ORDER BY at ASC, id ASC",
    )
    .all(from, to) as { id: number; at: number; kind: string; body: string }[];
  const trades: {
    id: number;
    at: number;
    pnl: number;
    reason: string;
    channel: string;
    strategy: string;
    symbol: string;
    costs: number | null;
  }[] = [];
  for (const row of rows) {
    let body: CloseRow;
    try {
      body = JSON.parse(row.body) as CloseRow;
    } catch {
      continue;
    }
    if (!body || typeof body.pnl !== "number" || !Number.isFinite(body.pnl))
      continue;
    const ch = row.kind === "demo-close" ? "demo" : (body.channel ?? "paper");
    if (channel !== "all" && ch !== channel) continue;
    if (q.symbol && body.symbol !== q.symbol) continue;
    trades.push({
      id: row.id,
      at: row.at,
      pnl: body.pnl,
      reason: body.reason ?? "",
      channel: ch,
      strategy: body.strategy ?? "—",
      symbol: body.symbol ?? "—",
      costs:
        typeof body.costs === "number" && Number.isFinite(body.costs)
          ? body.costs
          : null,
    });
  }
  const pnls = trades.map((t) => t.pnl);
  const wins = pnls.filter((x) => x > 0),
    losses = pnls.filter((x) => x < 0),
    flat = pnls.filter((x) => x === 0);
  const grossProfit = round(wins.reduce((a, b) => a + b, 0)),
    grossLoss = round(Math.abs(losses.reduce((a, b) => a + b, 0))),
    netProfit = round(pnls.reduce((a, b) => a + b, 0));
  let peak = 0,
    cumulative = 0,
    maxDrawdown = 0;
  let streakWin = 0,
    streakLoss = 0,
    bestWin = 0,
    bestLoss = 0;
  for (const pnl of pnls) {
    cumulative += pnl;
    peak = Math.max(peak, cumulative);
    maxDrawdown = Math.max(maxDrawdown, peak - cumulative);
    if (pnl > 0) {
      streakWin++;
      streakLoss = 0;
      bestWin = Math.max(bestWin, streakWin);
    } else if (pnl < 0) {
      streakLoss++;
      streakWin = 0;
      bestLoss = Math.max(bestLoss, streakLoss);
    } else {
      streakWin = 0;
      streakLoss = 0;
    }
  }
  const n = pnls.length;
  const has = (x: number) => (n > 0 ? x : null);
  const daily: Record<string, { pnl: number; trades: number }> = {};
  for (const t of trades) {
    const day = new Date(t.at).toISOString().slice(0, 10);
    daily[day] ??= { pnl: 0, trades: 0 };
    daily[day].pnl = round(daily[day].pnl + t.pnl);
    daily[day].trades++;
  }
  const costs =
    n && trades.every((t) => t.costs !== null)
      ? round(trades.reduce((a, t) => a + (t.costs ?? 0), 0))
      : null;
  const byStrategy: Record<
    string,
    { trades: number; wins: number; net: number }
  > = Object.create(null);
  for (const t of trades) {
    byStrategy[t.strategy] ??= { trades: 0, wins: 0, net: 0 };
    byStrategy[t.strategy].trades++;
    if (t.pnl > 0) byStrategy[t.strategy].wins++;
    byStrategy[t.strategy].net = round(byStrategy[t.strategy].net + t.pnl);
  }
  const metrics = {
    totalTrades: n,
    winningTrades: wins.length,
    losingTrades: losses.length,
    breakEvenTrades: flat.length,
    winRate: has(n ? round((wins.length * 100) / n, 1) : 0),
    grossProfit: has(grossProfit),
    grossLoss: has(grossLoss),
    netProfit: has(netProfit),
    averageProfit: wins.length ? round(grossProfit / wins.length) : null,
    averageLoss: losses.length ? round(grossLoss / losses.length) : null,
    maxDrawdown: has(round(maxDrawdown)),
    profitFactor:
      losses.length && grossLoss > 0 ? round(grossProfit / grossLoss) : null,
    expectancy: has(n ? round(netProfit / n) : 0),
    consecutiveWins: has(bestWin),
    consecutiveLosses: has(bestLoss),
    totalCosts: costs,
  };
  const decisions = (
    s.db
      .prepare(
        "SELECT id,at,body FROM events WHERE kind IN ('market-analysis','decision') AND at>=? AND at<=? ORDER BY at DESC, id DESC LIMIT 100",
      )
      .all(from, to) as { id: number; at: number; body: string }[]
  ).map((r) => {
    try {
      const b = JSON.parse(r.body) as Record<string, unknown>;
      return { id: r.id, at: r.at, body: b };
    } catch {
      return { id: r.id, at: r.at, body: {} };
    }
  });
  return {
    generatedAt: Date.now(),
    filters: { from, to, channel },
    metrics,
    daily,
    byStrategy,
    trades: trades.slice().reverse(),
    decisions,
  };
}

export function paperRealized(s: Store, now = new Date()) {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  const week = new Date(day);
  week.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  return s.db
    .prepare(
      `SELECT sum(CASE WHEN at>=? THEN pnl END) AS dayPnl, sum(pnl) AS weekPnl
    FROM (SELECT at,json_extract(body,'$.pnl') AS pnl FROM events
    WHERE kind='close' AND at BETWEEN ? AND ? AND json_valid(body)
    AND coalesce(json_extract(body,'$.channel'),'paper')='paper')
    WHERE typeof(pnl) IN ('real','integer')`,
    )
    .get(day.getTime(), week.getTime(), now.getTime()) as {
    dayPnl: number | null;
    weekPnl: number | null;
  };
}
