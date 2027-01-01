// Mermaid position styles (source C). Isolated MERMAID_PY_DATA folder, fixture
// replies only: no Python server, no MT5, no orders.
import { it, expect, afterEach } from "vitest";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { root } from "../src/config.js";
import { askManager, managerGate } from "../src/llm-exec.js";
import { mermaidStop } from "../src/demo.js";
import { llmManager } from "../src/llm.js";
import { brainName, managerReasonEn } from "../web/utils.js";

const dir = join(root, "manager-test");
afterEach(() => {
  delete process.env.MERMAID_PY_DATA;
  rmSync(dir, { recursive: true, force: true });
});
function manifest(safe: boolean, big: boolean) {
  const d = join(dir, "manage-v1");
  mkdirSync(d, { recursive: true });
  writeFileSync(
    join(d, "dddddddddddd.json"),
    JSON.stringify({
      gate: {
        safe: { eligible: safe, reasons: safe ? [] : ["ulangan 11: kalah"] },
        big: { eligible: big, reasons: [] },
      },
    }),
  );
  writeFileSync(join(d, "latest.json"), '{"id":"dddddddddddd"}');
  process.env.MERMAID_PY_DATA = dir;
}

it("keeps both styles locked until each passes its own test", () => {
  process.env.MERMAID_PY_DATA = dir;
  expect(managerGate("mermaidSafe")).toEqual({
    eligible: false,
    reasons: ["NO_MANAGER"],
    model: null,
  });
  manifest(false, true);
  expect(managerGate("mermaidSafe")).toMatchObject({
    eligible: false,
    reasons: ["ulangan 11: kalah"],
  });
  expect(managerGate("mermaidBig")).toEqual({
    eligible: true,
    reasons: [],
    model: "dddddddddddd",
  });
});

it("accepts only shadow advice from a passed style", async () => {
  const p = {
    side: 1,
    entry: 1.1,
    stop: 1.0985,
    target: 1.103,
    initial: 0.0015,
    at: 5,
  };
  const reply = (body: object) =>
    (async (url: string) => {
      expect(url).toContain("/manage?side=1&entry=1.1&stop=1.0985");
      expect(url).toContain("style=safe");
      return new Response(JSON.stringify(body));
    }) as unknown as typeof fetch;
  const good = {
    authority: "none",
    eligible: true,
    action: "tighten",
    stop: 1.1002,
    bar: 7200000,
    model: "dddddddddddd",
  };
  expect(await askManager(p, "mermaidSafe", reply(good))).toEqual({
    action: "tighten",
    stop: 1.1002,
    model: "dddddddddddd",
    bar: 7200000,
  });
  for (const bad of [
    { ...good, authority: "orders" },
    { ...good, eligible: false },
    { ...good, action: "add" },
    { ...good, stop: null },
    { ...good, model: "x" },
  ])
    expect(await askManager(p, "mermaidSafe", reply(bad))).toBeUndefined();
});

it("never loosens SL and keeps broker distance", () => {
  const q = { bid: 1.102, ask: 1.1021, tick: 0.00001, distance: 0.0001 };
  const buy = { side: 1, stop: 1.0985, target: 1.103 };
  expect(mermaidStop(buy, q, 1.100004)).toBeCloseTo(1.1, 8);
  expect(mermaidStop(buy, q, 1.098)).toBeUndefined(); // looser
  expect(mermaidStop(buy, q, 1.10195)).toBeUndefined(); // too close to price
  expect(mermaidStop({ ...buy, target: 1.10205 }, q, 1.1)).toBeUndefined();
  const sell = { side: -1, stop: 1.1045, target: 1.098 };
  expect(mermaidStop(sell, q, 1.103996)).toBeCloseTo(1.104, 8);
  expect(mermaidStop(sell, q, 1.105)).toBeUndefined();
});

it("reads the manager's test results for the Mermaid Logic card", () => {
  const d = join(dir, "manage-v1");
  mkdirSync(d, { recursive: true });
  const run = { seed: 11, pips: -766, pf: 0.76, wins_vs_fixed: 2 };
  writeFileSync(
    join(d, "eeeeeeeeeeee.json"),
    JSON.stringify({
      states: 9000,
      entry_model: "207c3caeefe5",
      gate: {
        // Runner format: one list of repetitions.
        safe: {
          eligible: false,
          reasons: ["x"],
          runs: [run],
          baselines: { fixed: -454 },
        },
        // Frozen check format: one test per entry seed.
        big: {
          eligible: false,
          reasons: [],
          runs: { "60": [run], "160": [{ ...run, pf: null }] },
          baselines: {
            "60": { fixed: -454, time: "bad" },
            "160": { fixed: 1028 },
          },
        },
      },
    }),
  );
  writeFileSync(join(d, "latest.json"), '{"id":"eeeeeeeeeeee"}');
  process.env.MERMAID_PY_DATA = dir;
  const m = llmManager()!;
  expect(m.states).toBe(9000);
  expect(m.tests.safe).toEqual([
    {
      entrySeed: null,
      runs: [{ seed: 11, pips: -766, pf: 0.76, winsVsFixed: 2 }],
      baselines: { fixed: -454 },
    },
  ]);
  expect(
    m.tests.big.map((t) => [t.entrySeed, t.runs[0].pf, t.baselines]),
  ).toEqual([
    ["60", 0.76, { fixed: -454 }],
    ["160", null, { fixed: 1028 }],
  ]);
});

it("translates the manager's lock reasons for the EN interface", () => {
  expect(
    managerReasonEn(
      "titik awal 60: ulangan 11: -766 pip tidak mengalahkan time (-291 pip)",
    ),
  ).toBe(
    "entry seed 60: repeat 11: -766 pips does not beat time limit (-291 pips)",
  );
  expect(managerReasonEn("ulangan 22: PF total 0.79 tidak > 1")).toBe(
    "repeat 22: total PF 0.79 is not above 1",
  );
  expect(
    managerReasonEn("ulangan 33: lebih baik dari Fixed hanya di 2/4 periode"),
  ).toBe("repeat 33: beats fixed SL / TP in only 2 of 4 periods");
  expect(
    managerReasonEn(
      "ulangan 11: data latihan terlalu sedikit di sebagian periode",
    ),
  ).toBe("repeat 11: too little training data in some periods");
  expect(managerReasonEn("something new")).toBe("something new");
});

it("names the signal brain from the manifest model config", () => {
  expect(brainName({ arch: "gru", gru_hidden: 64, n_layers: 4 }, false)).toBe(
    "jaringan berulang GRU 64 neuron",
  );
  expect(brainName({ arch: "gru", gru_hidden: 64 }, true)).toBe(
    "GRU recurrent network, 64 neurons",
  );
  // Old manifests have no arch: they are transformers.
  expect(brainName({ n_layers: 4 }, true)).toBe("4-layer transformer");
  expect(brainName(null, false)).toBe("transformer — layer");
});
