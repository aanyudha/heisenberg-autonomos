import { isFuture } from "./time.js";
import { risk, cfg, instrument } from "./config.js";
import type { Snapshot } from "./analysis.js";
export type Broker = NonNullable<Snapshot["contract"]>;
export type HistoryEvidence = {
  at: number;
  start: number;
  count: number;
  lots: number;
  commissionUSD: number | null;
  adverse: number | null;
  favorable: number | null;
  fills: number;
  complete: boolean;
  unallocated: boolean;
};
export const inputs = [
  "spread",
  "commission",
  "slippage",
  "latency",
  "swapLong",
  "swapShort",
  "lot",
  "capitalUSD",
  "riskPct",
  "stop",
  "interval",
  "retention",
  "window",
  "conservative",
  "stress",
  "rollover",
  "triple",
] as const;
type Key = (typeof inputs)[number];
export type Settings = Partial<Record<Key, number>> & {
  prefer?: "owner" | "evidence";
  auto?: boolean;
  scenario?: "owner" | "typical" | "conservative" | "stress";
  overnight?: "hourly" | "rollover";
};
export const defaults: Settings = {
  interval: 60,
  retention: 30,
  window: 24,
  riskPct: risk.trade,
  conservative: 1.25,
  stress: 2,
  prefer: "owner",
  auto: false,
  scenario: "owner",
  overnight: "hourly",
};
export function valid(c: Settings) {
  if (!c || typeof c !== "object" || Array.isArray(c)) return false;
  for (const [k, v] of Object.entries(c)) {
    if (
      (k === "auto" && typeof v === "boolean") ||
      (k === "prefer" && (v === "owner" || v === "evidence")) ||
      (k === "scenario" &&
        typeof v === "string" &&
        ["owner", "typical", "conservative", "stress"].includes(v)) ||
      (k === "overnight" && (v === "hourly" || v === "rollover"))
    )
      continue;
    if (
      !inputs.includes(k as Key) ||
      typeof v !== "number" ||
      !Number.isFinite(v)
    )
      return false;
    const limits: Record<string, number[]> = {
      capitalUSD: [0.01, 1e8],
      lot: [1e-8, 100],
      stop: [0.01, 10000],
      riskPct: [0.0001, risk.trade],
      interval: [30, 3600],
      retention: [1, 365],
      window: [1, 720],
      rollover: [0, 23],
      triple: [1, 5],
      conservative: [1, 10],
      stress: [1, 10],
    };
    const [lo, hi] = limits[k] ?? [k.startsWith("swap") ? -100 : 0, 100];
    if (
      v < lo ||
      v > hi ||
      (["interval", "retention", "rollover", "triple"].includes(k) &&
        !Number.isInteger(v))
    )
      return false;
  }
  return (
    [1, 24, 168, 720].includes(c.window ?? 24) &&
    (c.stress ?? 2) >= (c.conservative ?? 1.25)
  );
}
export type Quote = { at: number; bid: number; ask: number; session?: number };
export const hour = 3600000;
export function stats(
  rows: Quote[],
  now: number,
  hours: number,
  interval: number,
) {
  const q = rows.filter(
    (x) =>
      x.at > now - hours * hour &&
      x.at <= now &&
      x.bid > 0 &&
      x.ask >= x.bid &&
      x.ask <= instrument.maxPrice,
  );
  const a = q.map((x) => +((x.ask - x.bid) * instrument.perPip).toFixed(9));
  const last = q.at(-1)?.at,
    n = a.length;
  const current = a.at(-1);
  a.sort((x, y) => x - y);
  const mean = n ? a.reduce((x, y) => x + y, 0) / n : undefined;
  const pct = (p: number) => {
    const i = (n - 1) * p,
      j = Math.floor(i);
    return n ? a[j] + (a[Math.ceil(i)] - a[j]) * (i - j) : undefined;
  };
  const coverage =
    new Set(q.map((x) => Math.floor((now - x.at) / (interval * 1000)))).size /
    Math.ceil((hours * 3600) / interval);
  return {
    n,
    last,
    age: last === undefined ? undefined : (now - last) / 1000,
    coverage: coverage * 100,
    current: last && now - last <= 10000 ? current : undefined,
    min: a[0],
    max: a.at(-1),
    mean,
    median: pct(0.5),
    p75: pct(0.75),
    p90: pct(0.9),
    p95: pct(0.95),
    sd:
      mean === undefined
        ? undefined
        : Math.sqrt(a.reduce((s, v) => s + (v - mean) ** 2, 0) / n),
  };
}
export function swaps(b: Broker) {
  const mode = b.swap_mode,
    tick = Number(b.trade_tick_size);
  const convert = (rate: unknown) => {
    if (mode === 0) return { pips: 0, usd: 0 };
    if (typeof rate !== "number" || !Number.isFinite(rate)) return;
    const tv = Number(
      rate > 0 ? b.trade_tick_value_profit : b.trade_tick_value_loss,
    );
    const value = tv > 0 && tick > 0 ? (tv * instrument.pip) / tick : undefined;
    if (mode === 1 && Number(b.point) > 0) {
      const pips = -rate * Number(b.point) * instrument.perPip;
      return { pips, usd: value ? pips * value : undefined };
    }
    if (mode === 4 && b.currency === "USD")
      return { usd: -rate, pips: value ? -rate / value : undefined };
  };
  return { long: convert(b.swap_long), short: convert(b.swap_short) };
}
const grid = (a: number, s: number) =>
  s > 0 && Math.abs(a / s - Math.round(a / s)) < 1e-7;
