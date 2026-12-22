import type { AppState } from "./types.js";
import { instrumentOf } from "../src/instrument.js";

// Display only. Nothing here can change an order, a limit or a session.
export type RunState =
  | "unknown"
  | "emergency"
  | "uncertain"
  | "running"
  | "paused"
  | "prepared"
  | "technical"
  | "paper"
  | "stopped";
type View = NonNullable<AppState["workspace"]["analysis"]>["views"][number];
type ViewCore = Pick<
  View,
  "direction" | "rsi" | "exhaustion" | "atr" | "support" | "resistance"
>;

// The standing session is the owner's Start. `mode` briefly returns to
// observer between five-minute authorizations, so it cannot decide this.
export function runState(s: AppState): RunState {
  const a = s.autonomy;
  if (s.offline) return "unknown";
  if (s.control === "stopped") return "emergency";
  if (a.state.state === "ENTRY_UNCERTAIN") return "uncertain";
  if (s.control === "paused") return "paused";
  if (a.session) return "running";
  if (s.armed) return "technical";
  if (a.prepared) return "prepared";
  if (s.mode === "paper") return "paper";
  return "stopped";
}

export type Doing =
  | "position"
  | "awaitPosition"
  | "ordering"
  | "data"
  | "permission"
  | "costs"
  | "chart"
  | "exposure"
  | "cooldown"
  | "waitH1"
  | "checkH1";
export function doing(s: AppState, now: number): Doing {
  const a = s.autonomy,
    r = s.workspace.analysis,
    state = a.state.state;
  if (a.managed || s.paper?.position)
    return a.managed && s.demo?.tag !== a.managed.id
      ? "awaitPosition"
      : "position";
  if (["ENTRY_PENDING", "ENTRY_SUBMITTED"].includes(state)) return "ordering";
  if (!s.connected || state === "RECOVERING") return "data";
  if (s.demo?.positions || s.demo?.pending) return "exposure";
  if (a.plan?.execution.blocks.includes("tradingPermission"))
    return "permission";
  if (a.plan?.execution.blocks.length) return "costs";
  if (r?.conflicts.length) return "chart";
  if (state === "COOLDOWN") return "cooldown";
  const next = nextH1(s);
  return next && next > now ? "waitH1" : "checkH1";
}
export function nextH1(s: AppState) {
  const h1 = s.workspace.analysis?.views.find((v) => v.key === "H1");
  return h1 ? h1.at + 7200000 : null;
}

// Mirrors alignedSignal() in src/analysis.ts; a test keeps both equal.
export function conditions(
  setup: Pick<ViewCore, "direction" | "rsi" | "exhaustion">,
  timing: Pick<ViewCore, "direction" | "rsi" | "exhaustion">,
) {
  const side = setup.direction;
  return [
    { key: "trend", ok: side !== 0 },
    { key: "timing", ok: side !== 0 && timing.direction === side },
    { key: "rsiH1", ok: side * (setup.rsi - 50) > 0 },
    { key: "rsiM15", ok: side * (timing.rsi - 50) > 0 },
    { key: "fresh", ok: !setup.exhaustion && !timing.exhaustion },
  ] as const;
}

export type Levels = {
  // Pips to the H1 support (SELL) or resistance (BUY). TP must fit in it,
  // unless price already broke through.
  room?: number;
  fits?: boolean;
  side: number;
  entry: number;
  stop: number;
  target: number;
};
// Pip and tick of the instrument the server trades (EURUSD or XAUUSD).
let pip = 0.0001,
  tick = 0.00001;
