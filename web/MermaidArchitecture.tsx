import type { llmArchitecture } from "../src/llm.js";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Section, StatusBadge, DataTable, EmptyState } from "./ui.js";
import type { Tone } from "./types.js";
import { tr, localTime, archName } from "./utils.js";

// Mermaid architecture on Mermaid Logic (1 Jan 2027): status of each part of the
// chain guard -> Transformer x5 + GRU x5 -> judge -> 45% rule, the frozen-data test
// of each part, and an animation driven by the active model's real neuron values
// (serve /explain). Display only: nothing here is read by trading.
export type Architecture = ReturnType<typeof llmArchitecture>;

type Part = {
  key: string;
  name: [string, string];
  role: [string, string];
  tone: Tone;
  status: [string, string];
  test: [string, string] | null;
};

const sign = (v: number | boolean | null | undefined) =>
  typeof v === "number"
    ? (v > 0 ? "+" : "") + Math.round(v).toLocaleString()
    : "—";
const f2 = (v: number | null | undefined) => (v == null ? "—" : v.toFixed(2));
const share = (v: number | null | undefined) =>
  v == null ? "—" : Math.round(v * 100) + "%";

function parts(a: Architecture): Part[] {
  const arch = a.active?.arch ?? "transformer";
  const stack = arch === "stack";
  const r = a.research?.parts ?? {};
  const passed = (k: string) => {
    const e = r[k]?.eligible ?? [];
    return e.length
      ? `${e.filter((x) => x === true).length}/${e.length}`
      : null;
  };
  const list = (k: string, f: string) =>
    (r[k]?.[f] ?? []).map(sign).join(" / ");
  const waiting: [string, string] = [
    "Menunggu latihan: sudah ada di kode, modelnya dibuat pada latihan berikutnya",
    "Waiting for training: in the code, its model is made at the next training",
  ];
  const on: [string, string] = [
    "Aktif, ikut memutuskan",
    "Active, part of the decision",
  ];
  const unknown = a.active?.folds.find(
    (f) => f.name === "holdout",
  )?.guardUnknown;
  const trainedGru =
    a.trained && a.trained.arch === "gru" && a.trained.id !== a.active?.id
      ? a.trained
      : null;
  return [
    {
      key: "guard",
      name: ["Penjaga (autoencoder)", "Guard (autoencoder)"],
      role: [
        "Memeriksa apakah pasar mirip yang pernah dipelajari. Kalau tidak, keputusan menjadi SKIP.",
        "Checks whether the market looks like what it learned. If not, the decision becomes SKIP.",
      ],
      tone: stack ? "success" : "neutral",
      status: stack
        ? [
            `${on[0]} · SKIP di holdout ${share(unknown)}`,
            `${on[1]} · holdout SKIP ${share(unknown)}`,
          ]
        : waiting,
      test: r.guard
        ? [
            `Uji data beku: pip GRU dengan penjaga ${list("guard", "pips_gru")}, tanpa penjaga ${list("guard", "pips_gru_without")}. Membantu di periode 3, merugikan di periode 4.`,
            `Frozen-data test: GRU pips with guard ${list("guard", "pips_gru")}, without ${list("guard", "pips_gru_without")}. Helps in period 3, hurts in period 4.`,
          ]
        : null,
    },
    {
      key: "transformer",
      name: ["Transformer x5", "Transformer x5"],
      role: [
        "Melihat 64 candle sekaligus lewat attention, 4 blok. Lima model dirata-rata.",
        "Looks at 64 candles at once through attention, 4 blocks. Five models averaged.",
      ],
      tone: arch === "transformer" || stack ? "success" : "neutral",
      status:
        arch === "transformer" || stack
          ? on
          : ["Tidak dipakai model aktif", "Not used by the active model"],
      test: r.transformer
        ? [
            `Uji data beku: lolos gerbang ${passed("transformer")} titik awal, pip ${list("transformer", "pips")}.`,
            `Frozen-data test: passed the gate at ${passed("transformer")} seeds, pips ${list("transformer", "pips")}.`,
          ]
        : null,
    },
    {
      key: "gru",
      name: ["GRU x5", "GRU x5"],
      role: [
        "Membaca candle satu per satu dan membawa memori 64 neuron. Lima model dirata-rata.",
        "Reads candles one by one and carries a 64-neuron memory. Five models averaged.",
      ],
      tone:
        arch === "gru" || stack
          ? "success"
          : trainedGru
            ? "warning"
            : "neutral",
      status:
        arch === "gru" || stack
          ? on
          : trainedGru
            ? [
                `Sudah dilatih (${trainedGru.id}), belum dipakai: WF ${trainedGru.wfWins ?? "—"}/4, holdout PF ${f2(trainedGru.holdoutPF)}`,
                `Trained (${trainedGru.id}), not used yet: WF ${trainedGru.wfWins ?? "—"}/4, holdout PF ${f2(trainedGru.holdoutPF)}`,
              ]
            : waiting,
      test: r.gru
        ? [
            `Uji data beku: lolos gerbang ${passed("gru")} titik awal, pip ${list("gru", "pips")}.`,
            `Frozen-data test: passed the gate at ${passed("gru")} seeds, pips ${list("gru", "pips")}.`,
          ]
        : null,
    },
    {
      key: "judge",
      name: ["Hakim (feedforward kecil x5)", "Judge (small feedforward x5)"],
      role: [
        "Menimbang kedua otak dengan kondisi pasar, berita yang sudah terbit, dan rekam jejak. Lima hakim dirata-rata.",
        "Weighs both brains with market conditions, news already published, and track record. Five judges averaged.",
      ],
      tone: stack ? "success" : "neutral",
      status: stack ? on : waiting,
      test: r.judge
        ? [
            `Uji data beku: pip ${list("judge", "pips")} dengan berita, ${list("judge", "pips_no_news")} tanpa berita. Belum mengalahkan GRU saja.`,
            `Frozen-data test: pips ${list("judge", "pips")} with news, ${list("judge", "pips_no_news")} without. Not yet better than GRU alone.`,
          ]
        : null,
    },
    {
      key: "rule",
      name: ["Aturan masuk 45%", "45% entry rule"],
      role: [
        "BUY atau SELL hanya bila peluangnya minimal 45% dan lebih besar dari SKIP.",
        "BUY or SELL only when its probability is at least 45% and above SKIP.",
      ],
      tone: "success",
      status: ["Aktif", "Active"],
      test: null,
    },
  ];
}

