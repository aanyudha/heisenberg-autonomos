import { instrument } from "./config.js";
import { initial, mark, size } from "./engine.js";
import type { Evaluation } from "./mermaid-worker.js";

// Replay one position at a time with the unchanged independent sizing gate.
// All four exit alternatives share entry evidence, never portfolio state.
export function portfolio(e: Evaluation) {
  const {
    exits,
    paths,
    pricing: { broker: b, spec: s },
  } = e;
  delete e.paths;
  if (!paths || !exits || !s || !b) return;
  if (!s.capitalUSD) {
    e.portfolioReason = "CAPITAL_USD";
    return;
  }
  for (const key of [
    "marginBuy",
    "marginSell",
    "trade_stops_level",
    "trade_freeze_level",
    "trade_tick_value_profit",
    "trade_tick_value_loss",
  ]) {
    const n = b[key];
    if (
      typeof n !== "number" ||
      !Number.isFinite(n) ||
      (key.endsWith("level") ? n < 0 : n <= 0)
    ) {
      e.portfolioReason = key;
      return;
    }
  }
  const lot = Number(s.lot),
    spread = Number(s.spread) * instrument.pip;
  Object.values(exits).forEach((rules, k) => {
    Object.values(rules).forEach((result, r) => {
      const a = initial(Number(s.capitalUSD));
      const blocked: Record<string, number> = {};
      let trades = 0,
        until = 0;
      const reject = (key: string) => {
        blocked[key] = (blocked[key] ?? 0) + 1;
      };
      for (const [at, bid, distance, signals, short, long] of paths) {
        const side = signals[k];
        if (!side) continue;
        if (at < until) {
          reject("overlap");
          continue;
        }
        mark(a, at);
        const entry = side > 0 ? bid + spread : bid;
        const q = {
          at,
          bid,
          ask: bid + spread,
          tick: Number(s.tick),
          value: Number(s.tickValueLoss),
          minimum: Number(s.minimum),
          maximum: Number(s.maximum),
          step: Number(s.step),
          margin: Number(side > 0 ? b.marginBuy : b.marginSell),
          distance:
            Math.max(
              Number(b.trade_stops_level),
              Number(b.trade_freeze_level),
            ) * Number(b.point),
          bars: [],
          demo: {},
        };
        if (lot * q.margin * 2 > a.equity) {
          reject("margin");
          continue;
        }
        const fees =
          Number(s.commission) +
          Number(s.latency) +
          Number(s.slippage) +
          (s.schedule ? 3 : 6) *
            Math.max(0, Number(side > 0 ? s.swapLong : s.swapShort));
        if (((distance + fees / 10000) / q.tick) * q.value * lot > a.equity) {
          reject("capital");
          continue;
        }
        const gate = size(
          q,
          a,
          side,
          entry - side * distance,
          entry + side * 2 * distance,
          at,
        );
        if (gate.reason || lot > gate.volume) {
          reject(gate.reason ?? "capital");
          continue;
        }
        const [hours, usd] = (side > 0 ? long : short)[r];
        if (usd === null) throw Error("CONVERSION");
        until = at + hours * 3600000;
        a.last = at;
        mark(a, until);
        a.equity += usd;
        a.balance = a.equity;
        a.streak = usd < 0 ? a.streak + 1 : 0;
        if (usd < 0) a.lastLoss = until;
        trades++;
      }
      result.sequential = {
        trades,
        usd: a.equity - Number(s.capitalUSD),
        blocked,
      };
    });
  });
}
