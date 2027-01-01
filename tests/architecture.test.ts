// Mermaid architecture card (Mermaid Logic). Isolated MERMAID_PY_DATA folder with
// fixture manifests: no Python server, no MT5, no orders.
import { it, expect, afterEach } from "vitest";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { root } from "../src/config.js";
import { archOf, llmArchitecture, llmVersions } from "../src/llm.js";
import { archName, brainName } from "../web/utils.js";
import { changeText } from "../web/MermaidArchitecture.js";

const top = join(root, "architecture-test");
const dir = join(top, "mermaid_py");
afterEach(() => {
  delete process.env.MERMAID_PY_DATA;
  rmSync(top, { recursive: true, force: true });
});
const put = (file: string, v: unknown) => {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, JSON.stringify(v));
};
const gate = (eligible: boolean) => ({
  eligible,
  reasons: eligible ? [] : ["PF > 1 hanya di 2/4 lipatan walk-forward"],
  wf_pf_wins: eligible ? 3 : 2,
  holdout_pf: 1.2,
  holdout_trades: 250,
});

it("reads the active model, the newest trained model, tests and news", () => {
  process.env.MERMAID_PY_DATA = dir;
  const m = join(dir, "models-v2");
  // old manifest without arch: a transformer
  put(join(m, "aaaaaaaaaaaa.json"), {
    id: "aaaaaaaaaaaa",
    created: 1,
    config: { model: { n_layers: 4 } },
    gate: gate(true),
    folds: { holdout: { transformer: { pf: 1.2, trades: 250 } } },
  });
  put(join(m, "bbbbbbbbbbbb.json"), {
    id: "bbbbbbbbbbbb",
    created: 2,
    arch: "gru",
    activated: false,
    gate: gate(false),
    folds: {},
  });
  put(join(m, "latest.json"), { id: "aaaaaaaaaaaa" });
  put(join(m, "trained.json"), { id: "bbbbbbbbbbbb" });
  put(join(dir, "brains", "summary.json"), {
    kind: "frozen-20261231",
    seeds: [60, 160, 260],
    parts: { gru: { eligible: [true, true, true], pips: [1, 2, "x"] } },
    time: { gru_minutes: [40.4], transformer_minutes: 84.5 },
  });
  put(join(top, "news", "raw", "fred-first-release.json"), {
    series: {
      NFP: { rows: [{ at: 5 }, { at: 9 }, { at: 99, missing: true }] },
    },
  });
  const a = llmArchitecture();
  expect(a.planned).toBe("stack");
  expect(a.active).toMatchObject({
    id: "aaaaaaaaaaaa",
    arch: "transformer",
    eligible: true,
  });
  expect(a.trained).toMatchObject({
    id: "bbbbbbbbbbbb",
    arch: "gru",
    activated: false,
    wfWins: 2,
  });
  expect(a.research?.parts.gru.pips).toEqual([1, 2, null]); // non-numbers dropped
  expect(a.news).toMatchObject({ available: true, releases: 2, latest: 9 });
  expect(a.news.series).toEqual([
    expect.objectContaining({ name: "NFP", count: 2, at: 9 }),
  ]);
  expect(
    changeText(
      {
        ...a.news.series[0],
        value: 188000,
        prev: 182000,
        name: "Jobless Claims",
      },
      true,
    ),
  ).toBe("+6,000");
  expect(
    changeText(
      { ...a.news.series[0], value: 101, prev: 100, name: "CPI" },
      false,
    ),
  ).toBe("+1,00%");
  const v = llmVersions();
  expect(v.map((x) => [x.id, x.arch, x.activated])).toEqual([
    ["aaaaaaaaaaaa", "transformer", true],
    ["bbbbbbbbbbbb", "gru", false],
  ]);
});

it("is empty without models and names each brain", () => {
  process.env.MERMAID_PY_DATA = dir;
  const a = llmArchitecture();
  expect(a.active).toBeNull();
  expect(a.research).toBeNull();
  expect(a.news.available).toBe(false);
  expect(archOf({ arch: "stack" })).toBe("stack");
  expect(archOf({ arch: "bad value!" })).toBe("transformer");
  expect(archName("stack", false)).toBe("Rangkaian lengkap");
  expect(brainName({ arch: "stack", n_layers: 4 }, true)).toBe(
    "guard + 4-layer transformer x5 + GRU x5 + judge",
  );
});