export function ArchitecturePanel({
  a,
  en,
}: {
  a: Architecture | null;
  en: boolean;
}) {
  const t = (x: string, y: string) => tr(en, x, y);
  if (!a) return null;
  const act = a.active;
  const ps = parts(a);
  const time = a.research?.time ?? {};
  const gruMin = Array.isArray(time.gru_minutes)
    ? (time.gru_minutes as (number | null)[])[0]
    : null;
  const trMin =
    typeof time.transformer_minutes === "number"
      ? time.transformer_minutes
      : null;
  return (
    <Section
      title={t("Arsitektur Mermaid", "Mermaid architecture")}
      subtitle={t(
        "Rangkaian keputusan sumber C. Status tiap bagian dibaca dari model aktif; angka uji dari data beku 31 Des 2026 dengan 3 titik awal (60, 160, 260), periode wf2 sampai holdout.",
        "Decision chain of source C. Each part's status comes from the active model; test figures come from the 31 Dec 2026 frozen data with 3 seeds (60, 160, 260), periods wf2 to holdout.",
      )}
      action={
        act ? (
          <StatusBadge tone={act.eligible ? "success" : "warning"}>
            {act.eligible
              ? t("Lolos uji", "Passed test")
              : t("Belum lolos uji", "Not passed yet")}
          </StatusBadge>
        ) : undefined
      }
    >
      <div className="arch-flow" role="list">
        {ps.map((p, i) => (
          <React.Fragment key={p.key}>
            {i > 0 && (
              <span className="arch-arrow" aria-hidden="true">
                →
              </span>
            )}
            <div className={"arch-node arch-" + p.tone} role="listitem">
              <strong>{t(...p.name)}</strong>
              <StatusBadge tone={p.tone}>{t(...p.status)}</StatusBadge>
              <span className="arch-role">{t(...p.role)}</span>
              {p.test && <span className="arch-test">{t(...p.test)}</span>}
            </div>
          </React.Fragment>
        ))}
      </div>
      <p className="arch-note">
        {act
          ? t(
              `Model aktif ${act.id} (${archName(act.arch, false)}), dilatih ${act.created ? localTime(act.created) : "—"}: WF ${act.wfWins ?? "—"}/4, holdout PF ${f2(act.holdoutPF)} dari ${act.holdoutTrades ?? "—"} trade.`,
              `Active model ${act.id} (${archName(act.arch, true)}), trained ${act.created ? localTime(act.created) : "—"}: WF ${act.wfWins ?? "—"}/4, holdout PF ${f2(act.holdoutPF)} on ${act.holdoutTrades ?? "—"} trades.`,
            )
          : t("Belum ada model aktif.", "No active model yet.")}{" "}
        {act && !act.eligible && act.reasons.length
          ? t("Belum lolos: ", "Not passed: ") + act.reasons.join("; ") + ". "
          : ""}
        {t(
          "Latihan berikutnya melatih rangkaian lengkap dan hasilnya langsung dipakai di demo walaupun belum lolos (keputusan pemilik). Nilai ujinya dicatat di tabel versi, jadi terlihat apakah Mermaid membaik. Batas risiko, SL/TP dan penguncian akun tidak berubah.",
          "The next training trains the full chain and the result is used in the demo right away even if it has not passed (owner decision). Its test scores are recorded in the version table, so improvement is visible. Risk limits, SL/TP and account pinning are unchanged.",
        )}{" "}
        {gruMin && trMin
          ? t(
              `Perkiraan lama latihan di laptop ini: Transformer sekitar ${Math.round(trMin)} menit dan GRU sekitar ${Math.round(gruMin)} menit untuk uji periode, ditambah model akhir, hakim dan penjaga.`,
              `Expected training time on this laptop: about ${Math.round(trMin)} minutes for the Transformer and ${Math.round(gruMin)} minutes for the GRU period tests, plus final models, judge and guard.`,
            )
          : ""}{" "}
        {a.news.available
          ? t(
              `Data rilis pertama AS untuk hakim: ${a.news.releases} rilis, terbaru ${a.news.latest ? localTime(a.news.latest) : "—"}. Diperbarui otomatis tiap 6 jam saat HTA menyala.`,
              `US first-release data for the judge: ${a.news.releases} releases, latest ${a.news.latest ? localTime(a.news.latest) : "—"}. Updated automatically every 6 hours while HTA runs.`,
            )
          : t(
              "Data rilis pertama AS belum ada; hakim memakai jadwal berita saja.",
              "No US first-release data yet; the judge uses the news schedule only.",
            )}
      </p>
      <NewsTable a={a} en={en} />
      {act && act.arch === "stack" && (
        <DataTable
          headers={[
            t("Periode", "Period"),
            t("PF rangkaian", "Chain PF"),
            t("Trade", "Trades"),
            "PF Transformer",
            "PF GRU",
            t("PF rata-rata", "Average PF"),
            t("Hakim", "Judge"),
            t("SKIP penjaga", "Guard SKIP"),
          ]}
          rows={act.folds.map((f) => [
            f.name,
            f2(f.pf),
            f.trades ?? "—",
            f2(f.transformerPF),
            f2(f.gruPF),
            f2(f.averagePF),
            f.judged
              ? t("ya", "yes")
              : t("belum (rata-rata)", "not yet (average)"),
            share(f.guardUnknown),
          ])}
        />
      )}
      <BrainAnimation en={en} />
    </Section>
  );
}

