import { risk, instrument } from "./config.js";
import { isFuture, isStale } from "./time.js";
export type Bar = [number, number, number, number, number];
export interface Quote {
  costFloor?: number;
  at: number;
  bid: number;
  ask: number;
  tick: number;
  value: number;
  minimum: number;
  maximum: number;
  step: number;
  margin: number;
  distance: number;
  bars: Bar[];
  demo: Record<string, number>;
}
export function validate(raw: unknown): Quote {
  const q = raw as Quote;
  if (
    !q ||
    ![
      q.at,
      q.bid,
      q.ask,
      q.tick,
      q.value,
      q.minimum,
      q.maximum,
      q.step,
      q.margin,
    ].every((v) => Number.isFinite(v) && v > 0) ||
    !Number.isFinite(q.distance) ||
    q.distance < 0 ||
    q.ask < q.bid ||
    q.maximum < q.minimum ||
    !Array.isArray(q.bars) ||
    q.bars.length < 60 ||
    q.bars.length > 500
  )
    throw Error("Invalid quote");
  for (const [i, b] of q.bars.entries()) {
    const [t, o, h, l, c] = b;
    if (
      b.length !== 5 ||
      !b.every((v) => Number.isFinite(v) && v > 0) ||
      t % 300000 ||
      t + 300000 > q.at ||
      (i && t <= q.bars[i - 1][0]) ||
      l > Math.min(o, c) ||
      h < Math.max(o, c)
    )
      throw Error("Invalid candle");
  }
  return q;
}
const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
function ema(a: number[], n: number) {
  return a
    .slice(n)
    .reduce((v, x) => v + (2 * (x - v)) / (n + 1), avg(a.slice(0, n)));
}
export function indicators(b: Bar[]) {
  const prices = b.map((x) => x[4]),
    last = prices.at(-1)!;
  const changes = prices
    .slice(-14)
    .map((x, i) => x - prices[prices.length - 15 + i]);
  const up = avg(changes.map((x) => Math.max(0, x))),
    down = avg(changes.map((x) => Math.max(0, -x)));
  const atr = avg(
    b.slice(-14).map(([, , h, l], i) => {
      const prev = prices[prices.length - 15 + i];
      return Math.max(h, prev) - Math.min(l, prev);
    }),
  );
  const sma = avg(prices.slice(-20)),
    sd = Math.sqrt(avg(prices.slice(-20).map((x) => (x - sma) ** 2)));
  const fast = ema(prices, 20),
    slow = ema(prices, 50);
  const high = Math.max(...b.slice(-21, -1).map((x) => x[2])),
    low = Math.min(...b.slice(-21, -1).map((x) => x[3]));
  return {
    last,
    fast,
    slow,
    atr,
    sma,
    upper: sma + 2 * sd,
    lower: sma - 2 * sd,
    rsi: up + down ? (100 * up) / (up + down) : 50,
    macd: ema(prices, 12) - ema(prices, 26),
    high,
    low,
    regime: fast > slow ? "up" : fast < slow ? "down" : "flat",
  };
}
export function signal(i: ReturnType<typeof indicators>, strategy = "trend") {
  if (strategy === "breakout")
    return i.last > i.high ? 1 : i.last < i.low ? -1 : 0;
  if (strategy === "reversion")
    return i.last < i.lower && i.rsi < 30
      ? 1
      : i.last > i.upper && i.rsi > 70
        ? -1
        : 0;
  if (strategy === "pullback" && Math.abs(i.last - i.fast) > i.atr) return 0;
  return i.fast > i.slow && i.last > i.fast && i.rsi > 50 && i.rsi < 70
    ? 1
    : i.fast < i.slow && i.last < i.fast && i.rsi < 50 && i.rsi > 30
      ? -1
      : 0;
}
export const policies = [
  "fixed",
  "breakEven",
  "trailing",
  "time",
  "invalidation",
  // Source C only: Mermaid decides each closed H1 to hold, tighten SL or close
  // (owner request 2026-12-31). Locked until the style passes its test.
  "mermaidSafe",
  "mermaidBig",
] as const;
export type Policy = (typeof policies)[number];
export function tighter(
  p: {
    side: number;
    entry: number;
    stop: number;
    initial: number;
    target: number;
  },
  q: Quote,
  policy: Policy,
) {
  const price = p.side === 1 ? q.bid : q.ask,
    move = (price - p.entry) * p.side;
  if (move < p.initial || (policy !== "breakEven" && policy !== "trailing"))
    return;
  const next =
    policy === "trailing" && move >= 1.5 * p.initial
      ? price - p.side * p.initial
      : p.entry;
  const stop =
    (p.side === 1 ? Math.floor(next / q.tick) : Math.ceil(next / q.tick)) *
    q.tick;
  if (
    (stop - p.stop) * p.side >= q.tick * 0.99 &&
    (price - stop) * p.side > q.distance &&
    (price - p.stop) * p.side > q.distance &&
    (p.target - price) * p.side > q.distance
  )
    return stop;
}
interface Position {
  costFloor?: number;
  policy?: Policy;
  side: number;
  entry: number;
  stop: number;
  target: number;
  initial: number;
  volume: number;
  opened: number;
  mfe: number;
  mae: number;
}
export function initial(balance = 10000) {
  return {
    balance,
    equity: balance,
    peak: balance,
    day: balance,
    week: balance,
    date: "",
    weekKey: 0,
    streak: 0,
    last: 0,
    lastLoss: 0,
    lastBar: 0,
    position: null as Position | null,
  };
}
type Account = ReturnType<typeof initial>;
export function mark(a: Account, now: number) {
  const date = new Date(now),
    day = date.toISOString().slice(0, 10),
    week = Math.floor((now + 3 * 86400000) / 604800000);
  if (a.date !== day) {
    a.date = day;
    a.day = a.equity;
  }
  if (a.weekKey !== week) {
    a.weekKey = week;
    a.week = a.equity;
  }
  a.peak = Math.max(a.peak, a.equity);
}
export function size(
  q: Quote,
  a: Account,
  side: number,
  stop: number,
  target: number,
  now: number,
) {
  const entry = side === 1 ? q.ask : q.bid;
  const distance = (entry - stop) * side;
  const cost = Math.max(q.costFloor ?? 0, 7 + 2 * q.value);
  const loss = (distance / q.tick) * q.value + cost;
  const reward = (((target - entry) * side) / q.tick) * q.value - cost;
  const budget = Math.min(
    (a.equity * risk.trade) / 100,
    ...[
      [a.day, risk.day],
      [a.week, risk.week],
      [a.peak, risk.draw],
    ].map(([base, pct]) => a.equity - base * (1 - pct / 100)),
  );
  const required = Math.max(
    (loss * q.minimum * 100) / risk.trade,
    q.minimum * q.margin * 2,
  );
  const volume = Number(
    (
      Math.floor(
        Math.min(budget / loss, a.equity / (2 * q.margin), q.maximum, 1) /
          q.step,
      ) * q.step
    ).toFixed(8),
  );
  const weekday = new Date(now).getUTCDay();
  const reason =
    ![1, -1].includes(side) ||
    ![budget, loss, reward, required, volume].every(Number.isFinite)
      ? "invalid"
      : isStale(q.at, now, 15000) || isFuture(q.at, now)
        ? "stale"
        : weekday === 0 || weekday === 6
          ? "session"
          : q.ask - q.bid > instrument.maxSpreadPips * instrument.pip + 1e-12
            ? "spread"
            : a.position || a.last >= q.at
              ? "duplicate"
              : now - a.lastLoss < 3600000 || a.streak >= risk.streak
                ? "cooldown"
                : distance <= 0 || distance < q.distance + q.ask - q.bid
                  ? "stop"
                  : // TP sits exactly on the minimum. Ignore float residue only:
                    // one tick is 1 USD per lot, far above this margin.
                    reward < loss * risk.rr - 1e-6
                    ? "reward"
                    : budget <= 0
                      ? "limit"
                      : volume < q.minimum || volume * loss > budget + 1e-8
                        ? "capital"
                        : null;
  return {
    reason,
    volume: reason ? 0 : volume,
    required,
    loss,
    budget,
    entry,
    stop,
    target,
  };
}
export function step(
  a: Account,
  q: Quote,
  now: number,
  allow: boolean,
  force = false,
  strategy = "trend",
  approved?: { proposal: ReturnType<typeof size>; side: number },
  policy?: Policy,
  invalidated = false,
) {
  mark(a, now);
  const i = indicators(q.bars),
    side = approved?.side ?? signal(i, strategy),
    bar = q.bars.at(-1)![0];
  const p = a.position;
  if (isStale(q.at, now, 15000) || isFuture(q.at, now))
    return { action: "WAIT", reason: "stale" };
  if (p) {
    const price = p.side === 1 ? q.bid : q.ask,
      move = (price - p.entry) * p.side;
    const pnl =
      ((move / q.tick) * q.value - (p.costFloor ?? 7 + 2 * q.value)) * p.volume;
    a.equity = a.balance + pnl;
    a.peak = Math.max(a.peak, a.equity);
    p.mfe = Math.max(p.mfe, pnl);
    p.mae = Math.min(p.mae, pnl);
    const reason = force
      ? "owner"
      : (price - p.stop) * p.side <= 0
        ? "stop"
        : (price - p.target) * p.side >= 0
          ? "target"
          : (!p.policy || p.policy === "time") && now - p.opened >= 86400000
            ? "time"
            : (
                  p.policy
                    ? p.policy === "invalidation" && invalidated
                    : side === -p.side
                )
              ? "reversal"
              : null;
    if (reason) {
      a.balance = a.equity;
      a.position = null;
      a.streak = pnl < 0 ? a.streak + 1 : 0;
      if (pnl < 0) a.lastLoss = now;
      a.lastBar = bar;
      return { action: "CLOSE", reason, pnl, price, position: p };
    }
    if (p.policy) p.stop = tighter(p, q, p.policy) ?? p.stop;
    else if (move >= p.initial) {
      const next =
        p.entry + p.side * (move >= 1.5 * p.initial ? move - p.initial : 0);
      if ((next - p.stop) * p.side > 0) p.stop = next;
    }
    return { action: "HOLD", pnl };
  }
  if (!allow || !side || bar <= a.lastBar || now - bar > 630000)
    return { action: "WAIT", reason: !allow ? "policy" : "signal" };
  a.lastBar = bar;
  const entry = side === 1 ? q.ask : q.bid,
    dist = Math.ceil((2 * i.atr) / q.tick) * q.tick;
  const proposal =
    approved?.proposal ??
    size(
      q,
      a,
      side,
      entry - side * dist,
      entry +
        side *
          (risk.rr * dist +
            (risk.rr + 1) * (7 / q.value + 2) * q.tick +
            q.tick),
      now,
    );
  if (proposal.reason) return { action: "REJECT_TRADE", proposal };
  a.position = {
    side,
    entry,
    stop: proposal.stop,
    target: proposal.target,
    volume: proposal.volume,
    initial: Math.abs(entry - proposal.stop),
    opened: now,
    policy,
    costFloor: q.costFloor,
    mfe: 0,
    mae: 0,
  };
  a.last = q.at;
  return { action: side === 1 ? "BUY" : "SELL", proposal };
}
export function metrics(values: number[]) {
  const wins = values.filter((x) => x > 0),
    losses = values.filter((x) => x < 0);
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  let total = 0,
    peak = 0,
    drawdown = 0;
  for (const x of values) {
    total += x;
    peak = Math.max(peak, total);
    drawdown = Math.max(drawdown, peak - total);
  }
  return {
    n: values.length,
    net: total,
    gross: sum(wins),
    loss: sum(losses),
    winRate: values.length ? wins.length / values.length : null,
    expectancy: values.length ? avg(values) : null,
    factor: losses.length ? -sum(wins) / sum(losses) : null,
    drawdown,
  };
}
export function replay(q: Quote, strategy: string) {
  const a = initial(),
    profits: number[] = [];
  for (let j = 60; j < q.bars.length; j++) {
    const [at, o, h, l] = q.bars[j],
      spread = q.ask - q.bid;
    const sample = {
      ...q,
      bars: q.bars.slice(0, j),
      at,
      bid: o,
      ask: o + spread,
    };
    const result = step(a, sample, at, true, false, strategy);
    if (result.pnl !== undefined && result.action === "CLOSE")
      profits.push(result.pnl);
    const p = a.position;
    if (!p) continue;
    const buy = p.side === 1;
    // Resolve ambiguous intrabar paths against the position.
    const hitStop = buy ? l <= p.stop : h + spread >= p.stop;
    const hitTarget = buy ? h >= p.target : l + spread <= p.target;
    if (hitStop || hitTarget) {
      const bid = (hitStop ? p.stop : p.target) - (buy ? 0 : spread);
      const exit = step(
        a,
        { ...sample, bid, ask: bid + spread },
        at,
        false,
        true,
      );
      if (exit.pnl !== undefined) profits.push(exit.pnl);
    }
  }
  return { strategy, ...metrics(profits), open: !!a.position };
}
