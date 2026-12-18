import { illustration } from "../src/illustration.js";
import { analyse } from "../src/analysis.js";
import { frames } from "../src/template.js";
export function snap() {
  const q = illustration();
  const offsetSeconds = 20700,
    shift = offsetSeconds * 1000;
  q.inspection.desktop = true;
  q.inspection.clock = {
    status: "CURRENT",
    offsetSeconds,
    rawAt: q.at + shift,
    rawSeconds: Math.floor((q.at + shift) / 1000),
    at: q.at,
    checkedAt: q.at,
    tickAgeMs: 0,
    sample: {
      gmt: q.at / 1000,
      trade: q.at / 1000 + offsetSeconds,
      current: q.at / 1000 + offsetSeconds,
    },
  };
  const rawTimes: Record<string, number[]> = Object.fromEntries(
    frames.map((k) => [k, q.frames[k].map((b) => b[0] + shift)]),
  );
  q.rawTimes = rawTimes;
  q.inspection.charts = Object.fromEntries(
    frames.map((k) => {
      const v = analyse(k, q.frames[k]);
      const rawAt = rawTimes[k].at(-1);
      if (rawAt === undefined) throw Error("Missing fixture candle");
      return [
        k,
        {
          at: v.at,
          rawAt,
          values: [v.close, v.fast, v.slow, v.rsi, v.atr],
          status: "verified",
        },
      ];
    }),
  );
  return q;
}
export function later(q: ReturnType<typeof snap>) {
  const next = structuredClone(q);
  next.at += 1000;
  const c = next.inspection.clock!;
  c.at = c.checkedAt = next.at;
  c.rawAt += 1000;
  c.rawSeconds++;
  c.sample.gmt++;
  c.sample.current++;
  c.sample.trade++;
  return next;
}