// ---------- news numbers the judge reads ----------

type Series = Architecture["news"]["series"][number];
const KIND: Record<string, "level" | "pct" | "ann"> = {
  "Jobless Claims": "level",
  NFP: "level",
  CPI: "pct",
  "Retail Sales": "pct",
  GDP: "ann",
};
const UNIT: Record<string, [string, string]> = {
  "Jobless Claims": ["orang", "people"],
  NFP: ["ribu pekerjaan", "thousand jobs"],
  CPI: ["indeks", "index"],
  "Retail Sales": ["juta USD", "million USD"],
  GDP: ["miliar USD riil", "billion real USD"],
};
const int = (v: number, en: boolean) =>
  Math.round(v).toLocaleString(en ? "en-US" : "id-ID");
function valueText(x: Series, v: number | null, en: boolean) {
  if (v == null) return "—";
  const u = UNIT[x.name];
  const n =
    x.name === "CPI"
      ? v.toLocaleString(en ? "en-US" : "id-ID", {
          minimumFractionDigits: 3,
          maximumFractionDigits: 3,
        })
      : int(v, en);
  return u ? `${n} ${tr(en, ...u)}` : n;
}
export function changeText(x: Series, en: boolean) {
  if (x.value == null || x.prev == null || !x.prev) return "—";
  const k = KIND[x.name] ?? "level";
  const sgn = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "");
  if (k === "level") {
    const d = x.value - x.prev;
    return sgn(d) + int(Math.abs(d), en);
  }
  const r = k === "pct" ? x.value / x.prev - 1 : (x.value / x.prev) ** 4 - 1;
  const txt = (Math.abs(r) * 100).toFixed(2);
  return (
    sgn(r) +
    (en ? txt : txt.replace(".", ",")) +
    "%" +
    (k === "ann" ? tr(en, " per tahun", " annualised") : "")
  );
}

function NewsTable({ a, en }: { a: Architecture; en: boolean }) {
  const t = (x: string, y: string) => tr(en, x, y);
  if (!a.news.available || !a.news.series.length) return null;
  return (
    <div className="arch-news">
      <h4>{t("Berita yang dibaca hakim", "News the judge reads")}</h4>
      <p className="arch-note">
        {t(
          "Angka rilis pertama data AS, yaitu angka saat pertama diumumkan, belum angka revisi. Hakim hanya memakai rilis yang sudah terbit pada jam keputusan, dan pengaruhnya memudar dalam 72 jam. Sejak 1 Jan 2027 (izin pemilik) HTA memperbaruinya sendiri dari ALFRED tiap 6 jam saat menyala, setelah jadwal berita diperbarui; permintaannya tidak membawa data pribadi. Kalau pembaruan gagal, hakim tetap memakai data lama.",
          "First-release US data, as first announced and before revisions. The judge only uses releases already published at decision time, and their effect fades within 72 hours. Since 1 Jan 2027 (owner approval) HTA updates it from ALFRED every 6 hours while running, right after the news schedule; the request carries no personal data. If an update fails, the judge keeps using the old data.",
        )}
      </p>
      <p className="arch-note">
        {t("Terakhir diperbarui: ", "Last updated: ")}
        {a.news.checked ? localTime(a.news.checked) : "—"}
        {a.news.error && (
          <>
            {" "}
            <StatusBadge tone="warning">
              {t("Pembaruan terakhir gagal", "Last update failed")}
              {a.news.errorAt ? " · " + localTime(a.news.errorAt) : ""}
            </StatusBadge>{" "}
            {t(
              `${a.news.error}. Memakai data lama.`,
              `${a.news.error}. Using the old data.`,
            )}
          </>
        )}
      </p>
      <DataTable
        headers={[
          t("Rilis", "Release"),
          t("Terbit", "Published"),
          t("Periode", "Period"),
          t("Hasil", "Actual"),
          t("Sebelumnya", "Previous"),
          t("Perubahan", "Change"),
          t("Rilis berikutnya", "Next release"),
        ]}
        rows={a.news.series.map((x) => [
          x.name,
          x.at ? localTime(x.at) : "—",
          x.period ?? "—",
          valueText(x, x.value, en),
          valueText(x, x.prev, en) + (x.prevPeriod ? ` (${x.prevPeriod})` : ""),
          changeText(x, en),
          x.next
            ? localTime(x.next)
            : t("belum ada di jadwal", "not in the schedule yet"),
        ])}
      />
    </div>
  );
}

