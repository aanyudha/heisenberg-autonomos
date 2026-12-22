import { cfg, risk, instrument } from "./config.js";
import { initial, size, validate, type Quote, type Bar } from "./engine.js";
import { template as t, frames, minutes, native } from "./template.js";
import type { Store } from "./store.js";
import { FUTURE_SKEW_MS, TICK_MAX_AGE_MS, isFuture, isStale } from "./time.js";
type Evidence = {
  rawAt?: number;
  visibleRawAt?: number;
  viewport?: "verified" | "unverified";
  visibleAt?: number;
  capturedAt?: number;
  at: number;
  values: number[];
  status: string;
};
export type Snapshot = Quote & {
  contract?: Record<string, string | boolean | number | null>;
  rawTimes?: Record<string, number[]>;
  frames: Record<string, Bar[]>;
  inspection: {
    currency?: string;
    clock?: {
      at: number;
      rawAt: number;
      rawSeconds: number;
      checkedAt: number;
      offsetSeconds: number;
      tickAgeMs: number;
      status: string;
      sample: { gmt: number; trade: number; current: number };
    };
    terminal: boolean;
    connected: boolean;
    identity: boolean;
    classification: string;
    symbol: string;
    session: boolean;
    desktop: boolean;
    trading?: boolean;
    template: string;
    charts: Record<string, Evidence> | null;
  };
};
export function clockEvidence(
  q: Pick<Snapshot, "inspection" | "at">,
  now: number,
) {
  const c = q.inspection?.clock;
  if (!c?.sample) return false;
  const { gmt, trade, current } = c.sample,
    offset = c.offsetSeconds;
  return (
    [gmt, trade, current, offset, c.rawAt, c.checkedAt, q.at, now].every(
      Number.isSafeInteger,
    ) &&
    offset >= -43200 &&
    offset <= 50400 &&
    offset % 900 === 0 &&
    trade - gmt - offset >= -1 &&
    trade - gmt - offset <= 1 &&
    gmt + offset - current >= -1 &&
    gmt + offset - current <= 10 &&
    now >= c.checkedAt &&
    now - gmt * 1000 <= 12000 &&
    gmt * 1000 <= c.checkedAt
  );
}
export function verifiedClock(
  q: Pick<Snapshot, "inspection" | "at">,
  now: number,
) {
  const c = q.inspection?.clock;
  return (
    !!c &&
    c.status === "CURRENT" &&
    clockEvidence(q, now) &&
    Math.floor(c.rawAt / 1000) === c.rawSeconds &&
    c.rawAt - c.offsetSeconds * 1000 === q.at &&
    c.at === q.at &&
    c.checkedAt - q.at === c.tickAgeMs &&
    c.tickAgeMs >= -FUTURE_SKEW_MS &&
    c.tickAgeMs <= TICK_MAX_AGE_MS &&
    now - q.at <= TICK_MAX_AGE_MS
  );
}
export function timeFailure(q: Snapshot, now: number) {
  const c = q.inspection?.clock;
  if (!c?.sample) return "NO_CLOCK";
  if (c.status !== "CURRENT")
    return [
      "STALE",
      "FUTURE",
      "NO_CLOCK",
      "CLOCK_DRIFT",
      "TICK_MISMATCH",
    ].includes(c.status)
      ? c.status
      : "CLOCK_DRIFT";
  if (isFuture(q.at, now)) return "FUTURE";
  if (now - c.sample.gmt * 1000 > 12000) return "HEARTBEAT_EXPIRED";
  if (isStale(q.at, now, TICK_MAX_AGE_MS)) return "STALE";
  if (!verifiedClock(q, now)) return "CLOCK_DRIFT";
  return verifiedTime(q, now) ? null : "BAR_ALIGNMENT";
}
export function verifiedTime(q: Snapshot, now: number) {
  const offset = q.inspection?.clock?.offsetSeconds;
  return (
    offset !== undefined &&
    verifiedClock(q, now) &&
    frames.every((key) => {
      const raw = q.rawTimes?.[key],
        chart = q.inspection.charts?.[key];
      return (
        raw &&
        raw.length === q.frames?.[key]?.length &&
        raw.every(
          (stamp, i) =>
            Number.isSafeInteger(stamp) &&
            stamp - offset * 1000 === q.frames[key][i][0],
        ) &&
        (!chart ||
          (chart.rawAt === raw.at(-1) &&
            chart.at === q.frames[key].at(-1)?.[0]))
      );
    })
  );
}
export function inspect(
  q: Snapshot,
  now: number,
  requireNative = native || cfg.mode === "demo",
  requireClock = cfg.mt5,
) {
  const e = q.inspection,
    d = q.demo;
  const errors: string[] = [];
  if (
    !e ||
    e.terminal !== true ||
    e.connected !== true ||
    e.identity !== true ||
    e.classification !== "demo" ||
    e.symbol !== cfg.symbol
  )
    errors.push("Identitas demo atau koneksi belum terverifikasi");
  if (
    !d ||
    ![d.balance, d.equity, d.margin, d.free, d.positions, d.pending].every(
      Number.isFinite,
    ) ||
    d.equity <= 0 ||
    d.free <= 0 ||
    d.margin < 0 ||
    ![d.positions, d.pending].every((v) => Number.isInteger(v) && v >= 0)
  )
    errors.push("Status akun tidak valid");
  if (e?.session !== true || [0, 6].includes(new Date(now).getUTCDay()))
    errors.push("Sesi tidak tersedia");
  if (requireClock || e?.clock) {
    const reason = timeFailure(q, now);
    if (reason) errors.push("Waktu MT5 · " + reason);
  } else if (isStale(q.at, now, TICK_MAX_AGE_MS) || isFuture(q.at, now))
    errors.push("Harga kedaluwarsa");
  if (e?.template !== t.id || (requireNative && (!e?.desktop || !e.charts)))
    errors.push("Grafik MT5 belum terverifikasi");
  return errors;
}
// Same rule as stale_frame in python/mermaid (Section 60). Up to H1 the wall
// clock decides. A longer frame misses a bar only if the market traded (an H1
// bar opened) inside a window that had to close, so weekends are not stale.
export function staleFrame(b: Bar[], ms: number, at: number, h1?: Bar[]) {
  const closed = b.at(-1)![0] + ms;
  if (ms <= 3600000 || !Array.isArray(h1)) return at - closed > ms + 60000;
  const open = h1.find((x) => x[0] >= closed && x[0] < at)?.[0];
  if (open === undefined) return false;
  const due = closed + (Math.floor((open - closed) / ms) + 1) * ms;
  return at > due + 60000;
}
export function collect(q: Snapshot) {
  validate(q);
  if (!q.frames || JSON.stringify(q.bars) !== JSON.stringify(q.frames.M5))
    throw Error("M5 mismatch");
  for (const key of frames) {
    const b = q.frames[key],
      ms = minutes[key] * 60000;
    if (
      !Array.isArray(b) ||
      b.length < Math.max(60, t.slow, t.rsi + 1, t.atr + 1) ||
      b.length > 500
    )
      throw Error("Missing bars " + key);
    for (const [i, row] of b.entries()) {
      const [at, o, h, l, c] = row;
      if (
        row.length !== 5 ||
        !row.every((x) => Number.isFinite(x) && x > 0) ||
        at + ms > q.at ||
        (i && at - b[i - 1][0] < ms) ||
        l > Math.min(o, c) ||
        h < Math.max(o, c)
      )
        throw Error("Invalid bars " + key);
    }
    if (staleFrame(b, ms, q.at, q.frames.H1)) throw Error("Stale frame " + key);
  }
}
function line(b: Bar[], period: number) {
  let current = b[0][4];
  return b.map((x) => (current += (2 * (x[4] - current)) / (period + 1)));
}
export function analyse(key: string, b: Bar[]) {
  const fast = line(b, t.fast),
    slow = line(b, t.slow);
  let pos = 0,
    neg = 0,
    sum = 0;
  const ranges: number[] = [],
    rsiValues: number[] = [],
    atrValues: number[] = [];
  for (let i = 0; i < b.length; i++) {
    const [, o, h, l, c] = b[i],
      prev = i ? b[i - 1][4] : o,
      delta = c - prev;
    const n = Math.max(1, Math.min(t.rsi, i));
    pos += (Math.max(delta, 0) - pos) / n;
    neg += (Math.max(-delta, 0) - neg) / n;
    rsiValues.push(pos + neg ? (100 * pos) / (pos + neg) : 50);
    const range = Math.max(h, prev) - Math.min(l, prev);
    ranges.push(range);
    sum += range - (ranges[i - t.atr] ?? 0);
    atrValues.push(sum / Math.min(i + 1, t.atr));
  }
  const [at, o, h, l, c] = b.at(-1)!,
    f = fast.at(-1)!,
    s = slow.at(-1)!,
    atr = atrValues.at(-1)!,
    rsi = rsiValues.at(-1)!;
  const prior = b.slice(-21, -1),
    older = b.slice(-41, -21);
  const hi = (a: Bar[]) => Math.max(...a.map((x) => x[2])),
    lo = (a: Bar[]) => Math.min(...a.map((x) => x[3]));
  const support = lo(prior),
    resistance = hi(prior);
  const structure =
    support > lo(older) && resistance > hi(older)
      ? "HH/HL"
      : support < lo(older) && resistance < hi(older)
        ? "LH/LL"
        : "konsolidasi";
  const direction = f > s && c > f ? 1 : f < s && c < f ? -1 : 0;
  const pattern =
    Math.abs(c - o) < (h - l) * 0.1
      ? "doji"
      : Math.min(o, c) - l > (h - l) * 0.6
        ? "penolakan bawah"
        : h - Math.max(o, c) > (h - l) * 0.6
          ? "penolakan atas"
          : c > o
            ? "bullish"
            : "bearish";
  const strength = atr ? Math.abs(f - s) / atr : 0;
  const series = b
    .map((bar, i) => ({
      bar,
      fast: fast[i],
      slow: slow[i],
      rsi: rsiValues[i],
      atr: atrValues[i],
    }))
    .slice(-48);
  return {
    key,
    role: t.roles[key],
    at,
    close: c,
    fast: f,
    slow: s,
    rsi,
    atr,
    fastDistance: c - f,
    slowDistance: c - s,
    support,
    resistance,
    structure,
    direction,
    strength,
    regime: strength < 0.3 ? "rentang" : "tren",
    momentum:
      rsi >= t.high
        ? "jenuh beli"
        : rsi <= t.low
          ? "jenuh jual"
          : rsi > 50
            ? "positif"
            : "negatif",
    volatility: atr > atrValues.at(-11)! ? "meningkat" : "menurun/stabil",
    pattern,
    breakout: c > resistance ? 1 : c < support ? -1 : 0,
    pullback: Math.abs(c - f) < atr * 0.5,
    exhaustion: rsi >= t.high || rsi <= t.low,
    series,
  };
}
export type Frame = ReturnType<typeof analyse>;
// MT5 writes eight decimals. Allow rounding plus bounded seeding error.
export const deltaLimits = [5.1e-9, 1e-7, 1e-7, 1e-4, 1e-7];
export function visual(
  q: Snapshot,
  views: Frame[],
  required = native || cfg.mode === "demo",
) {
  const conflicts: string[] = [];
  for (const v of views) {
    const e = q.inspection.charts?.[v.key];
    if (!required && !e) continue;
    const expected = [v.close, v.fast, v.slow, v.rsi, v.atr];
    const frameMs = (minutes[v.key] ?? 0) * 60000;
    // The visible right edge is the forming bar: one period after the closed
    // bar, or later after a session gap, and never after the current tick.
    const visibleOk =
      e?.visibleAt === undefined ||
      (Number.isFinite(e.visibleAt) &&
        e.visibleAt >= v.at + frameMs &&
        !isFuture(e.visibleAt, q.at));
    // Capture time is the terminal's TimeGMT, taken while answering this
    // poll. Compare it with the local check time of the same poll, never with
    // the last tick, which is normally a few seconds older.
    const checkedAt = q.inspection.clock?.checkedAt ?? q.at;
    const captureOk =
      e?.capturedAt === undefined ||
      (Number.isFinite(e.capturedAt) &&
        !isFuture(e.capturedAt, checkedAt) &&
        !isStale(e.capturedAt, checkedAt, frameMs + 300000));
    if (
      !e ||
      e.at !== v.at ||
      !["prepared", "verified"].includes(e.status) ||
      e.values?.length !== 5 ||
      !visibleOk ||
      !captureOk ||
      expected.some(
        (n, i) =>
          !Number.isFinite(e.values[i]) ||
          Math.abs(n - e.values[i]) > deltaLimits[i],
      )
    )
      conflicts.push(v.key);
  }
  return conflicts;
}
// Identical directional gate for the live analysis and Mermaid offline audit.
export function alignedSignal(
  setup: Pick<Frame, "direction" | "rsi" | "exhaustion">,
  timing: Pick<Frame, "direction" | "rsi" | "exhaustion">,
) {
  const side = setup.direction;
  return side !== 0 &&
    timing.direction === side &&
    !timing.exhaustion &&
    !setup.exhaustion &&
    side * (timing.rsi - 50) > 0 &&
    side * (setup.rsi - 50) > 0
    ? side
    : 0;
}
export function align(views: Frame[]) {
  const setup = views.find((v) => v.key === t.setup)!,
    timing = views.find((v) => v.key === t.timing)!;
  const side = setup.direction;
  const supporting = views
    .filter((v) => side && v.direction === side)
    .map((v) => v.key);
  const contrary = views
    .filter((v) => side && v.direction === -side)
    .map((v) => v.key);
  const eligible = alignedSignal(setup, timing) !== 0;
  return { setup, timing, side, eligible, supporting, contrary };
}
export function experience(s: Store, regime: string) {
  const recent = s
    .find(cfg.symbol + " " + regime)
    .filter((m) => m.category === "outcome" && m.source === "journal")
    .slice(0, 3);
  const manual = s
    .find("EURUSD")
    .filter(
      (m) =>
        m.category === "manual" &&
        m.status === "unverified" &&
        m.source !== "MT5-order" &&
        m.source !== "MT5-deal",
    )
    .slice(0, 2);
  return [...recent, ...manual].map((m) => {
    const isManual = m.category === "manual";
    return {
      id: m.id,
      category: m.category,
      status: m.status,
      text: isManual
        ? "Observasi manual EURUSD, belum diverifikasi. Tidak termasuk kinerja otomatis."
        : m.content.slice(0, 300),
    };
  });
}
export function candidate(
  q: Snapshot,
  a: ReturnType<typeof initial>,
  alignment: ReturnType<typeof align>,
  history: ReturnType<typeof experience>,
  holding: boolean,
  technical = false,
  contract: "trend" | "mermaid" = "trend",
  model?: string,
) {
  const { setup, timing, eligible } = alignment;
  const side = technical ? 1 : alignment.side;
  const learned = !technical && contract === "mermaid";
  const base = {
    instrument: cfg.symbol,
    strategy: technical
      ? "technical/1"
      : learned
        ? "mermaid/" + (model ?? "approved").slice(0, 8)
        : "trend/2." + t.version,
    template: t.id,
    bar: q.bars.at(-1)![0],
    side,
    history,
    conditions: technical
      ? "Technical BUY"
      : learned
        ? "Model Mermaid yang disetujui memilih arah untuk H1 tertutup"
        : t.setup + " dan " + t.timing + " searah, momentum belum jenuh",
    thesis: technical
      ? "Technical BUY"
      : (learned ? "Mermaid · " : "") +
        setup.structure +
        " · " +
        setup.regime +
        " · " +
        timing.momentum,
    invalidation: "Harga menembus struktur atau tren berbalik",
    management:
      cfg.mode === "demo"
        ? "SL/TP tetap. Pantau perlindungan dan eskalasi bila berubah."
        : "Tinjau impas pada 1R dan trailing pada 1,5R. Keluar saat tren berbalik.",
  };
  if (holding || (!technical && !eligible) || !timing.atr || !setup.atr)
    return { ...base, action: holding ? "HOLD" : "WAIT", order: null };
  const entry = side === 1 ? q.ask : q.bid;
  const anchor = side === 1 ? timing.support : timing.resistance;
  // Mermaid is scored on a 1.5 × H1 ATR stop and a 2R target, so its orders
  // use that contract instead of the trend strategy's structure levels.
  const distance = learned
    ? Math.max(1.5 * setup.atr, q.distance + q.ask - q.bid + q.tick)
    : Math.max(
        (entry - anchor) * side + 0.25 * timing.atr,
        1.5 * timing.atr,
        q.distance + q.ask - q.bid + q.tick,
      );
  const round = (x: number, dir: number) =>
    (dir > 0 ? Math.ceil(x / q.tick) : Math.floor(x / q.tick)) * q.tick;
  const stop = round(entry - side * distance, -side);
  const fees = Math.max(q.costFloor ?? 0, 7 + 2 * q.value);
  const loss = (Math.abs(entry - stop) / q.tick) * q.value + fees;
  const needed = ((risk.rr * loss + fees) * q.tick) / q.value;
  const barrier = side === 1 ? setup.resistance : setup.support;
  const room = (barrier - entry) * side;
  const target = round(
    entry +
      side *
        (learned
          ? Math.max(needed, 2 * Math.abs(entry - stop))
          : Math.max(needed, Math.min(room, setup.atr * 3))),
    side,
  );
  return {
    ...base,
    action: side === 1 ? "BUY" : "SELL",
    order: {
      entry,
      stop,
      target,
      stopPips: Math.abs(entry - stop) * instrument.perPip,
      targetPips: Math.abs(entry - target) * instrument.perPip,
      anchor,
      barrier,
      realistic:
        Math.abs(target - entry) <= setup.atr * 5 &&
        (learned || room <= 0 || room + q.tick >= needed),
      equity: a.equity,
    },
  };
}
export type Candidate = ReturnType<typeof candidate>;
export function assess(
  q: Snapshot,
  a: ReturnType<typeof initial>,
  plan: Candidate,
  now: number,
  conflicts: string[],
) {
  if (!plan.order)
    return { approved: false, reason: plan.action, proposal: null };
  const { stop, target, entry, realistic } = plan.order;
  const p = size(q, a, plan.side, stop, target, now);
  const reward =
    (Math.abs(target - entry) / q.tick) * q.value -
    Math.max(q.costFloor ?? 0, 7 + 2 * q.value);
  const reason = conflicts.length
    ? "visual"
    : (p.reason ??
      (!realistic
        ? "structure"
        : q.demo.positions || q.demo.pending
          ? "exposure"
          : plan.bar <= a.lastBar
            ? "duplicate"
            : p.volume * q.margin * 2 > q.demo.free
              ? "margin"
              : null));
  return {
    approved: !reason,
    reason,
    proposal: {
      ...p,
      reason,
      costs: Math.max(q.costFloor ?? 0, 7 + 2 * q.value) * p.volume,
      estimatedRisk: p.loss * p.volume,
      estimatedReward: reward * p.volume,
      ratio: reward / p.loss,
      margin: p.volume * q.margin,
    },
  };
}
export function report(
  q: Snapshot,
  views: Frame[],
  alignment: ReturnType<typeof align>,
  history: ReturnType<typeof experience>,
  source: string,
) {
  const { side, supporting, contrary, eligible } = alignment;
  const n = (x: number) => x.toFixed(5);
  const outlook = side > 0 ? "naik" : side < 0 ? "turun" : "netral";
  const next = "Penutupan M5 berikutnya atau perubahan risiko";
  const invalidation = "Perubahan arah setup atau pelanggaran struktur";
  const message = [
    cfg.symbol + " · " + new Date(q.at).toISOString() + " · " + source,
    "Analisis deterministik dari candle tertutup.",
    "Bid " + n(q.bid) + " / Ask " + n(q.ask) + " · spread " + n(q.ask - q.bid),
    ...views.map((v) =>
      [
        v.key,
        v.role,
        v.direction > 0 ? "naik" : v.direction < 0 ? "turun" : "netral",
        v.structure,
        "EMA " + t.fast + " " + n(v.fast) + " (Δ " + n(v.fastDistance) + ")",
        "EMA " + t.slow + " " + n(v.slow) + " (Δ " + n(v.slowDistance) + ")",
        "RSI " + t.rsi + " " + v.rsi.toFixed(2) + " " + v.momentum,
        "ATR " + t.atr + " " + n(v.atr) + " " + v.volatility,
        "dukungan " + n(v.support),
        "resistansi " + n(v.resistance),
        v.pattern,
      ].join(" · "),
    ),
    "Prospek " +
      outlook +
      ". Searah " +
      (supporting.join(", ") || "—") +
      ". Berlawanan " +
      (contrary.join(", ") || "—") +
      ".",
    eligible
      ? "Sinyal perlu validasi risiko."
      : "Tunggu konfirmasi atau momentum yang belum jenuh.",
    ...history.map((m) => "Riwayat " + m.text),
    invalidation,
    next,
  ].join("\n");
  return {
    instrument: cfg.symbol,
    at: q.at,
    source,
    frames: views.map(
      ({
        key,
        at,
        close,
        fast,
        slow,
        fastDistance,
        slowDistance,
        rsi,
        atr,
        structure,
        support,
        resistance,
        direction,
        momentum,
        volatility,
        pattern,
      }) => ({
        key,
        at,
        close,
        fast,
        slow,
        fastDistance,
        slowDistance,
        rsi,
        atr,
        structure,
        support,
        resistance,
        direction,
        momentum,
        volatility,
        pattern,
      }),
    ),
    bid: q.bid,
    ask: q.ask,
    spread: q.ask - q.bid,
    outlook,
    supporting,
    contrary,
    history,
    invalidation,
    next,
    message,
  };
}
