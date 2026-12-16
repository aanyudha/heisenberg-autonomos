import { type Bar, type Quote, validate, replay } from "./engine.js";
import { readFileSync, statSync } from "node:fs";
import { root } from "./config.js";
import type { Store } from "./store.js";
export function synthetic(): Quote {
  // Generated path, never ingested into broker or paper state.
  const at = Date.UTC(2025, 4, 15, 12);
  const bars = Array.from({ length: 480 }, (_, j): Bar => {
    const price = (k: number) =>
      Number(
        (
          1.15 +
          Math.sin(k / 32) * 0.002 +
          Math.sin(k * 1.7) * 0.00016 +
          k * 0.000003
        ).toFixed(5),
      );
    const o = price(j),
      c = price(j + 1);
    return [
      at - (480 - j) * 300000,
      o,
      Math.max(o, c) + 0.00012,
      Math.min(o, c) - 0.00012,
      c,
    ];
  });
  const bid = bars.at(-1)![4];
  return {
    at,
    bid,
    ask: bid + 0.00012,
    tick: 0.00001,
    value: 1,
    minimum: 0.01,
    maximum: 1,
    step: 0.01,
    margin: 1200,
    distance: 0.0001,
    bars,
    demo: {},
  };
}
export function simulate(s: Store, source: string, quote?: Quote) {
  if (!quote && source !== "synthetic" && !/^[\w-]+\.json$/.test(source))
    throw Error("Expected a quote JSON filename");
  const file = root + "/imports/" + source;
  if (!quote && source !== "synthetic" && statSync(file).size > 500000)
    throw Error("Max 500 KB");
  const q = validate(
    quote ??
      (source === "synthetic"
        ? synthetic()
        : JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""))),
  );
  const split = Math.floor(q.bars.length * 0.7);
  if (split <= 60 || q.bars.length - split < 5)
    throw Error("At least 88 closed M5 candles required");
  const run = (bars: Bar[]) =>
    ["trend", "breakout", "pullback", "reversion"].map((x) =>
      replay({ ...q, bars }, x),
    );
  const train = run(q.bars.slice(0, split));
  const test = run(q.bars.slice(split - 60));
  const challenger = train.slice().sort((a, b) => b.net - a.net)[0].strategy;
  const result = {
    source,
    type: "simulation",
    splitAt: q.bars[split][0],
    version: 1,
    champion: "trend",
    challenger,
    train,
    test,
    activation: false,
  };
  s.log("experiment", result);
  return result;
}
