import { initial, type Bar } from "./engine.js";
import { Store } from "./store.js";
import { Cycle, review } from "./workflow.js";
import { frames, minutes, template } from "./template.js";
import { cfg } from "./config.js";
import type { Snapshot } from "./analysis.js";
// Isolated, deterministic illustration. No route from this object to an adapter.
export function illustration(): Snapshot {
  const at = Date.UTC(2025, 2, 12, 10);
  const data = Object.fromEntries(
    frames.map((key) => {
      const ms = minutes[key] * 60000;
      const end = Math.floor(at / ms) * ms;
      const scale = key === template.setup ? 2 : 1;
      const bars = Array.from({ length: 240 }, (_, j): Bar => {
        const price = (n: number) =>
          1.102 + scale * ((n - 239) * 0.00002 + ((n % 2) - 1) * 0.0001);
        const c = price(j),
          o = price(j - 1);
        return [
          end - (240 - j) * ms,
          o,
          Math.max(o, c) + scale * 0.00014,
          Math.min(o, c) - scale * 0.00014,
          c,
        ];
      });
      return [key, bars];
    }),
  );
  return {
    at,
    bid: 1.1022,
    ask: 1.1023,
    tick: 0.00001,
    value: 1,
    minimum: 0.01,
    maximum: 10,
    step: 0.01,
    margin: 1100,
    distance: 0.0001,
    bars: data.M5,
    frames: data,
    demo: {
      balance: 10000,
      equity: 10000,
      margin: 0,
      free: 10000,
      positions: 0,
      pending: 0,
      owned: 0,
      floating: 0,
    },
    inspection: {
      terminal: true,
      connected: true,
      identity: true,
      classification: "demo",
      symbol: cfg.symbol,
      session: true,
      desktop: false,
      template: template.id,
      charts: null,
    },
  };
}
export function preview() {
  const s = new Store(":memory:");
  try {
    const q = illustration();
    const cycle = new Cycle(s);
    cycle.enter("INSPECT_ENVIRONMENT");
    const result = review(
      s,
      q,
      initial(),
      q.at,
      cycle,
      "SIMULASI · sintetis",
      false,
    );
    return { ...result, inspection: null, account: null };
  } finally {
    s.db.close();
  }
}