export function useSymbol(symbol: string) {
  try {
    ({ pip, tick } = instrumentOf(symbol));
  } catch {
    // keep the last known instrument
  }
}
export const pipSize = () => pip;
// Mirrors the trend branch of candidate() in src/analysis.ts on a USD account
// (1 USD per tick per lot). An estimate, never sent anywhere.
export function estimate(
  setup: ViewCore,
  timing: ViewCore,
  bid: number,
  ask: number,
  fees: number,
  rr: number,
): Levels | null {
  const side = setup.direction;
  if (!side || !timing.atr || !setup.atr) return null;
  const entry = side === 1 ? ask : bid,
    anchor = side === 1 ? timing.support : timing.resistance;
  const distance = Math.max(
    (entry - anchor) * side + 0.25 * timing.atr,
    1.5 * timing.atr,
  );
  const round = (x: number, dir: number) =>
    (dir > 0 ? Math.ceil(x / tick) : Math.floor(x / tick)) * tick;
  const stop = round(entry - side * distance, -side);
  const loss = Math.abs(entry - stop) / tick + fees,
    needed = (rr * loss + fees) * tick,
    room = ((side === 1 ? setup.resistance : setup.support) - entry) * side;
  const target = round(
    entry + side * Math.max(needed, Math.min(room, setup.atr * 3)),
    side,
  );
  const fits =
    Math.abs(target - entry) <= setup.atr * 5 &&
    (room <= 0 || room + tick >= needed);
  return { side, entry, stop, target, room: room / pip, fits };
}

export type Protection = Levels & {
  kind: "position" | "paper" | "plan" | "estimate";
  missing: boolean;
};
export function protection(s: AppState): Protection | null {
  const a = s.autonomy,
    d = s.demo;
  if (a.managed) {
    if (!d || d.positions !== 1 || d.tag !== a.managed.id) return null;
    // Values read back from the MT5 position itself.
    return {
      kind: "position",
      side: d.side,
      entry: d.entry,
      stop: d.stop,
      target: d.target,
      missing: !d.stop || !d.target,
    };
  }
  const p = s.paper?.position;
  if (p?.entry && p.stop && p.target)
    return {
      kind: "paper",
      side: p.side ?? 0,
      entry: p.entry,
      stop: p.stop,
      target: p.target,
      missing: false,
    };
  if (!s.connected) return null;
  const plan = a.plan?.plan;
  if (plan?.order)
    return {
      kind: "plan",
      side: plan.side,
      entry: plan.order.entry,
      stop: plan.order.stop,
      target: plan.order.target,
      room: ((plan.order.barrier - plan.order.entry) * plan.side) / pip,
      fits: plan.order.realistic,
      missing: false,
    };
  const views = s.workspace.analysis?.views,
    setup = views?.find((v) => v.key === "H1"),
    timing = views?.find((v) => v.key === "M15");
  if (!setup || !timing || !s.market || a.signal.source === "mermaid")
    return null;
  const e = estimate(
    setup,
    timing,
    s.market.bid,
    s.market.ask,
    a.plan?.execution.costFloor ?? 9,
    s.risk.rr,
  );
  return e && { ...e, kind: "estimate", missing: false };
}

// The six entry conditions as they stand now. null: cannot be judged yet, for
// example room to TP without a clear H1 direction.
export function checklist(s: AppState) {
  const views = s.workspace.analysis?.views,
    h1 = views?.find((v) => v.key === "H1"),
    m15 = views?.find((v) => v.key === "M15");
  if (!h1 || !m15 || !s.connected) return null;
  const p = protection(s),
    known = p?.fits !== undefined ? p : null;
  return {
    side: h1.direction,
    h1,
    m15,
    room: known?.room ?? null,
    need: known ? pips(known.entry, known.target) : null,
    items: [
      // Without a clear H1 direction there is nothing to compare these with.
      ...conditions(h1, m15).map(({ key, ok }) => ({
        key,
        ok:
          !h1.direction && ["timing", "rsiH1", "rsiM15"].includes(key)
            ? null
            : ok,
      })),
      { key: "room" as const, ok: known?.fits ?? null },
    ],
  };
}
export const pips = (a: number, b: number) => Math.abs(a - b) / pip;

// Which Mermaid holds the entry signal now (sources B or C), if any.
// Mermaid that does not hold it stays in shadow: it learns and logs only.
export function signalHolder(s: AppState) {
  const g = s.autonomy?.signal;
  if (!g || g.source === "trend") return null;
  const m = g.model as { engine?: string; eligible?: boolean };
  if (!m?.eligible) return null;
  return {
    engine: m.engine === "llm" ? "llm" : "mermaid",
    letter: g.source === "mermaid" ? "C" : "B",
  };
}