// ---------- animation from real neuron values ----------

export type Explain = {
  error?: string;
  model: string;
  arch: string;
  eligible: boolean;
  decisionTime: number;
  candles: [number, number, number, number, number][];
  inputs: { names: string[]; last: number[] };
  members: Record<string, number[][]>;
  probabilities: Record<"SKIP" | "BUY" | "SELL", number>;
  threshold: number;
  action: "SKIP" | "BUY" | "SELL";
  nets: {
    transformer?: {
      embedding: number[];
      blocks: { attention: number[]; ff: number[]; out: number[] }[];
      probabilities: number[];
    };
    gru?: {
      memory: number[][];
      keep: number[];
      reuse: number[];
      probabilities: number[];
    };
  };
  parts: null | {
    transformer: number[];
    gru: number[];
    judge: number[];
    guard: { error: number; limit: number; unknown: boolean; code: number[] };
    judge_inputs: { names: string[]; values: number[]; hidden: number[][] };
  };
};
type Step = {
  title: [string, string];
  text: [string, string];
  ms: number;
  k: string;
  b?: number;
};

const W = 720;
const CL = ["SKIP", "BUY", "SELL"] as const;
const CC = ["var(--neutral)", "var(--success)", "var(--danger)"];
const pc = (v: number) => Math.round(v * 100) + "%";
const level = (v: number[], i: number) => {
  const m = Math.max(1e-9, ...v.map(Math.abs));
  return Math.abs(v[i]) / m;
};

