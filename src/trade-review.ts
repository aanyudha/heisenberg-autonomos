// Closed demo positions (manual and automatic) next to Large Language
// Mermaid's prediction for the same hour, for the owner's report. Read-only:
// it changes neither Mermaid's training nor any risk limit.
import { join } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import type { Store } from "./store.js";
import type { Bridge } from "./bridge.js";
import { base } from "./llm.js";

export type ClosedTrade = {
  id: string;
  source: "manual" | "auto" | "other";
  side: 1 | -1;
  volume: number;
  openedAt: number;
  closedAt: number;
  entry: number;
  exit: number;
  profit: number;
};
type Prediction = {
  model: string;
  decisionTime: number;
  loggedAt: number;
  action: "BUY" | "SELL" | "SKIP";
  probabilities?: Record<string, number>;
  outcome?: { status?: string; label?: string } | null;
};
const HOUR = 3600000;
const valid = (r: ClosedTrade) =>
  /^[a-f0-9]{12}$/.test(r.id) &&
  ["manual", "auto", "other"].includes(r.source) &&
  (r.side === 1 || r.side === -1) &&
  [r.volume, r.openedAt, r.closedAt, r.entry, r.exit, r.profit].every(
    Number.isFinite,
  ) &&
  r.closedAt >= r.openedAt;

export async function refreshTrades(s: Store, bridge: Bridge) {
  try {
    const offsetMs = bridge.historyOffset(s);
    const rows = (await bridge.call("trades", { offsetMs })) as ClosedTrade[];
    if (!Array.isArray(rows) || rows.length > 500 || !rows.every(valid))
      throw Error("Invalid trades");
    s.set("tradeReview", { at: Date.now(), rows });
    s.log("trade-review", { count: rows.length });
  } finally {
    bridge.stop();
  }
}

function predictions(): Prediction[] {
  const file = join(base(), "predictions.json");
  if (!existsSync(file)) return [];
  try {
    const v = JSON.parse(readFileSync(file, "utf8")) as unknown;
    return Array.isArray(v) ? (v as Prediction[]) : [];
  } catch {
    return [];
  }
}

// What the market did in that hour and what Mermaid said, for losses.
export function lessonCode(t: ClosedTrade, p?: Prediction) {
  if (t.profit >= 0) return null;
  const side = t.side === 1 ? "BUY" : "SELL";
  const truth = p?.outcome?.status === "done" ? p.outcome.label : undefined;
  if (!p) return "noPrediction";
  if (!truth) return p.action === side ? "mermaidAgreed" : "mermaidDiffered";
  if (truth === "SKIP") return "noMove";
  if (truth === side) return "stopFirst";
  return p.action === truth
    ? "wrongWayMermaidRight"
    : p.action === "SKIP"
      ? "wrongWayMermaidWaited"
      : "wrongWayBoth";
}

export function tradeReview(s: Store) {
  const saved = s.get<{ at: number; rows: ClosedTrade[] } | null>(
    "tradeReview",
    null,
  );
  const preds = predictions();
  const rows = (saved?.rows ?? []).map((t) => {
    // The prediction made at the close of the hour in which the order opened,
    // logged before the order where possible.
    const hour = Math.floor(t.openedAt / HOUR) * HOUR;
    const same = preds
      .filter((p) => p.decisionTime === hour)
      .sort((a, b) => a.loggedAt - b.loggedAt);
    const p =
      same.filter((x) => x.loggedAt <= t.openedAt + 300000).at(-1) ??
      same.at(0);
    return {
      ...t,
      mermaid: p
        ? {
            action: p.action,
            model: p.model,
            confidence: p.probabilities?.[p.action] ?? null,
            truth:
              p.outcome?.status === "done" ? (p.outcome.label ?? null) : null,
          }
        : null,
      lesson: lessonCode(t, p),
    };
  });
  return { at: saved?.at ?? null, rows: rows.reverse() };
}
