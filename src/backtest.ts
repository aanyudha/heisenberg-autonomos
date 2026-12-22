// Read-only backtest of signal source A with the live decision functions.
// Opens history.db, observed.json and cost_config read-only; never MT5.
// It runs in its own process (npm run backtest:trend) and writes progress and
// results below <root>/backtests, which the dashboard only reads.
import Database from "better-sqlite3";
import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  renameSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import {
  alignedSignal,
  analyse,
  align,
  candidate,
  type Frame,
  type Snapshot,
} from "./analysis.js";
import { initial, mark, size, type Bar } from "./engine.js";
import { risk, root, ml, instrument } from "./config.js";
import {
  NEWS_WINDOW_MS,
  newsNear,
  toUtc,
  readCalendar,
  type NewsEvent,
} from "./news.js";

const M5 = 300000,
  M15 = 900000,
  H1 = 3600000,
  PIP = instrument.pip,
  TICK = instrument.tick;
type Costs = {
  spread: number;
  commission: number;
  slippage: number;
  latency: number;
  swapLong: number;
  swapShort: number;
};
export function load() {
  if (!existsSync(join(ml.data, "history.db"))) throw Error("NO_HISTORY");
  const db = new Database(join(ml.data, "history.db"), { readonly: true });
  const offset = db
    .prepare("SELECT offsetMs FROM projection WHERE id=1")
    .pluck()
    .get() as number;
  const live = join(ml.data, "observed.json");
  const seen = existsSync(live) ? JSON.parse(readFileSync(live, "utf8")) : {};
  const utc = toUtc(
    offset,
    db.prepare("SELECT max(raw) FROM bars").pluck().get() as number,
  );
  const frame = (tf: string) => {
    const rows = db
      .prepare("SELECT raw,o,h,l,c FROM bars WHERE tf=? ORDER BY raw")
      .raw()
      .all(tf) as Bar[];
    const last = rows.at(-1)![0];
    const extra = (seen[tf] ?? []).filter((r: number[]) => r[5] > last);
    return [
      ...rows.map(([t, o, h, l, c]): Bar => [utc(t), o, h, l, c]),
      ...extra.map((r: number[]) => r.slice(0, 5) as Bar),
    ];
  };
  const data: Data = { M5: frame("M5"), M15: frame("M15"), H1: frame("H1") };
  db.close();
  extend(data, utc);
  const f = new Database(join(root, "forex.db"), { readonly: true });
  const body = f
    .prepare("SELECT body FROM cost_config ORDER BY at DESC LIMIT 1")
    .pluck()
    .get() as string;
  f.close();
  const calendar = readCalendar();
  return {
    data,
    costs: JSON.parse(body) as Costs,
    news: calendar?.events ?? [],
  };
}
// Older M15 and M5 bars of the same broker feed, downloaded once. H1 comes
// from M15, and exits use M15 bars where M5 is not available (stop first).
export function extend(d: Data, utc: (raw: number) => number, path?: string) {
  const file = path ?? join(ml.data, "history_long.db");
  if (!existsSync(file)) return d;
  const db = new Database(file, { readonly: true });
  const older = (tf: string, before: number) =>
    (
      db
        .prepare("SELECT raw,o,h,l,c FROM bars WHERE tf=? ORDER BY raw")
        .raw()
        .all(tf) as Bar[]
    )
      .map(([t, o, h, l, c]): Bar => [utc(t), o, h, l, c])
      .filter((b) => b[0] < before);
  d.M5 = [...older("M5", d.M5[0][0]), ...d.M5];
  d.M15 = [...older("M15", d.M15[0][0]), ...d.M15];
  db.close();
  const first = d.H1[0][0],
    h1: Bar[] = [];
  for (const [t, o, h, l, c] of d.M15) {
    const at = Math.floor(t / H1) * H1;
    if (at >= first) break;
    const b = h1.at(-1);
    if (b?.[0] === at) {
      b[2] = Math.max(b[2], h);
      b[3] = Math.min(b[3], l);
      b[4] = c;
    } else h1.push([at, o, h, l, c]);
  }
  d.H1 = [...h1, ...d.H1];
  const start = d.M5[0][0],
    coarse = d.M15.filter((b) => b[0] + M15 <= start);
  d.coarse = coarse.length;
  d.M5 = [...coarse, ...d.M5];
  return d;
}
// Index of the first bar that closes after t.
const closedBefore = (b: Bar[], ms: number, t: number) => {
  let a = 0,
    z = b.length;
  while (a < z) {
    const m = (a + z) >> 1;
    if (b[m][0] + ms <= t) a = m + 1;
    else z = m;
  }
  return a;
};
export type Trade = {
  at: number;
  side: number;
  entry: number;
  stop: number;
  target: number;
  slPips: number;
  tpPips: number;
  exitAt: number;
  exit: "SL" | "TP" | "END";
  pips: number;
  r: number;
  usd: number;
  volume: number;
};
// One strategy A signal and how it ended after costs. "room" tells whether the
// demo's sixth condition passed, so refused signals are lessons too.
export type Signal = {
  at: number;
  side: number;
  room: boolean;
  // Pips to the H1 level ahead (0 or less: already beyond it) and behind.
  roomPips: number;
  backPips: number;
  slPips: number;
  tpPips: number;
  exitAt: number;
  exit: "SL" | "TP";
  pips: number;
};
export type Options = {
  costs: Costs;
  limits: boolean; // keep the permanent stops (3 losses, 5% drawdown)
  room: boolean; // keep the room-to-TP filter
  every?: boolean; // judge each signal on its own, as Mermaid's lessons
  news?: NewsEvent[]; // no new entry close to one of these releases
  // Another instrument: price of one pip and one tick (EURUSD by default).
  // A pip must be worth 10 USD per lot, as for EURUSD and XAUUSD.
  pip?: number;
  tick?: number;
};
// The first `coarse` bars of M5 are M15 bars from before M5 history starts.
export type Data = { M5: Bar[]; M15: Bar[]; H1: Bar[]; coarse?: number };
// Indicators depend on the bars only, so variants of one run share them.
const seenViews = new WeakMap<Data, Map<number, Frame[]>>();
export function run(
  d: Data,
  o: Options,
  onStep: (now: number, from: number, trades: Trade[]) => void = () => {},
) {
  const { costs: c } = o,
    pip = o.pip ?? PIP,
    tick = o.tick ?? TICK,
    spread = c.spread * pip;
  // Price bars are bid. A SELL leaves on the ask.
  const exitOf = (
    i0: number,
    side: number,
    stop: number,
    target: number,
  ): { i: number; price: number; exit: Trade["exit"] } => {
    for (let i = i0; i < d.M5.length; i++) {
      const add = side === 1 ? 0 : spread,
        [, op, h, l] = d.M5[i];
      const open = op + add,
        hi = h + add,
        lo = l + add;
      if ((open - stop) * side <= 0) return { i, price: open, exit: "SL" };
      if (side === 1 ? lo <= stop : hi >= stop)
        return { i, price: stop, exit: "SL" };
      if (side === 1 ? hi >= target : lo <= target)
        return { i, price: target, exit: "TP" };
    }
    const b = d.M5.at(-1)!;
    return {
      i: d.M5.length - 1,
      price: b[4] + (side === 1 ? 0 : spread),
      exit: "END",
    };
  };
  const net = (side: number, entry: number, price: number, hours: number) =>
    ((price - entry) * side) / pip -
    c.slippage -
    c.latency -
    c.commission / 10 -
    (side === 1 ? c.swapLong : c.swapShort) * hours;
  const trades: Trade[] = [],
    signals: Signal[] = [],
    log: Record<string, unknown>[] = [],
    funnel: Record<string, number> = {},
    sole: Record<string, number> = {},
    fails: Record<string, number> = {};
  let decisions = 0,
    account = initial(3005.12),
    halted: { at: number; why: string } | null = null,
    decided = 0,
    until = 0;
  const start = Math.max(d.M5[61][0], d.M15[501][0], d.H1[501][0]);
  const endOf = (i: number) => d.M5[i][0] + (i < (d.coarse ?? 0) ? M15 : M5);
  const cache = seenViews.get(d) ?? new Map<number, Frame[]>();
  seenViews.set(d, cache);
  for (let i = 0; i < d.M5.length; i++) {
    const now = d.M5[i][0];
    if (now < start || now < until) continue;
    const h = closedBefore(d.H1, H1, now),
      bar = d.H1[h - 1][0];
    if (decided >= bar) continue;
    // Live staleness rule for H1 and faster frames.
    if (now - (bar + H1) > H1 + 60000) continue;
    const m = closedBefore(d.M15, M15, now);
    if (now - (d.M15[m - 1][0] + M15) > M15 + 60000) continue;
    const day = new Date(now).getUTCDay();
    if (day === 0 || day === 6) continue;
    const views =
      cache.get(now) ??
      ([
        analyse("H1", d.H1.slice(h - 500, h)),
        analyse("M15", d.M15.slice(m - 500, m)),
      ] as Frame[]);
    cache.set(now, views);
    const bid = d.M5[i][1],
      ask = bid + spread;
    const q = {
      at: now,
      bid,
      ask,
      tick: tick,
      value: 1,
      minimum: 0.01,
      maximum: 500,
      step: 0.01,
      // About 1:100 leverage, as on the demo account.
      margin: (ask * instrument.contract) / 100,
      distance: 0,
      costFloor: 9,
      bars: [d.M5[i - 1]],
    } as unknown as Snapshot;
    decided = bar;
    decisions++;
    onStep(now, start, trades);
    mark(account, now);
    if (!o.limits) {
      account.streak = Math.min(account.streak, risk.streak - 1);
      account.peak = account.equity;
    }
    const [s, t] = views,
      side = s.direction;
    const checks: [string, boolean][] = [
      ["trend", side !== 0],
      ["timing", side !== 0 && t.direction === side],
      ["rsiH1", side * (s.rsi - 50) > 0],
      ["rsiM15", side * (t.rsi - 50) > 0],
      ["fresh", !s.exhaustion && !t.exhaustion],
    ];
    const al = align(views),
      plan = candidate(q, account, { ...al, eligible: side !== 0 }, [], false);
    if (plan.order) checks.push(["room", plan.order.realistic]);
    const bad = checks.filter((x) => !x[1]).map((x) => x[0]);
    for (const k of bad) fails[k] = (fails[k] ?? 0) + 1;
    if (bad.length === 1) sole[bad[0]] = (sole[bad[0]] ?? 0) + 1;
    let first = bad[0];
    const eligible = alignedSignal(s, t) !== 0;
    if (eligible !== !bad.some((k) => k !== "room"))
      throw Error("condition mismatch");
    if (o.every) {
      if (!eligible || !plan.order) continue;
      const { stop, target, realistic } = plan.order,
        z = size(q, initial(3005.12), side, stop, target, now);
      if (z.reason) continue;
      const x = exitOf(i, side, stop, target);
      if (x.exit === "END") continue;
      const exitAt = endOf(x.i);
      signals.push({
        at: now,
        side,
        room: realistic,
        roomPips:
          (((side === 1 ? s.resistance : s.support) - z.entry) * side) / pip,
        backPips:
          ((z.entry - (side === 1 ? s.support : s.resistance)) * side) / pip,
        slPips: Math.abs(z.entry - stop) / pip,
        tpPips: Math.abs(target - z.entry) / pip,
        exitAt,
        exit: x.exit,
        pips: net(side, z.entry, x.price, (exitAt - now) / H1),
      });
      continue;
    }
    if (first === "room" && !o.room) first = "";
    if (!first && o.news && newsNear(o.news, now, ["high", "medium"]))
      first = "news";
    if (!first && plan.order) {
      const { stop, target } = plan.order,
        z = size(q, account, side, stop, target, now);
      if (z.reason) {
        first = "limit:" + z.reason;
        if (
          o.limits &&
          !halted &&
          (account.streak >= risk.streak || z.reason === "limit")
        )
          halted = {
            at: now,
            why: account.streak >= risk.streak ? "streak" : "limit",
          };
      } else {
        const x = exitOf(i, side, stop, target),
          exitAt = endOf(x.i),
          pips = net(side, z.entry, x.price, (exitAt - now) / H1),
          sl = Math.abs(z.entry - stop) / pip,
          usd = pips * 10 * z.volume;
        trades.push({
          at: now,
          side,
          entry: z.entry,
          stop,
          target,
          slPips: sl,
          tpPips: Math.abs(target - z.entry) / pip,
          exitAt,
          exit: x.exit,
          pips,
          r: pips / sl,
          usd,
          volume: z.volume,
        });
        account.balance += usd;
        account.equity = account.balance;
        account.streak = usd < 0 ? account.streak + 1 : 0;
        if (usd < 0) account.lastLoss = exitAt;
        account = { ...account, peak: Math.max(account.peak, account.equity) };
        until = exitAt;
        first = "entry";
      }
    }
    funnel[first] = (funnel[first] ?? 0) + 1;
    log.push({ now, side, first, order: plan.order });
  }
  return {
    trades,
    signals,
    funnel,
    sole,
    fails,
    decisions,
    halted,
    log,
    from: start,
    to: d.M5.at(-1)![0] + M5,
    exitOf,
    net,
  };
}
export function stats(t: Trade[], weeks: number) {
  const win = t.filter((x) => x.r > 0),
    sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const up = sum(win.map((x) => x.r)),
    down = -sum(t.filter((x) => x.r <= 0).map((x) => x.r));
  let eq = 0,
    peak = 0,
    dd = 0,
    streak = 0,
    worst = 0,
    usd = 3005.12,
    top = usd,
    ddp = 0;
  for (const x of t) {
    eq += x.r;
    peak = Math.max(peak, eq);
    dd = Math.max(dd, peak - eq);
    streak = x.r <= 0 ? streak + 1 : 0;
    worst = Math.max(worst, streak);
    usd += x.usd;
    top = Math.max(top, usd);
    ddp = Math.max(ddp, 1 - usd / top);
  }
  return {
    trades: t.length,
    perWeek: +(t.length / weeks).toFixed(2),
    winRate: t.length ? +((100 * win.length) / t.length).toFixed(1) : null,
    pf: down ? +(up / down).toFixed(2) : null,
    avgR: t.length ? +(eq / t.length).toFixed(3) : null,
    totalR: +eq.toFixed(1),
    maxDDR: +dd.toFixed(1),
    maxDDpct: +(100 * ddp).toFixed(1),
    endUSD: +usd.toFixed(2),
    worstStreak: worst,
  };
}
// Percentile interval of mean R and PF from resampled trades.
function bootstrap(t: Trade[], n = 5000) {
  let seed = 60;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const m: number[] = [],
    p: number[] = [];
  for (let k = 0; k < n; k++) {
    let up = 0,
      dn = 0;
    for (let i = 0; i < t.length; i++) {
      const r = t[Math.floor(rnd() * t.length)].r;
      if (r > 0) up += r;
      else dn -= r;
    }
    m.push((up - dn) / t.length);
    p.push(up / dn);
  }
  const ci = (a: number[]) => {
    a.sort((x, y) => x - y);
    return [a[Math.floor(n * 0.025)], a[Math.floor(n * 0.975)]].map(
      (x) => +x.toFixed(2),
    );
  };
  return {
    avgR: ci(m),
    pf: ci(p),
    probPositive: +(m.filter((x) => x > 0).length / n).toFixed(3),
  };
}

