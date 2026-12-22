// Closed orders joined with Mermaid's prediction for the same hour. No MT5.
import { it, expect } from "vitest";
import { join } from "node:path";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { root } from "../src/config.js";
import { Store } from "../src/store.js";
import { tradeReview, lessonCode } from "../src/trade-review.js";

const H = 3600000,
  hour = Date.UTC(2026, 11, 22, 4);
const trade = (over: object) => ({
  id: "aaaaaaaaaaaa",
  source: "manual" as const,
  side: 1 as const,
  volume: 0.01,
  openedAt: hour + 600000,
  closedAt: hour + H,
  entry: 1.1,
  exit: 1.099,
  profit: -1.14,
  ...over,
});
it("puts each order next to the prediction of its hour", () => {
  const dir = join(root, "trade-review-test");
  process.env.MERMAID_PY_DATA = dir;
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "predictions.json"),
      JSON.stringify([
        {
          model: "bbbbbbbbbbbb",
          decisionTime: hour,
          loggedAt: hour + 50000,
          action: "SELL",
          probabilities: { SKIP: 0.2, BUY: 0.3, SELL: 0.5 },
          outcome: { status: "done", label: "SELL" },
        },
      ]),
    );
    const s = new Store(":memory:");
    s.set("tradeReview", {
      at: 1,
      rows: [
        trade({}),
        trade({ id: "cccccccccccc", openedAt: hour + 2 * H, profit: 3 }),
      ],
    });
    const v = tradeReview(s);
    expect(v.rows[1]).toMatchObject({
      mermaid: { action: "SELL", confidence: 0.5, truth: "SELL" },
      lesson: "wrongWayMermaidRight",
    });
    expect(v.rows[0]).toMatchObject({ mermaid: null, lesson: null });
    s.db.close();
  } finally {
    delete process.env.MERMAID_PY_DATA;
    rmSync(dir, { recursive: true, force: true });
  }
});
it("names the lesson of a loss", () => {
  const p = (action: string, label?: string) =>
    ({
      model: "m",
      decisionTime: 0,
      loggedAt: 0,
      action,
      outcome: label ? { status: "done", label } : null,
    }) as Parameters<typeof lessonCode>[1];
  expect(lessonCode(trade({}), undefined)).toBe("noPrediction");
  expect(lessonCode(trade({}), p("BUY", "BUY"))).toBe("stopFirst");
  expect(lessonCode(trade({}), p("SKIP", "SKIP"))).toBe("noMove");
  expect(lessonCode(trade({}), p("SKIP", "SELL"))).toBe(
    "wrongWayMermaidWaited",
  );
  expect(lessonCode(trade({}), p("BUY", "SELL"))).toBe("wrongWayBoth");
  expect(lessonCode(trade({}), p("BUY"))).toBe("mermaidAgreed");
  expect(lessonCode(trade({ profit: 2 }), p("BUY", "SELL"))).toBeNull();
});