export function issues(b: Broker, now: number) {
  const errors: string[] = [];
  if (!b.at) return ["contract"];
  if (
    Number(b.at) < 1e12 ||
    b.symbol !== cfg.symbol ||
    b.version !== 1 ||
    b.currency !== "USD" ||
    typeof b.at !== "number" ||
    isFuture(b.at, now)
  )
    errors.push("identity");
  if (now - Number(b.at) > 24 * hour) errors.push("expired");
  if (
    !(instrument.digits as readonly number[]).includes(Number(b.digits)) ||
    b.point !== 10 ** -Number(b.digits)
  )
    errors.push("precision");
  for (const k of [
    "trade_tick_size",
    "volume_min",
    "volume_max",
    "volume_step",
    "trade_contract_size",
    "bid",
    "ask",
  ]) {
    const v = b[k];
    if (typeof v !== "number" || !(v >= 1e-8 && v <= 1e8)) errors.push(k);
  }
  const t = Number(b.trade_tick_size);
  if (
    t > instrument.pip ||
    !grid(t, Number(b.point)) ||
    !grid(Number(b.bid), t) ||
    !grid(Number(b.ask), t) ||
    Number(b.ask) < Number(b.bid) ||
    Number(b.ask) > instrument.maxPrice ||
    Number(b.volume_min) > Number(b.volume_max) ||
    !grid(Number(b.volume_min), Number(b.volume_step))
  )
    errors.push("grid");
  return errors;
}
export function sizeResearch(b: Broker, c: Settings, fees: number) {
  const { capitalUSD: capital, riskPct: r, stop } = c;
  const step = Number(b.volume_step),
    min = Number(b.volume_min),
    tick = Number(b.trade_tick_size),
    value = Number(b.trade_tick_value_loss);
  const margin = Math.max(Number(b.marginBuy), Number(b.marginSell));
  if (
    !capital ||
    !r ||
    !stop ||
    r > risk.trade ||
    !(
      Number(b.marginBuy) > 0 &&
      Number(b.marginSell) > 0 &&
      step > 0 &&
      min > 0 &&
      tick > 0 &&
      value > 0 &&
      fees >= 0
    )
  )
    return {};
  const budget = (capital * r) / 100,
    loss = (((stop + fees) * instrument.pip) / tick) * value;
  const cap = Math.min(
    budget / loss,
    capital / (2 * margin),
    Number(b.volume_max),
    100,
  );
  const lots = +(Math.floor(cap / step) * step).toFixed(10);
  return {
    budget,
    minimumRisk: min * loss,
    margin: min * margin * 2,
    lot: lots >= min && lots <= cap && lots * loss <= budget ? lots : undefined,
  };
}
export function evaluate(
  b: Broker,
  settings: Settings,
  rows: Quote[],
  history: HistoryEvidence | undefined,
  now: number,
  operational = false,
) {
  const c = { ...defaults, ...settings },
    interval = c.interval!,
    window = c.window!;
  const statsByWindow = (operational ? [window] : [1, 24, 168, 720]).map(
    (hours) => ({
      hours,
      ...stats(rows, now, hours, interval),
    }),
  );
  const sample = statsByWindow.find((v) => v.hours === window)!;
  const sessions = operational
    ? []
    : Array.from(new Set(rows.map((x) => x.session)))
        .filter((x) => x !== undefined)
        .sort((x, y) => x - y)
        .map((session) => ({
          session,
          ...stats(
            rows.filter((x) => x.session === session),
            now,
            window,
            interval,
          ),
        }))
        .filter((x) => x.n);
  const contract = issues(b, now),
    tick = Number(b.trade_tick_size) * instrument.perPip;
  const value = Number(b.trade_tick_value_loss) / tick,
    swap = swaps(b);
  const fresh = sample.age !== undefined && sample.age <= interval * 2;
  const enough = sample.n >= 20 && fresh && !contract.length;
  const recent =
    history && history.at <= now && now - history.at < 7 * 24 * hour;
  const eligible = recent && history.count >= 3 && !contract.length;
  const commission =
    history?.commissionUSD != null && value > 0
      ? history.commissionUSD / value
      : undefined;
  const slippage =
    history?.complete && history.adverse != null
      ? history.adverse * 2
      : undefined;
  const evidence: Settings = {
    spread: enough ? Math.ceil(sample.median! / tick - 1e-8) * tick : undefined,
    commission: eligible ? commission : undefined,
    slippage: eligible ? slippage : undefined,
    swapLong:
      !contract.length && c.overnight === "rollover"
        ? swap.long?.pips
        : undefined,
    swapShort:
      !contract.length && c.overnight === "rollover"
        ? swap.short?.pips
        : undefined,
  };
  const required = [
    "spread",
    "commission",
    "slippage",
    "latency",
    "swapLong",
    "swapShort",
    "lot",
  ] as const;
  const make = (name: string) => {
    const used: Settings = {},
      sources: Record<string, string> = {},
      blocks = [...contract];
    const typical = name === "typical",
      gross = name === "gross",
      factor =
        name === "stress"
          ? c.stress!
          : name === "conservative"
            ? c.conservative!
            : 1;
    for (const k of required) {
      const use =
        k !== "lot" &&
        ((typical && ["spread", "commission", "slippage"].includes(k)) ||
          (name !== "owner" &&
            c.prefer === "evidence" &&
            evidence[k] !== undefined));
      let v = use ? evidence[k] : c[k];
      if (gross && k !== "lot") v = 0;
      if (v !== undefined) {
        if (k !== "lot" && factor !== 1) {
          v = v < 0 ? v / factor : v * factor;
          if (k === "spread") v = Math.ceil(v / tick - 1e-8) * tick;
        }
        used[k] = v;
        sources[k] = use
          ? k === "spread"
            ? "OBSERVED"
            : k.startsWith("swap")
              ? "BROKER_REPORTED"
              : "HISTORY_DERIVED"
          : "OWNER_ASSUMPTION";
      }
    }
    if (c.capitalUSD) used.capitalUSD = c.capitalUSD;
    if (!gross && c.overnight === "rollover") {
      if (c.rollover === undefined) blocks.push("rollover");
      if (c.triple === undefined) blocks.push("triple");
    }
    const fees =
      Number(used.spread) +
      Number(used.commission) +
      Number(used.slippage) +
      Number(used.latency) +
      (c.overnight === "rollover" ? 3 : 6) *
        Math.max(0, Number(used.swapLong), Number(used.swapShort));
    const size = sizeResearch(b, c, fees);
    if (c.auto) {
      used.lot = size.lot;
      sources.lot = "OWNER_ASSUMPTION";
      for (const k of ["capitalUSD", "stop"] as const)
        if (!c[k]) blocks.push(k);
      for (const k of ["marginBuy", "marginSell", "trade_tick_value_loss"])
        if (!(Number(b[k]) > 0)) blocks.push(k);
      if (!size.lot && size.budget)
        blocks.push(size.minimumRisk! > size.budget ? "minimumRisk" : "margin");
    }
    for (const k of required) {
      const v = used[k];
      if (
        v === undefined ||
        !Number.isFinite(v) ||
        Math.abs(v) > 100 ||
        (!k.startsWith("swap") && v < 0) ||
        (k === "spread" && !grid(v, tick)) ||
        (k === "lot" &&
          (!(v >= Number(b.volume_min) && v <= Number(b.volume_max)) ||
            !grid(v, Number(b.volume_step))))
      )
        blocks.push(k);
    }
    return { name, used, sources, blocks, size, factor };
  };
  const scenarios = ["owner", "typical", "conservative", "stress", "gross"].map(
    make,
  );
  const selected =
    c.scenario === "owner" && c.prefer === "evidence"
      ? make("configured")
      : scenarios.find((x) => x.name === c.scenario)!;
  const sequential = [...selected.blocks];
  if (!c.capitalUSD && !sequential.includes("capitalUSD"))
    sequential.push("capitalUSD");
  for (const k of [
    "marginBuy",
    "marginSell",
    "trade_tick_value_profit",
    "trade_tick_value_loss",
    "trade_stops_level",
    "trade_freeze_level",
  ]) {
    const v = b[k];
    if (
      typeof v !== "number" ||
      !Number.isFinite(v) ||
      (k.endsWith("level") ? v < 0 : v <= 0)
    )
      if (!sequential.includes(k)) sequential.push(k);
  }
  return {
    statsByWindow,
    sessions,
    history,
    commission,
    slippage,
    evidence,
    swap,
    contract,
    selected,
    scenarios,
    sequential,
    required,
    recent: !!recent,
    fresh,
    limit: risk.trade,
  };
}
