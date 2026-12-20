// Signal source selection (Section 60 follow-up). Synthetic only: in-memory
// store, fixture snapshot, no MT5 terminal, no orders.
import { it, expect, afterEach, describe } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { Store } from "../src/store.js";
import { ml } from "../src/config.js";
import { workspace, executionModel, TRADE_LABEL } from "../src/mermaid.js";
import { resolveSignal } from "../src/signal.js";
import { analyse, align, candidate } from "../src/analysis.js";
import { frames } from "../src/template.js";
import { initial } from "../src/engine.js";
import { snap } from "./feed-fixture.js";

const stores: Store[] = [];
const enabled = ml.enabled;
function fresh() {
  const s = new Store(":memory:");
  s.db.exec(
    "CREATE TABLE IF NOT EXISTS mermaid_models(id TEXT PRIMARY KEY, source TEXT, report TEXT)",
  );
  stores.push(s);
  ml.enabled = true;
  return s;
}
afterEach(() => {
  ml.enabled = enabled;
  for (const s of stores.splice(0))
    try {
      s.db.close();
    } catch {}
});
const score = (pf: number, precision: number, trades: number) => ({
  trades,
  profitFactor: pf,
  precision,
  baseline: { precision: 0.42, profitFactor: 0.8 },
});
function model(
  s: Store,
  {
    promoted = true,
    label = TRADE_LABEL,
    wf = score(1.15, 0.46, 2400),
    ho = score(1.1, 0.47, 700),
  } = {},
) {
  const id = randomUUID();
  const blob = JSON.stringify({ source: "observed", workspace, schema: 1 });
  mkdirSync(ml.models, { recursive: true });
  writeFileSync(ml.models + "/" + id + ".json", blob);
  const hash = createHash("sha256").update(blob).digest("hex");
  s.set("ml:observed", {
    cursor: 2400,
    integrity: true,
    active: promoted ? id : undefined,
    info: { workspace, ready: true, usable: 3765, missing: [], hash: "data" },
    versions: [
      {
        id,
        hash,
        data: "data",
        at: 1,
        checked: 2,
        promoted: promoted ? 3 : undefined,
        automatic: true,
        info: { workspace },
      },
    ],
  });
  s.db.prepare("INSERT INTO mermaid_models VALUES(?,?,?)").run(
    id,
    "observed",
    JSON.stringify({
      basis: { label, costSource: "owner configuration" },
      combined: { majority: wf },
      holdout: { scores: { majority: ho } },
    }),
  );
  return id;
}
function predict(s: Store, id: string, at: number, action: number) {
  s.set("ml:latest:observed", {
    at,
    action,
    model: id,
    stage: "approved",
    research: false,
    label: TRADE_LABEL,
  });
}
function market() {
  const q = snap();
  const views = frames.map((k) => analyse(k, q.frames[k]));
  return { q, alignment: align(views), bar: q.frames.H1.at(-1)![0] };
}

describe("Mermaid execution gate", () => {
  it("stays locked without a manually promoted model", () => {
    const s = fresh();
    model(s, { promoted: false });
    expect(executionModel(s)).toMatchObject({
      eligible: false,
      reasons: ["NO_APPROVED_MODEL"],
    });
  });
  it("rejects legacy labels and a model that does not beat random after costs", () => {
    const s = fresh();
    model(s, {
      label: "legacy",
      wf: score(0.8, 0.41, 2376),
      ho: score(0.93, 0.443, 750),
    });
    const g = executionModel(s);
    expect(g.eligible).toBe(false);
    expect(g.reasons).toEqual(
      expect.arrayContaining([
        "LEGACY_LABELS",
        "WALK_FORWARD_PROFIT_FACTOR",
        "WALK_FORWARD_NOT_BETTER_THAN_RANDOM",
        "HOLDOUT_PROFIT_FACTOR",
      ]),
    );
  });
  it("rejects too few trades even with a high profit factor", () => {
    const s = fresh();
    model(s, { ho: score(2, 0.6, 12) });
    expect(executionModel(s).reasons).toEqual(["HOLDOUT_TRADES"]);
  });
  it("opens for a promoted, intact, trade-scored model above PF 1", () => {
    const s = fresh();
    const id = model(s);
    expect(executionModel(s)).toMatchObject({ eligible: true, model: id });
  });
});