export function steps(e: Explain): Step[] {
  const s: Step[] = [];
  const T = e.candles.length;
  s.push({
    k: "in",
    ms: 2600,
    title: ["Candle H1 masuk", "H1 candles come in"],
    text: [
      `${T} candle H1 terakhir yang sudah tutup (keputusan ${localTime(e.decisionTime)}). Tiap candle dibawa sebagai ${e.inputs.names.length} angka, misalnya RSI, ATR, tren dan sesi.`,
      `The last ${T} closed H1 candles (decision ${localTime(e.decisionTime)}). Each candle is carried as ${e.inputs.names.length} numbers, such as RSI, ATR, trend and session.`,
    ],
  });
  if (e.parts)
    s.push({
      k: "guard",
      ms: 3200,
      title: ["Penjaga memeriksa", "Guard checks"],
      text: e.parts.guard.unknown
        ? [
            `Galat salinan ${e.parts.guard.error.toFixed(3)} di atas batas ${e.parts.guard.limit.toFixed(3)}: pasar tidak biasa, keputusan menjadi SKIP.`,
            `Copy error ${e.parts.guard.error.toFixed(3)} above the limit ${e.parts.guard.limit.toFixed(3)}: unusual market, the decision becomes SKIP.`,
          ]
        : [
            `Galat salinan ${e.parts.guard.error.toFixed(3)} di bawah batas ${e.parts.guard.limit.toFixed(3)}: pasar dikenal, data diteruskan.`,
            `Copy error ${e.parts.guard.error.toFixed(3)} below the limit ${e.parts.guard.limit.toFixed(3)}: known market, data passes on.`,
          ],
    });
  else
    s.push({
      k: "guard",
      ms: 1800,
      title: ["Penjaga: menunggu latihan", "Guard: waiting for training"],
      text: [
        "Model aktif belum punya penjaga, jadi bagian ini tidak ikut memutuskan.",
        "The active model has no guard yet, so this part does not take part in the decision.",
      ],
    });
  const tn = e.nets.transformer;
  if (tn) {
    s.push({
      k: "emb",
      ms: 2000,
      title: ["Transformer: embedding", "Transformer: embedding"],
      text: [
        `Angka candle terakhir diubah menjadi ${tn.embedding.length} angka. Makin terang, makin besar nilainya.`,
        `The last candle's numbers become ${tn.embedding.length} numbers. Brighter means a larger value.`,
      ],
    });
    tn.blocks.forEach((bl, b) => {
      const top = bl.attention.slice(0, -1);
      const mx = Math.max(...top);
      const ago = T - 1 - top.indexOf(mx);
      s.push({
        k: "att",
        b,
        ms: b ? 2000 : 2800,
        title: [`Blok ${b + 1}: attention`, `Block ${b + 1}: attention`],
        text: [
          `Candle terakhir menimbang semua candle. Garis tebal berarti lebih diperhatikan. Paling besar ${pc(mx)} ke candle ${ago} jam sebelumnya.`,
          `The last candle weighs every candle. Thicker lines get more attention. Largest ${pc(mx)} to the candle ${ago} hours earlier.`,
        ],
      });
      s.push({
        k: "ff",
        b,
        ms: b ? 1400 : 2000,
        title: [`Blok ${b + 1}: feedforward`, `Block ${b + 1}: feedforward`],
        text: [
          `${bl.ff.length} neuron; yang hasilnya negatif dimatikan (ReLU): ${bl.ff.filter((v) => v <= 0).length} gelap.`,
          `${bl.ff.length} neurons; negative results are switched off (ReLU): ${bl.ff.filter((v) => v <= 0).length} dark.`,
        ],
      });
    });
  }
  const gn = e.nets.gru;
  if (gn)
    s.push({
      k: "gru",
      ms: 6400,
      title: ["GRU: baca berurutan", "GRU: reads in order"],
      text: [
        `Candle dibaca satu per satu, memori ${gn.memory[0]?.length ?? 0} neuron dibawa ke candle berikutnya. Dua gerbang mengatur berapa banyak ingatan lama dipertahankan dan dipakai.`,
        `Candles are read one by one; a ${gn.memory[0]?.length ?? 0}-neuron memory moves to the next candle. Two gates set how much old memory is kept and used.`,
      ],
    });
  else
    s.push({
      k: "gru",
      ms: 1800,
      title: ["GRU: menunggu latihan", "GRU: waiting for training"],
      text: [
        "Model aktif belum memakai GRU, jadi bagian ini tidak ikut memutuskan.",
        "The active model does not use the GRU yet, so this part does not take part in the decision.",
      ],
    });
  const n = Object.values(e.members).reduce((a, m) => a + m.length, 0);
  s.push({
    k: "members",
    ms: 2600,
    title: [`${n} model memberi pendapat`, `${n} models give their view`],
    text: [
      "Tiap model yang dilatih terpisah memberi peluang SKIP, BUY dan SELL, lalu dirata-rata per otak.",
      "Each separately trained model gives SKIP, BUY and SELL probabilities, averaged per brain.",
    ],
  });
  s.push(
    e.parts
      ? {
          k: "judge",
          ms: 4200,
          title: ["Hakim menimbang", "Judge weighs"],
          text: [
            `Masukan hakim: pendapat kedua otak, pasar, jadwal dan hasil berita yang sudah terbit, dan rekam jejak. Hasilnya SKIP ${pc(e.parts.judge[0])}, BUY ${pc(e.parts.judge[1])}, SELL ${pc(e.parts.judge[2])}.`,
            `Judge inputs: both brains, market, news schedule and results already published, and track record. Result SKIP ${pc(e.parts.judge[0])}, BUY ${pc(e.parts.judge[1])}, SELL ${pc(e.parts.judge[2])}.`,
          ],
        }
      : {
          k: "judge",
          ms: 1800,
          title: ["Hakim: menunggu latihan", "Judge: waiting for training"],
          text: [
            "Model aktif belum punya hakim; peluang 5 model langsung dirata-rata.",
            "The active model has no judge yet; the 5 models' probabilities are averaged directly.",
          ],
        },
  );
  const p = e.probabilities;
  s.push({
    k: "out",
    ms: 4600,
    title: [`Keputusan: ${e.action}`, `Decision: ${e.action}`],
    text:
      e.action === "SKIP"
        ? [
            `BUY ${pc(p.BUY)} dan SELL ${pc(p.SELL)}: tidak ada yang minimal ${pc(e.threshold)} dan lebih besar dari SKIP ${pc(p.SKIP)}, jadi tidak masuk.`,
            `BUY ${pc(p.BUY)} and SELL ${pc(p.SELL)}: neither is at least ${pc(e.threshold)} and above SKIP ${pc(p.SKIP)}, so no entry.`,
          ]
        : [
            `${e.action} ${pc(p[e.action])}: minimal ${pc(e.threshold)} dan lebih besar dari SKIP. Order tetap lewat batas risiko dan SL/TP aplikasi.`,
            `${e.action} ${pc(p[e.action])}: at least ${pc(e.threshold)} and above SKIP. Orders still pass the app's risk limits and SL/TP.`,
          ],
  });
  return s;
}

function Dots({
  v,
  y,
  r,
  color,
  a,
  x0 = 40,
  x1 = 680,
}: {
  v: number[];
  y: number;
  r: number;
  color: string;
  a: number;
  x0?: number;
  x1?: number;
}) {
  const step = v.length > 1 ? (x1 - x0) / (v.length - 1) : 0;
  return (
    <g>
      {v.map((_, i) => (
        <circle
          key={i}
          cx={x0 + i * step}
          cy={y}
          r={r}
          fill={color}
          stroke={color}
          strokeOpacity={0.5}
          fillOpacity={0.08 + 0.92 * level(v, i) * a}
        />
      ))}
    </g>
  );
}

