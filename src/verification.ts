import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { cfg, root } from "./config.js";
import { type Bar } from "./engine.js";
import { template, frames } from "./template.js";
import { analyse, align, experience, deltaLimits } from "./analysis.js";
import { Store } from "./store.js";
import { createHash } from "node:crypto";

export function verifyHistory(s: Store) {
  if (
    cfg.mode !== "observer" ||
    cfg.symbol !== "EURUSD" ||
    template.fast !== 20 ||
    template.slow !== 50 ||
    template.rsi !== 14 ||
    template.atr !== 14
  )
    throw Error("Require observer and the default EURUSD template");
  const directory = join(root, "mt5-check", "MQL5", "Files");
  s.set("historicalVerification", null);
  const lines = readFileSync(join(directory, "verify.tsv"), "utf8")
    .trim()
    .split(/\r?\n/);
  const results = frames.map((k) => {
    const line = lines.find((l) => l.startsWith(k + "|"));
    if (!line) throw Error("Missing terminal output " + k);
    const [, stamp, close, fast, slow, rsi, atr, status, n] = line.split("|");
    const bars = readFileSync(join(directory, k + ".csv"), "utf8")
      .trim()
      .split(/\r?\n/)
      .map((row) => row.split(",").map(Number) as Bar);
    if (
      status !== "verified" ||
      bars.length !== Number(n) ||
      bars.length < 250 ||
      bars.length > 500 ||
      bars.some(
        (b, i) =>
          b.length !== 5 ||
          !b.every((x) => Number.isFinite(x) && x > 0) ||
          (i && b[0] <= bars[i - 1][0]) ||
          b[2] < Math.max(b[1], b[4]) ||
          b[3] > Math.min(b[1], b[4]),
      )
    )
      throw Error("Bad closed history " + k);
    const view = analyse(k, bars);
    const differences = [
      view.close,
      view.fast,
      view.slow,
      view.rsi,
      view.atr,
    ].map((x, i) => Math.abs(x - Number([close, fast, slow, rsi, atr][i])));
    const valid =
      view.at === Number(stamp) * 1000 &&
      differences.every((x, i) => x <= deltaLimits[i]);
    const png = spawnSync(
      ".venv/Scripts/python.exe",
      [
        "-c",
        "import sys,pathlib;sys.path.insert(0,'python');import workspace;workspace.chart_png(pathlib.Path(sys.argv[1]))",
        join(directory, "HA53_" + k + ".png"),
      ],
      { windowsHide: true, timeout: 5000 },
    );
    if (png.status !== 0) throw Error("Invalid native chart " + k);
    const digest = createHash("sha256")
      .update(readFileSync(join(directory, "HA53_" + k + ".png")))
      .digest("hex");
    return { view, differences, bars: bars.length, valid, digest };
  });
  const alignment = align(results.map((r) => r.view));
  const memories = experience(s, alignment.setup.regime);
  const verified = results.every((r) => r.valid);
  const message = [
    "# EURUSD · MT5 · HISTORIS · analisis kuantitatif deterministik",
    "Sumber data bawaan terminal terisolasi. Bukan harga terkini. Bid, ask, spread dan identitas broker belum terverifikasi.",
    ...results.map(({ view: v }) =>
      [
        v.key,
        new Date(v.at).toISOString().slice(0, 16) + " waktu terminal",
        v.direction > 0 ? "naik" : v.direction < 0 ? "turun" : "netral",
        v.structure,
        "EMA20 " + v.fast.toFixed(8),
        "EMA50 " + v.slow.toFixed(8),
        "RSI14 " + v.rsi.toFixed(5),
        v.momentum,
        "ATR14 " + v.atr.toFixed(8),
        v.volatility,
        "dukungan " + v.support,
        "resistansi " + v.resistance,
        "pullback " + (v.pullback ? "dekat EMA" : "tidak dekat EMA"),
        "kejenuhan " + (v.exhaustion ? "ya" : "tidak"),
      ].join(" · "),
    ),
    "Searah " +
      alignment.supporting.join(", ") +
      ". Berlawanan " +
      alignment.contrary.join(", ") +
      ".",
    ...memories.map((m) => m.text + " · " + m.id),
    "WAIT. Harga dan akun terkini tidak tersedia. Validasi risiko diblokir. Evaluasi ulang setelah koneksi dan candle tertutup terverifikasi.",
  ].join("\n\n");
  const result = {
    source: "MT5 bundled historical bars",
    at: Date.now(),
    verified,
    action: "WAIT",
    bid: null,
    ask: null,
    spread: null,
    memories,
    images: Object.fromEntries(results.map((r) => [r.view.key, r.digest])),
    message,
    results,
    plan: {
      action: "WAIT",
      entry: null,
      stop: null,
      target: null,
      volume: null,
      margin: null,
      budget: null,
      reason: "No verified current quote or account",
    },
    execution: "disabled",
  };
  s.db.transaction(() => {
    for (const m of memories)
      s.db
        .prepare("UPDATE memory SET hits=hits+1,retrieved=? WHERE id=?")
        .run(Date.now(), m.id);
    s.set("historicalVerification", result);
    s.log("observer-check", {
      action: "WAIT",
      verified,
      source: result.source,
      evidence: memories.map((m) => m.id),
    });
  })();
  for (const [name, value] of [
    ["MT5_HISTORY.md", message],
    ["MT5_HISTORY.json", JSON.stringify(result, null, 2)],
  ])
    writeFileSync(join(root, "reports", name), value);
  if (!verified)
    throw Error("Native indicator discrepancies. Inspect private JSON.");
  return {
    verified,
    action: "WAIT",
    manualReferences: memories.filter((m) => m.category === "manual").length,
    frames: results.map((r) => [
      r.view.key,
      r.bars,
      Math.max(...r.differences),
    ]),
  };
}