const dir = () => join(root, "backtests");
function write(name: string, value: unknown) {
  mkdirSync(dir(), { recursive: true });
  const file = join(dir(), name),
    tmp = file + "." + process.pid + ".tmp";
  writeFileSync(tmp, JSON.stringify(value));
  // The dashboard may hold the file open for a moment on Windows.
  for (let k = 0; ; k++)
    try {
      renameSync(tmp, file);
      return;
    } catch (e) {
      if (k > 20) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
}
type Progress = {
  state: "running" | "done" | "error";
  stage: "load" | "main" | "compare" | "done";
  progress: number;
  started: number;
  heartbeat: number;
  at?: number;
  live?: ReturnType<typeof stats>;
  error?: string;
};
export const publish = (p: Progress) => write("status.json", p);
export function backtest(
  notify: (p: Progress) => void = () => {},
  source: { data: Data; costs: Costs; news?: NewsEvent[] } | null = null,
) {
  const started = Date.now();
  let last = 0;
  const report = (p: Partial<Progress>, force = true) => {
    const now = Date.now();
    if (!force && now - last < 250) return;
    last = now;
    const row = {
      state: "running",
      stage: "load",
      progress: 0,
      started,
      heartbeat: now,
      ...p,
    } as Progress;
    write("status.json", row);
    notify(row);
  };
  try {
    report({});
    const { data: d, costs, news = [] } = source ?? load();
    const end = d.M5.at(-1)![0];
    const main = run(d, { costs, limits: false, room: true }, (at, from, t) => {
      if (Date.now() - last >= 250)
        report({
          stage: "main",
          at,
          progress: (0.6 * (at - from)) / (end - from),
          live: stats(t, Math.max(1 / 7, (at - from) / WEEK)),
        });
    });
    const weeks = (main.to - main.from) / WEEK,
      T = main.trades,
      summary = stats(T, weeks);
    const step = (progress: number) =>
      report({ stage: "compare", progress, live: summary, at: main.to });
    step(0.6);
    const alone = (o: Partial<Options>, c: Partial<Costs> = {}) =>
      run(d, {
        costs: { ...costs, ...c },
        limits: false,
        room: true,
        ...o,
      });
    const limited = alone({ limits: true });
    step(0.7);
    const noRoom = stats(alone({ room: false }).trades, weeks);
    step(0.8);
    const cheap = stats(alone({}, { spread: 0.2 }).trades, weeks);
    step(0.9);
    const dear = stats(alone({}, { spread: 1 }).trades, weeks);
    const every = alone({ every: true }).signals;
    // Would a pause around releases have helped? Information only: the demo
    // has no such rule. Recorded spreads are missing, so wider spreads during
    // a release are not part of this comparison.
    const high = news.filter((e) => e.tier === "high");
    const alike = (x: Signal[]) => {
      const p = x.map((s) => s.pips / s.slPips),
        up = p.reduce((a, r) => a + Math.max(r, 0), 0),
        down = p.reduce((a, r) => a - Math.min(r, 0), 0);
      return {
        signals: p.length,
        pf: down ? +(up / down).toFixed(2) : null,
        winRate: p.length
          ? +((100 * p.filter((r) => r > 0).length) / p.length).toFixed(1)
          : null,
      };
    };
    const newsTest = news.length
      ? {
          minutes: NEWS_WINDOW_MS / 60000,
          releases: high.filter((e) => e.at >= main.from && e.at < main.to)
            .length,
          high: stats(alone({ news: high }).trades, weeks),
          all: stats(alone({ news }).trades, weeks),
          near: alike(every.filter((x) => newsNear(high, x.at))),
          far: alike(every.filter((x) => !newsNear(high, x.at))),
        }
      : null;
    const mean = (f: (x: Trade) => number) =>
      T.length
        ? +(T.reduce((a, x) => a + f(x), 0) / T.length).toFixed(1)
        : null;
    const result = {
      version: 1,
      strategy: "trend",
      created: Date.now(),
      seconds: +((Date.now() - started) / 1000).toFixed(1),
      from: main.from,
      to: main.to,
      weeks: +weeks.toFixed(1),
      costs: {
        spread: costs.spread,
        commission: costs.commission,
        slippage: costs.slippage,
        latency: costs.latency,
      },
      summary,
      interval: T.length ? bootstrap(T) : null,
      random: T.length ? randomSide(d, main, costs) : null,
      average: {
        sl: mean((x) => x.slPips),
        tp: mean((x) => x.tpPips),
        hours: mean((x) => (x.exitAt - x.at) / H1),
      },
      sides: {
        buy: stats(
          T.filter((x) => x.side === 1),
          weeks,
        ),
        sell: stats(
          T.filter((x) => x.side === -1),
          weeks,
        ),
      },
      periods: [0, 1, 2, 3].map((k) => {
        const size = (main.to - main.from) / 4,
          from = main.from + size * k,
          to = from + size;
        return {
          from,
          to,
          ...stats(
            T.filter((x) => x.at >= from && x.at < to),
            weeks / 4,
          ),
        };
      }),
      decisions: main.decisions,
      funnel: main.funnel,
      sole: main.sole,
      limits: { halted: limited.halted, ...stats(limited.trades, weeks) },
      variants: { noRoom, spread02: cheap, spread10: dear },
      news: newsTest,
      // Before this time exits are judged on M15 instead of M5 candles.
      m5From: d.coarse ? d.M5[d.coarse][0] : null,
      trades: T.slice(-500),
    };
    // Every signal, also the refused ones, for Large Language Mermaid.
    write("signals.json", {
      version: 1,
      strategy: "trend",
      created: result.created,
      costs: result.costs,
      signals: every,
      // The same signals at other spreads. History has no recorded spread.
      spreads: [0.2, 1]
        .filter((x) => x !== costs.spread)
        .map((spread) => ({
          spread,
          signals: alone({ every: true }, { spread }).signals,
        })),
    });
    write("latest.json", result);
    report({
      state: "done",
      stage: "done",
      progress: 1,
      live: summary,
      at: main.to,
    });
    return result;
  } catch (e) {
    report({
      state: "error",
      error: (e instanceof Error ? e.message : "Unavailable").slice(0, 200),
    });
    throw e;
  }
}
const WEEK = 604800000;
// Same entry times and SL/TP distances with a coin-flip side.
function randomSide(d: Data, main: ReturnType<typeof run>, costs: Costs) {
  const T = main.trades;
  const flip = T.map((x) => {
    const side = -x.side,
      i = closedBefore(d.M5, M5, x.at),
      bid = d.M5[i][1],
      entry = side === 1 ? bid + costs.spread * PIP : bid,
      e = main.exitOf(
        i,
        side,
        entry - side * x.slPips * PIP,
        entry + side * x.tpPips * PIP,
      );
    return (
      main.net(
        side,
        entry,
        e.price,
        (d.M5[e.i][0] + (e.i < (d.coarse ?? 0) ? M15 : M5) - x.at) / H1,
      ) / x.slPips
    );
  });
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const n = 2000,
    rows = Array.from(
      { length: n },
      () =>
        T.reduce((a, x, i) => a + (rnd() < 0.5 ? x.r : flip[i]), 0) / T.length,
    ).sort((a, b) => a - b);
  const mean = T.reduce((a, x) => a + x.r, 0) / T.length;
  return {
    avgR: +rows[n / 2].toFixed(3),
    asGoodOrBetter: +(rows.filter((x) => x >= mean).length / n).toFixed(3),
  };
}

export type BacktestResult = ReturnType<typeof backtest>;
function read<T>(name: string, max: number): T | null {
  const file = join(dir(), name);
  try {
    if (!existsSync(file) || statSync(file).size > max) return null;
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
}
// Dashboard view. A run that stopped reporting is never shown as running.
export function backtestStatus(now = Date.now()) {
  const status = read<Progress>("status.json", 20000);
  return {
    status:
      status?.state === "running" && now - status.heartbeat > 60000
        ? {
            ...status,
            state: "error" as const,
            error: "INTERRUPTED",
          }
        : status,
    result: read<BacktestResult>("latest.json", 1000000),
  };
}