describe("Owner override of the performance gate", () => {
  const weak = { wf: score(0.8, 0.4, 2376), ho: score(0.93, 0.41, 750) };
  it("is bound to the promoted model and only waives performance reasons", () => {
    const s = fresh();
    const id = model(s, weak);
    expect(executionModel(s)).toMatchObject({
      eligible: false,
      overridable: true,
      overridden: false,
    });
    s.set("signalOverride", { model: id, at: 1, by: "owner" });
    expect(executionModel(s)).toMatchObject({
      eligible: true,
      passed: false,
      overridden: true,
    });
    // A different model id does not inherit the override.
    s.set("signalOverride", { model: "other", at: 1, by: "owner" });
    expect(executionModel(s).eligible).toBe(false);
  });
  it("never waives structural blocks", () => {
    const s = fresh();
    const id = model(s, { ...weak, label: "legacy" });
    s.set("signalOverride", { model: id, at: 1, by: "owner" });
    expect(executionModel(s)).toMatchObject({
      eligible: false,
      overridable: false,
      overridden: false,
    });
    const t = fresh();
    model(t, { ...weak, promoted: false });
    expect(executionModel(t).overridable).toBe(false);
  });
  it("lets an overridden model drive C while the risk path stays separate", () => {
    const s = fresh();
    const id = model(s, weak);
    s.set("signalOverride", { model: id, at: 1, by: "owner" });
    s.set("signalSource", "mermaid");
    const { alignment, bar } = market();
    predict(s, id, bar + 3600000, -1);
    const r = resolveSignal(s, alignment, bar);
    expect(r).toMatchObject({ contract: "mermaid", pending: false });
    expect(r.alignment.side).toBe(-1);
    s.set("signalOverride", null);
    expect(resolveSignal(s, alignment, bar).reason).toBe("mermaidLocked");
  });
});

describe("Signal source", () => {
  it("leaves the trend strategy untouched by default", () => {
    const s = fresh();
    const { alignment, bar } = market();
    const r = resolveSignal(s, alignment, bar);
    expect(r).toMatchObject({
      source: "trend",
      pending: false,
      contract: "trend",
    });
    expect(r.alignment).toBe(alignment);
  });
  it("blocks Mermaid sources while the gate is closed", () => {
    for (const source of ["filter", "mermaid"]) {
      const s = fresh();
      model(s, { ho: score(0.9, 0.44, 700) });
      s.set("signalSource", source);
      const { alignment, bar } = market();
      const r = resolveSignal(s, { ...alignment, eligible: true }, bar);
      expect(r).toMatchObject({ reason: "mermaidLocked", pending: false });
      expect(r.alignment.eligible).toBe(false);
    }
  });
  it("waits without deciding the bar until the approved prediction exists", () => {
    const s = fresh();
    const id = model(s);
    s.set("signalSource", "filter");
    const { alignment, bar } = market();
    const trend = { ...alignment, side: 1, eligible: true };
    expect(resolveSignal(s, trend, bar)).toMatchObject({
      reason: "mermaidPending",
      pending: true,
    });
    // A candidate (research) prediction never counts.
    s.set("ml:latest:observed", {
      at: bar + 3600000,
      action: 1,
      model: id,
      stage: "candidate",
      research: true,
      label: TRADE_LABEL,
    });
    expect(resolveSignal(s, trend, bar).pending).toBe(true);
  });
  it("filter enters only when Mermaid agrees with the trend side", () => {
    const s = fresh();
    const id = model(s);
    s.set("signalSource", "filter");
    const { alignment, bar } = market();
    const trend = { ...alignment, side: 1, eligible: true };
    predict(s, id, bar + 3600000, 1);
    const agreed = resolveSignal(s, trend, bar);
    expect(agreed.reason).toBeUndefined();
    expect(agreed.alignment).toMatchObject({ side: 1, eligible: true });
    predict(s, id, bar + 3600000, -1);
    expect(resolveSignal(s, trend, bar)).toMatchObject({
      reason: "mermaidDisagree",
      alignment: { eligible: false },
    });
  });
  it("mermaid source takes the side from the approved prediction", () => {
    const s = fresh();
    const id = model(s);
    s.set("signalSource", "mermaid");
    const { q, alignment, bar } = market();
    predict(s, id, bar + 3600000, 0);
    expect(resolveSignal(s, alignment, bar)).toMatchObject({
      reason: "mermaidWait",
      alignment: { eligible: false },
    });
    predict(s, id, bar + 3600000, -1);
    const r = resolveSignal(s, { ...alignment, eligible: false }, bar);
    expect(r).toMatchObject({
      contract: "mermaid",
      alignment: { side: -1, eligible: true },
    });
    // Orders follow Mermaid's scored contract: 1.5 × H1 ATR stop, ≥ 2R target.
    const plan = candidate(
      { ...q, costFloor: 0 },
      initial(10000),
      r.alignment,
      [],
      false,
      false,
      r.contract,
      id,
    );
    expect(plan.action).toBe("SELL");
    expect(plan.strategy).toBe("mermaid/" + id.slice(0, 8));
    const o = plan.order!;
    const setup = r.alignment.setup;
    expect(o.stop - o.entry).toBeGreaterThanOrEqual(1.5 * setup.atr - q.tick);
    expect(o.entry - o.target).toBeGreaterThanOrEqual(
      2 * (o.stop - o.entry) - q.tick,
    );
  });
});