export function BrainAnimation({ en }: { en: boolean }) {
  const t = (x: string, y: string) => tr(en, x, y);
  const [e, setE] = useState<Explain | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pi, setPi] = useState(0);
  const [u, setU] = useState(0);
  const [play, setPlay] = useState(
    () =>
      typeof window === "undefined" ||
      !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
  );
  const load = () =>
    fetch("/api/llm/explain", { credentials: "same-origin" })
      .then((r) => r.json())
      .then((x: Explain) => {
        if (x.error || !Array.isArray(x.candles)) {
          setErr(x.error ?? "UNAVAILABLE");
          return;
        }
        setErr(null);
        setE(x);
        setPi(0);
        setU(0);
      })
      .catch(() => setErr("OFFLINE"));
  useEffect(() => {
    void load();
  }, []);
  const ph = useMemo(() => (e ? steps(e) : []), [e]);
  const tick = useRef({ last: 0, t: 0 });
  useEffect(() => {
    if (!play || !ph.length) return;
    let id = 0;
    const frame = (n: number) => {
      const s = tick.current;
      const d = s.last ? Math.min(60, n - s.last) : 0;
      s.last = n;
      s.t += d;
      const ms = ph[pi]?.ms ?? 2000;
      if (s.t >= ms) {
        s.t = 0;
        setPi((p) => (p + 1) % ph.length);
        setU(0);
      } else setU(Math.min(1, (s.t / ms) * 1.25));
      id = requestAnimationFrame(frame);
    };
    tick.current.last = 0;
    id = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(id);
  }, [play, ph, pi]);
  if (err || !e)
    return (
      <div className="arch-anim">
        <h4>
          {t(
            "Cara Mermaid bekerja (data asli)",
            "How Mermaid works (real data)",
          )}
        </h4>
        {err ? (
          <EmptyState
            title={t("Animasi belum bisa dimuat", "Animation cannot load yet")}
            detail={
              err === "OFFLINE"
                ? t(
                    "Mermaid serve tidak berjalan. Animasi muncul setelah HTA berjalan dengan serve aktif.",
                    "Mermaid serve is not running. The animation appears once HTA runs with serve on.",
                  )
                : err === "NOT_FOUND" || err === "404"
                  ? t(
                      "Serve yang berjalan masih versi lama. Nyalakan ulang HTA supaya animasi memakai data asli.",
                      "The running serve is an older version. Restart HTA so the animation uses real data.",
                    )
                  : t(`Serve menjawab: ${err}`, `Serve replied: ${err}`)
            }
          />
        ) : (
          <p className="muted">{t("Memuat…", "Loading…")}</p>
        )}
      </div>
    );
  return (
    <AnimationView
      e={e}
      ph={ph}
      pi={pi}
      u={u}
      en={en}
      controls={
        <div className="arch-controls">
          <button type="button" onClick={() => setPlay((p) => !p)}>
            {play ? t("Jeda", "Pause") : t("Putar", "Play")}
          </button>
          <button
            type="button"
            onClick={() => {
              setPlay(false);
              setPi((p) => (p + 1) % ph.length);
              setU(1);
            }}
          >
            {t("Langkah ▸", "Step ▸")}
          </button>
          <button type="button" onClick={() => void load()}>
            {t("Muat data terbaru", "Load latest data")}
          </button>
        </div>
      }
    />
  );
}

