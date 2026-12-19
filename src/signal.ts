import type { Store } from "./store.js";
import { executionModel, executionPrediction } from "./mermaid.js";
import type { align } from "./analysis.js";

// Owner-selected source of demo/paper entry direction (Section 60 follow-up).
// trend   · the quantitative trend strategy alone (default)
// filter  · trend strategy, entered only when the approved Mermaid model
//           agrees on the side for the same closed H1 bar
// mermaid · the approved Mermaid model chooses the side; the order still
//           passes every risk, cost, exposure and revalidation check
// Mermaid keeps collecting and training in shadow whatever is selected.
export const signalSources = ["trend", "filter", "mermaid"] as const;
export type SignalSource = (typeof signalSources)[number];
export function selectedSource(s: Store): SignalSource {
  const v = s.get<string>("signalSource", "trend");
  return (signalSources as readonly string[]).includes(v)
    ? (v as SignalSource)
    : "trend";
}
type Alignment = ReturnType<typeof align>;
export type Signal = {
  source: SignalSource;
  // WAIT reason when the source withholds the entry.
  reason?:
    "mermaidLocked" | "mermaidPending" | "mermaidDisagree" | "mermaidWait";
  // True while the approved prediction for this bar is not available yet:
  // the bar must not be marked as decided.
  pending: boolean;
  mermaid?: { action: number; model: string; at: number };
  alignment: Alignment;
  contract: "trend" | "mermaid";
};
export function resolveSignal(
  s: Store,
  alignment: Alignment,
  closedH1: number,
  technical = false,
): Signal {
  const source = selectedSource(s);
  const base: Signal = {
    source,
    pending: false,
    alignment,
    contract: "trend",
  };
  if (technical || source === "trend") return base;
  const hold = (reason: Signal["reason"], pending = false): Signal => ({
    ...base,
    reason,
    pending,
    alignment: { ...alignment, eligible: false },
  });
  if (!executionModel(s).eligible) return hold("mermaidLocked");
  // Mermaid stamps a prediction with the close time of the bar it read.
  const p = executionPrediction(s, closedH1 + 3600000);
  if (!p) return hold("mermaidPending", true);
  if (source === "filter") {
    if (!alignment.eligible) return { ...base, mermaid: p };
    return p.action === alignment.side
      ? { ...base, mermaid: p }
      : { ...hold("mermaidDisagree"), mermaid: p };
  }
  if (!p.action) return { ...hold("mermaidWait"), mermaid: p };
  return {
    ...base,
    mermaid: p,
    contract: "mermaid",
    alignment: { ...alignment, side: p.action, eligible: true },
  };
}