/** One frame of the animation: step pi at progress u (0..1). Pure, for tests. */
export function AnimationView({
  e,
  ph,
  pi,
  u,
  en,
  controls,
}: {
  e: Explain;
  ph: Step[];
  pi: number;
  u: number;
  en: boolean;
  controls?: React.ReactNode;
}) {
  const t = (x: string, y: string) => tr(en, x, y);
  const st = ph[pi];
  const at = (k: string, b?: number) => {
    const i = ph.findIndex((p) => p.k === k && (b === undefined || p.b === b));
    return i < 0 ? 0 : pi > i ? 1 : pi === i ? u : 0;
  };
  const T = e.candles.length;
  const lo = Math.min(...e.candles.map((c) => c[3]));
  const hi = Math.max(...e.candles.map((c) => c[2]));
  const cx = (i: number) => 40 + i * (640 / Math.max(1, T - 1));
  const cy = (v: number) => 130 - ((v - lo) / Math.max(1e-9, hi - lo)) * 70;
  const tn = e.nets.transformer;
  const gn = e.nets.gru;
  const blk =
    st.b ?? (pi > ph.findIndex((p) => p.k === "ff" && p.b === 3) ? 3 : 0);
  const att = tn?.blocks[blk]?.attention ?? [];
  const attMax = Math.max(1e-9, ...att.slice(0, -1));
  const showAtt = st.k === "att";
  const gruA = at("gru");
  const gStep = Math.min(T - 1, Math.floor(gruA * T));
  const mem = gn?.memory[gStep] ?? [];
  const members = Object.entries(e.members).flatMap(([b, ms]) =>
    ms.map((p, i) => ({ b, i, p })),
  );
  const final = [
    e.probabilities.SKIP,
    e.probabilities.BUY,
    e.probabilities.SELL,
  ];
  const outA = at("out");
  const grey = (on: boolean) => (on ? 1 : 0.35);
  return (
    <div className="arch-anim">
      <h4>
        {t("Cara Mermaid bekerja (data asli)", "How Mermaid works (real data)")}
      </h4>
      <div className="arch-cap" aria-live="polite">
        <strong>{t(...st.title)}</strong>
        <span>{t(...st.text)}</span>
      </div>
      <svg
        viewBox={`0 0 ${W} 580`}
        role="img"
        aria-label={t(
          "Animasi aliran data Mermaid dengan nilai neuron asli model aktif",
          "Animation of Mermaid's data flow with the active model's real neuron values",
        )}
      >
        {/* attention arcs from the last candle */}
        {showAtt &&
          att.slice(0, -1).map((w, i) => {
            const a = cx(i),
              b = cx(T - 1),
              h = 8 + (b - a) * 0.08,
              rel = w / attMax;
            return (
              <path
                key={i}
                d={`M${a} 56 Q${(a + b) / 2} ${56 - h} ${b} 56`}
                fill="none"
                stroke="var(--warning)"
                strokeWidth={0.5 + 3.5 * rel}
                opacity={u * (0.08 + 0.9 * rel)}
              />
            );
          })}
        {/* candles */}
        {e.candles.map((c, i) => {
          const up = c[4] >= c[1];
          const k = up ? "var(--success)" : "var(--danger)";
          const lit = showAtt
            ? 0.3 + 0.7 * Math.min(1, (att[i] ?? 0) / attMax)
            : at("in") * T > i
              ? 1
              : 0.2;
          const read = st.k === "gru" && gn ? (i <= gStep ? 1 : 0.25) : lit;
          return (
            <g key={i} opacity={read}>
              <line
                x1={cx(i)}
                x2={cx(i)}
                y1={cy(c[2])}
                y2={cy(c[3])}
                stroke={k}
                strokeWidth={1}
              />
              <rect
                x={cx(i) - 3}
                width={6}
                y={cy(Math.max(c[1], c[4]))}
                height={Math.max(1.5, Math.abs(cy(c[1]) - cy(c[4])))}
                fill={k}
              />
            </g>
          );
        })}
        {/* guard */}
        <g opacity={grey(!!e.parts)}>
          <rect
            x={20}
            y={146}
            width={680}
            height={40}
            rx={8}
            fill="none"
            stroke="var(--success)"
            strokeOpacity={0.5}
          />
          <text x={30} y={170} className="arch-t">
            {e.parts
              ? t("Penjaga", "Guard")
              : t("Penjaga: menunggu latihan", "Guard: waiting for training")}
          </text>
          {e.parts && (
            <>
              <Dots
                v={e.parts.guard.code}
                y={166}
                r={5}
                color="var(--success)"
                a={at("guard")}
                x0={160}
                x1={300}
              />
              <rect
                x={340}
                y={160}
                width={300}
                height={10}
                rx={4}
                fill="var(--surface-3)"
              />
              <rect
                x={340}
                y={160}
                width={
                  300 *
                  Math.min(
                    1,
                    (e.parts.guard.error / (e.parts.guard.limit * 2)) *
                      at("guard"),
                  )
                }
                height={10}
                rx={4}
                fill={
                  e.parts.guard.unknown ? "var(--danger)" : "var(--success)"
                }
              />
              <line x1={490} x2={490} y1={154} y2={176} stroke="var(--text)" />
              <text x={494} y={184} className="arch-s">
                {t("batas", "limit")}
              </text>
            </>
          )}
        </g>
        {/* transformer */}
        <g opacity={grey(!!tn)}>
          <text x={20} y={206} className="arch-t">
            {tn
              ? t("Transformer (model 1 dari 5)", "Transformer (model 1 of 5)")
              : t("Transformer: tidak dipakai", "Transformer: not used")}
          </text>
          {tn && (
            <>
              <Dots
                v={tn.embedding}
                y={222}
                r={3.4}
                color="var(--accent)"
                a={at("emb")}
              />
              <Dots
                v={tn.blocks[blk].ff}
                y={246}
                r={2.4}
                color="var(--accent)"
                a={
                  st.k === "ff"
                    ? u
                    : pi > ph.findIndex((p) => p.k === "ff" && p.b === blk)
                      ? 1
                      : 0
                }
              />
              <Dots
                v={tn.blocks[blk].out}
                y={270}
                r={3.4}
                color="var(--accent)"
                a={
                  st.k === "ff"
                    ? u
                    : pi > ph.findIndex((p) => p.k === "ff" && p.b === blk)
                      ? 1
                      : 0
                }
              />
              {tn.blocks.map((_, b) => (
                <g
                  key={b}
                  opacity={
                    blk === b && (st.k === "att" || st.k === "ff") ? 1 : 0.4
                  }
                >
                  <rect
                    x={480 + b * 52}
                    y={280}
                    width={46}
                    height={16}
                    rx={5}
                    fill="none"
                    stroke="var(--accent)"
                  />
                  <text
                    x={503 + b * 52}
                    y={292}
                    textAnchor="middle"
                    className="arch-s"
                  >
                    {t("Blok", "Block")} {b + 1}
                  </text>
                </g>
              ))}
            </>
          )}
        </g>
        {/* GRU */}
        <g opacity={grey(!!gn)}>
          <text x={20} y={318} className="arch-t">
            {gn
              ? t(
                  `GRU (model 1 dari 5), candle ${gStep + 1} dari ${T}`,
                  `GRU (model 1 of 5), candle ${gStep + 1} of ${T}`,
                )
              : t("GRU: menunggu latihan", "GRU: waiting for training")}
          </text>
          {gn && (
            <>
              <Dots
                v={mem}
                y={334}
                r={3}
                color="var(--info)"
                a={gruA > 0 ? 1 : 0}
              />
              {(["keep", "reuse"] as const).map((g, q) => (
                <g key={g}>
                  <text x={40} y={356 + q * 14} className="arch-s">
                    {q
                      ? t("pakai memori lama", "use old memory")
                      : t("pertahankan memori", "keep memory")}
                  </text>
                  <rect
                    x={200}
                    y={348 + q * 14}
                    width={200}
                    height={8}
                    rx={4}
                    fill="var(--surface-3)"
                  />
                  <rect
                    x={200}
                    y={348 + q * 14}
                    width={200 * (gn[g][gStep] ?? 0) * (gruA > 0 ? 1 : 0)}
                    height={8}
                    rx={4}
                    fill={q ? "var(--warning)" : "var(--info)"}
                  />
                </g>
              ))}
            </>
          )}
        </g>
        {/* members */}
        <g>
          {members.map((m, j) => {
            const k = m.p.indexOf(Math.max(...m.p));
            const on = at("members") * members.length > j;
            return (
              <g key={j} opacity={on ? 1 : 0.15}>
                <rect
                  x={30 + j * 66}
                  y={388}
                  width={60}
                  height={38}
                  rx={6}
                  fill="none"
                  stroke={CC[k]}
                />
                <text
                  x={60 + j * 66}
                  y={402}
                  textAnchor="middle"
                  className="arch-s"
                >
                  {m.b === "gru" ? "GRU" : "Trans"} {m.i + 1}
                </text>
                <text
                  x={60 + j * 66}
                  y={418}
                  textAnchor="middle"
                  className="arch-t"
                >
                  {CL[k]}
                </text>
              </g>
            );
          })}
        </g>
        {/* judge */}
        <g opacity={grey(!!e.parts)}>
          <rect
            x={20}
            y={436}
            width={680}
            height={50}
            rx={8}
            fill="none"
            stroke="#a78bfa"
            strokeOpacity={0.6}
          />
          <text x={30} y={456} className="arch-t">
            {e.parts
              ? t("Hakim (1 dari 5)", "Judge (1 of 5)")
              : t("Hakim: menunggu latihan", "Judge: waiting for training")}
          </text>
          {e.parts && (
            <>
              <Dots
                v={e.parts.judge_inputs.hidden[0] ?? []}
                y={452}
                r={3}
                color="#a78bfa"
                a={at("judge")}
                x0={200}
                x1={680}
              />
              <Dots
                v={e.parts.judge_inputs.hidden[1] ?? []}
                y={474}
                r={3.4}
                color="#a78bfa"
                a={Math.max(0, at("judge") * 2 - 1)}
                x0={300}
                x1={580}
              />
            </>
          )}
        </g>
        {/* 45% rule */}
        <text x={20} y={508} className="arch-t">
          {t("Aturan masuk 45%", "45% entry rule")}
        </text>
        <line
          x1={120 + 180 * e.threshold}
          x2={120 + 180 * e.threshold}
          y1={512}
          y2={570}
          stroke="var(--text)"
          strokeDasharray="3 3"
        />
        {CL.map((c, k) => (
          <g key={c}>
            <text x={30} y={528 + k * 18} className="arch-s">
              {c}
            </text>
            <rect
              x={120}
              y={519 + k * 18}
              width={180}
              height={10}
              rx={4}
              fill="var(--surface-3)"
            />
            <rect
              x={120}
              y={519 + k * 18}
              width={180 * final[k] * outA}
              height={10}
              rx={4}
              fill={CC[k]}
            />
            <text x={310} y={528 + k * 18} className="arch-s">
              {outA ? pc(final[k]) : "–"}
            </text>
          </g>
        ))}
        {outA > 0.9 && (
          <text
            x={420}
            y={548}
            className="arch-big"
            fill={CC[CL.indexOf(e.action)]}
          >
            {e.action}
          </text>
        )}
      </svg>
      {controls}
      <p className="arch-note">
        {t(
          `Data asli model aktif ${e.model}${e.eligible ? "" : " (belum lolos uji)"}: candle, nilai neuron dan peluang dihitung ulang dari candle H1 terakhir yang sudah tutup. Yang digambar: semua ${T} candle, semua neuron model pertama tiap otak. Rekaman ini hanya untuk tampilan dan tidak dipakai untuk keputusan.`,
          `Real data of active model ${e.model}${e.eligible ? "" : " (not passed yet)"}: candles, neuron values and probabilities recomputed from the last closed H1 candle. Drawn: all ${T} candles, every neuron of each brain's first model. This recording is for display only and is not used for decisions.`,
        )}
      </p>
    </div>
  );
}
