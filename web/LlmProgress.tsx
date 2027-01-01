import type { llmLearn, llmLessons } from "../src/llm.js";
import React from "react";
import {
  Section,
  StatusBadge,
  MetricCard,
  EmptyState,
  DataTable,
} from "./ui.js";
import { tr, utcTime, localTime, archName } from "./utils.js";

// Large Language Mermaid learning progress. Read-only views of the runner
// status, per-version results, shadow predictions and gate distance.
export type Activity = null | {
  state?: string;
  detail?: string;
  progress?: number | null;
  started?: number | null;
  alive?: boolean;
  heartbeat?: number;
  nextTraining?: number;
  newBars?: number;
  minNewBars?: number;
  retrainHours?: number;
  autoTrain?: boolean;
  waitReason?: string;
  lastTraining?: null | {
    model: string;
    finished: number;
    eligible: boolean;
    reason: string;
    activated?: boolean;
    active?: string;
  };
  lastError?: null | { at: number; message: string };
};
export type Readiness = null | {
  eligible: boolean;
  checks: {
    key: string;
    value: number | null;
    target: number | null;
    ok: boolean;
  }[];
  decisions: number;
  extraDecisions: number | null;
  weeks: number | null;
};
export type Version = {
  id: string;
  created: number;
  h1: number | null;
  decisions: number | null;
  wfWins: number | null;
  wfTrades: number | null;
  holdoutPF: number | null;
  holdoutTrades: number | null;
  holdoutPrecision: number | null;
  randomPrecision: number | null;
  valLoss: number | null;
  eligible: boolean;
  arch?: string;
  activated?: boolean;
};
export type Shadow = {
  logged: number;
  resolved: number;
  pending: number;
  accuracy: number | null;
  trades: number;
  precision: number | null;
  randomPrecision: number | null;
  pf: number | null;
  pips: number;
  recent: {
    model: string;
    decisionTime: number;
    action: string;
    probabilities: Record<string, number>;
    outcome: null | {
      status: string;
      label?: string;
      correct?: boolean;
      pips?: number | null;
    };
  }[];
};

const n2 = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : Number.isFinite(v) ? v.toFixed(2) : "∞";
const pct = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : (v * 100).toFixed(0) + "%";

export function ActivityPanel({ a, en }: { a: Activity; en: boolean }) {
  const t = (x: string, y: string) => tr(en, x, y);
  if (!a || !a.alive)
    return (
      <Section
        title={t("Mermaid sedang apa sekarang?", "What is Mermaid doing now?")}
      >
        <EmptyState
          title={t("Mermaid tidak sedang berjalan", "Mermaid is not running")}
          detail={t(
            "Jalankan .venv-mermaid\\Scripts\\python.exe -m mermaid_py serve --source history lalu biarkan jendelanya terbuka. Ia akan memprediksi, menilai hasil dan berlatih ulang sendiri.",
            "Run .venv-mermaid\\Scripts\\python.exe -m mermaid_py serve --source history and keep the window open. It predicts, scores outcomes and retrains on its own.",
          )}
        />
        {a?.lastTraining && (
          <p className="muted small">
            {t("Latihan terakhir: ", "Last training: ")}
            {a.lastTraining.model} · {utcTime(a.lastTraining.finished)}
          </p>
        )}
      </Section>
    );
  const names: Record<
    string,
    [string, string, "info" | "success" | "danger" | "neutral"]
  > = {
    training: ["Sedang berlatih", "Training", "info"],
    predicting: ["Sedang memprediksi", "Predicting", "info"],
    idle: ["Menunggu candle baru", "Waiting for a new candle", "success"],
    error: ["Error, akan dicoba lagi", "Error, will retry", "danger"],
    starting: ["Memulai", "Starting", "neutral"],
  };
  const [idL, enL, tone] = names[a.state ?? ""] ?? [
    a.state ?? "—",
    a.state ?? "—",
    "neutral",
  ];
  return (
    <Section
      title={t("Mermaid sedang apa sekarang?", "What is Mermaid doing now?")}
      subtitle={t(
        "Diperbarui setiap menit oleh proses serve.",
        "Updated every minute by the serve process.",
      )}
      action={<StatusBadge tone={tone}>{en ? enL : idL}</StatusBadge>}
    >
      <p>{a.detail}</p>
      {a.state === "training" && a.progress != null && (
        <div className="llm-prob">
          <span>{pct(a.progress)}</span>
          <div className="llm-bar">
            <div
              className="llm-fill llm-buy"
              style={{ width: (a.progress * 100).toFixed(1) + "%" }}
            />
          </div>
          <span className="muted small">
            {a.started ? utcTime(a.started).slice(11, 16) : ""}
          </span>
        </div>
      )}
      <div className="metric-grid">
        <MetricCard
          label={t("Latihan terakhir", "Last training")}
          value={a.lastTraining ? a.lastTraining.model : "—"}
          sub={
            !a.lastTraining
              ? undefined
              : a.lastTraining.activated === false
                ? utcTime(a.lastTraining.finished) +
                  t(
                    ` · tidak lolos syarat, tidak dipasang. Model aktif tetap ${a.lastTraining.active ?? "—"}`,
                    ` · failed the gate, not installed. Active model stays ${a.lastTraining.active ?? "—"}`,
                  )
                : utcTime(a.lastTraining.finished)
          }
        />
        <MetricCard
          label={t("Latihan ulang berikutnya", "Next retraining")}
          value={
            !a.autoTrain
              ? t("Mati", "Off")
              : a.nextTraining
                ? utcTime(a.nextTraining).slice(0, 16)
                : "—"
          }
          sub={t(
            `paling cepat; butuh ${a.minNewBars ?? 24} candle H1 baru (sekarang ${a.newBars ?? 0})`,
            `earliest; needs ${a.minNewBars ?? 24} new H1 candles (now ${a.newBars ?? 0})`,
          )}
        />
      </div>
      {a.waitReason && a.state === "idle" && (
        <p className="muted small">
          {t("Belum berlatih ulang karena ", "Not retraining yet: ")}
          {a.waitReason}
        </p>
      )}
      {a.lastError && (
        <p className="banner banner-warning">
          {utcTime(a.lastError.at)} · {a.lastError.message.split("\n").at(-2)}
        </p>
      )}
    </Section>
  );
}

const checkText: Record<string, [string, string]> = {
  wfPF: [
    "Lipatan walk-forward dengan PF > 1",
    "Walk-forward folds with PF > 1",
  ],
  holdoutPF: ["PF holdout di atas 1", "Holdout PF above 1"],
  wfTrades: ["Jumlah trade walk-forward", "Walk-forward trades"],
  holdoutTrades: ["Jumlah trade holdout", "Holdout trades"],
  wfPrecision: [
    "Lipatan dengan presisi di atas arah acak",
    "Folds with precision above random",
  ],
  holdoutPrecision: [
    "Presisi holdout di atas arah acak",
    "Holdout precision above random",
  ],
};

export function ReadinessPanel({ r, en }: { r: Readiness; en: boolean }) {
  const t = (x: string, y: string) => tr(en, x, y);
  if (!r) return null;
  const done = r.checks.filter((c) => c.ok).length;
  const fmt = (
    c: Readiness extends null
      ? never
      : NonNullable<Readiness>["checks"][number],
  ) =>
    c.key === "holdoutPF"
      ? `${n2(c.value)} / > 1`
      : c.key === "holdoutPrecision"
        ? `${pct(c.value)} / > ${pct(c.target)}`
        : c.key === "wfPF" || c.key === "wfPrecision"
          ? tr(
              en,
              `${c.value ?? 0} dari 4 (perlu ${c.target})`,
              `${c.value ?? 0} of 4 (need ${c.target})`,
            )
          : `${c.value ?? "—"} / ${c.target ?? "—"}`;
  return (
    <Section
      title={t("Kapan Mermaid siap?", "When will Mermaid be ready?")}
      subtitle={t(
        `${done} dari ${r.checks.length} syarat terpenuhi pada model saat ini.`,
        `${done} of ${r.checks.length} conditions met by the current model.`,
      )}
      action={
        <StatusBadge tone={r.eligible ? "success" : "warning"}>
          {r.eligible
            ? t("Siap (lolos uji)", "Ready (passed)")
            : t("Belum siap", "Not ready")}
        </StatusBadge>
      }
    >
      <ul className="llm-checks">
        {r.checks.map((c) => (
          <li key={c.key} className={c.ok ? "ok" : "no"}>
            <span>{c.ok ? "✓" : "✗"}</span>{" "}
            {en ? checkText[c.key]?.[1] : checkText[c.key]?.[0]}{" "}
            <strong>{fmt(c)}</strong>
          </li>
        ))}
      </ul>
      <p>
        {r.weeks === null
          ? t(
              "Perkiraan waktu belum bisa dihitung: model belum menghasilkan trade di semua periode uji.",
              "No time estimate yet: the model produced no trades in some test period.",
            )
          : r.extraDecisions === 0
            ? t(
                "Data sudah cukup untuk syarat jumlah trade.",
                "There is already enough data for the trade-count conditions.",
              )
            : t(
                `Syarat jumlah trade: dengan laju sinyal sekarang dibutuhkan sekitar ${r.extraDecisions} candle H1 lagi, ± ${r.weeks} minggu pasar (paling cepat).`,
                `Trade-count conditions: at today's signal rate about ${r.extraDecisions} more H1 candles, ± ${r.weeks} market weeks (at best).`,
              )}{" "}
        {t(
          "Syarat profit factor tidak bisa diramal: itu tergantung apakah pasar memang punya pola yang bisa dipelajari. Pantau tren PF holdout di tabel versi di bawah; bila terus naik mendekati 1, Mermaid sedang membaik.",
          "The profit-factor conditions cannot be forecast: they depend on whether the market has a learnable pattern. Watch the holdout PF trend in the version table below; rising towards 1 means Mermaid is improving.",
        )}
      </p>
    </Section>
  );
}

export function VersionsPanel({ v, en }: { v: Version[]; en: boolean }) {
  const t = (x: string, y: string) => tr(en, x, y);
  if (!v.length) return null;
  return (
    <Section
      title={t("Progres belajar per versi", "Learning progress by version")}
      subtitle={t(
        "Setiap latihan ulang membuat versi baru. Bandingkan baris dari atas (terbaru) ke bawah.",
        "Each retraining creates a version. Compare rows from top (newest) down.",
      )}
    >
      <DataTable
        headers={[
          t("Versi", "Version"),
          t("Otak", "Brain"),
          t("Dilatih", "Trained"),
          t("Data H1", "H1 data"),
          t("Loss validasi", "Validation loss"),
          "WF PF > 1",
          "PF holdout",
          t("Trade holdout", "Holdout trades"),
          t("Presisi / acak", "Precision / random"),
          t("Status", "Status"),
        ]}
        rows={[...v]
          .reverse()
          .map((x) => [
            x.id,
            archName(x.arch, en),
            utcTime(x.created).slice(0, 16),
            x.h1 ?? "—",
            x.valLoss === null ? "—" : x.valLoss.toFixed(3),
            `${x.wfWins ?? "—"}/4`,
            n2(x.holdoutPF),
            x.holdoutTrades ?? "—",
            `${pct(x.holdoutPrecision)} / ${pct(x.randomPrecision)}`,
            (x.eligible ? t("Lolos", "Passed") : t("Belum", "Not yet")) +
              (x.activated === false
                ? t(" · tidak dipasang", " · not installed")
                : ""),
          ])}
      />
    </Section>
  );
}

export function ShadowPanel({ s, en }: { s: Shadow | undefined; en: boolean }) {
  const t = (x: string, y: string) => tr(en, x, y);
  if (!s) return null;
  return (
    <Section
      title={t(
        "Tebakan shadow vs hasil nyata",
        "Shadow guesses vs real outcome",
      )}
      subtitle={t(
        "Setiap candle H1 baru (setelah data latih) ditebak, lalu dinilai saat trade 6 candle-nya selesai. Ini bukti di luar data latih.",
        "Every new H1 candle after the training data is predicted, then scored when its six-candle trade ends. This is out-of-sample evidence.",
      )}
    >
      {s.logged === 0 ? (
        <EmptyState
          title={t("Belum ada tebakan tercatat", "No guesses logged yet")}
          detail={t(
            "Tebakan pertama muncul setelah serve berjalan dan candle H1 baru tutup (pasar buka).",
            "The first guess appears once serve runs and a new H1 candle closes (market open).",
          )}
        />
      ) : (
        <>
          <div className="metric-grid">
            <MetricCard
              label={t("Tebakan", "Guesses")}
              value={s.logged}
              sub={t(
                `${s.resolved} dinilai · ${s.pending} menunggu`,
                `${s.resolved} scored · ${s.pending} pending`,
              )}
            />
            <MetricCard
              label={t("Tebakan kelas benar", "Correct class")}
              value={pct(s.accuracy)}
              sub="BUY / SELL / SKIP"
            />
            <MetricCard
              label={t("Trade shadow", "Shadow trades")}
              value={s.trades}
              sub={`${t("presisi", "precision")} ${pct(s.precision)} · ${t("acak", "random")} ${pct(s.randomPrecision)}`}
            />
            <MetricCard
              label="PF shadow"
              value={n2(s.pf)}
              sub={`${s.pips.toFixed(1)} pip`}
              tone={
                s.pf !== null && s.trades >= 30
                  ? s.pf > 1
                    ? "success"
                    : "danger"
                  : undefined
              }
            />
          </div>
          {s.trades < 30 && (
            <p className="muted small">
              {t(
                `Baru ${s.trades} trade shadow; angka di atas belum bermakna sebelum sekitar 30 trade.`,
                `Only ${s.trades} shadow trades; the figures are not meaningful before about 30 trades.`,
              )}
            </p>
          )}
          <DataTable
            headers={[
              t("Candle tutup", "Candle closed"),
              t("Tebakan", "Guess"),
              "BUY / SELL / SKIP",
              t("Hasil nyata", "Actual"),
              "Pip",
            ]}
            rows={s.recent.map((p) => [
              utcTime(p.decisionTime).slice(0, 16),
              p.action,
              ["BUY", "SELL", "SKIP"]
                .map((k) => pct(p.probabilities[k]))
                .join(" / "),
              !p.outcome
                ? t("menunggu 6 candle", "waiting 6 candles")
                : p.outcome.status !== "done"
                  ? t("jeda sesi, tidak dinilai", "session gap, not scored")
                  : `${p.outcome.label} ${p.outcome.correct ? "✓" : "✗"}`,
              p.outcome?.pips == null ? "—" : p.outcome.pips.toFixed(1),
            ])}
          />
        </>
      )}
    </Section>
  );
}

export type Lessons = ReturnType<typeof llmLessons>;
export type Learn = ReturnType<typeof llmLearn>;

// Starts one full training round. Shadow only: a new version never gets order
// authority from here.
export function LearnPanel({
  l,
  en,
  reload,
}: {
  l: Learn;
  en: boolean;
  reload: () => void;
}) {
  const t = (x: string, y: string) => tr(en, x, y);
  const [note, setNote] = React.useState<"" | "sent" | "busy" | "failed">("");
  const busy = !!l && l.state !== "done" && l.state !== "error";
  async function start() {
    setNote("sent");
    try {
      const res = await fetch("/api/llm/learn", { method: "POST" });
      setNote(res.ok ? "" : res.status === 409 ? "busy" : "failed");
    } catch {
      setNote("failed");
    }
    reload();
  }
  return (
    <Section
      title={t("Latih Mermaid sekarang", "Train Mermaid now")}
      subtitle={t(
        "Satu putaran lengkap: semua histori harga, sinyal backtest strategi A, dan jadwal berita. Hanya bayangan, tidak memengaruhi order.",
        "One full round: all price history, strategy A backtest signals and the news schedule. Shadow only, no effect on orders.",
      )}
      className="llm-learn"
    >
      <div className="inline-actions">
        <button
          type="button"
          className="primary"
          disabled={busy || note === "sent"}
          onClick={() => void start()}
        >
          {busy
            ? t("Sedang berlatih…", "Training…")
            : t("Mulai latihan", "Start training")}
        </button>
        <span className="muted small">
          {t(
            "Bisa makan waktu beberapa jam. Demo tetap berjalan, laptop akan lebih sibuk.",
            "This can take hours. The demo keeps running, the laptop will be busier.",
          )}
        </span>
      </div>
      {busy && (
        <div role="status">
          <p>
            {l.detail || t("Memulai", "Starting")} ·{" "}
            {Math.floor((l.progress ?? 0) * 100)}%
          </p>
          <progress
            max={1}
            value={l.progress ?? 0}
            aria-label={t("Kemajuan latihan", "Training progress")}
          />
        </div>
      )}
      {l?.state === "done" && (
        <p>
          {t("Latihan terakhir selesai: ", "Last round finished: ")}
          {localTime(l.heartbeat)}
        </p>
      )}
      {l?.state === "error" && (
        <p className="warn">
          {l.detail === "INTERRUPTED"
            ? t(
                "Latihan berhenti sebelum selesai. Tekan tombol untuk mengulang.",
                "Training stopped early. Press the button to run it again.",
              )
            : t("Latihan gagal: ", "Training failed: ") + l.detail}
        </p>
      )}
      {note === "busy" && (
        <p className="warn">
          {t(
            "Mermaid sudah sedang berlatih. Tunggu sampai selesai.",
            "Mermaid is already training. Wait until it finishes.",
          )}
        </p>
      )}
      {note === "failed" && (
        <p className="warn">
          {t("Latihan gagal dimulai.", "Training did not start.")}
        </p>
      )}
    </Section>
  );
}

function lessonName(x: { group: string; key: string }, en: boolean) {
  if (x.group === "side") return tr(en, "Arah ", "Side ") + x.key;
  if (x.group === "spread") return `Spread ${x.key} pip`;
  if (x.group === "news")
    return x.key === "near"
      ? tr(en, "±30 menit dari berita besar", "±30 min of big news")
      : tr(en, "Jauh dari berita besar", "Away from big news");
  const rooms: Record<string, [string, string]> = {
    under50: [
      "Ruang ke TP kurang dari setengah kebutuhan",
      "Room to TP under half of what is needed",
    ],
    under100: [
      "Ruang ke TP setengah sampai hampir cukup",
      "Room to TP from half to nearly enough",
    ],
    enough: ["Ruang ke TP cukup", "Enough room to TP"],
    open: [
      "Sudah menembus support/resistance H1",
      "Already beyond H1 support/resistance",
    ],
  };
  return rooms[x.key]?.[en ? 1 : 0] ?? x.key;
}

export function LessonsPanel({ l, en }: { l: Lessons; en: boolean }) {
  const t = (x: string, y: string) => tr(en, x, y);
  const title = t(
    "Pelajaran dari backtest strategi A",
    "Lessons from the strategy A backtest",
  );
  if (!l)
    return (
      <Section title={title}>
        <EmptyState
          title={t("Belum ada pelajaran", "No lessons yet")}
          detail={t(
            "Jalankan backtest di Laporan, Backtesting. Mermaid mempelajari hasilnya sendiri saat proses serve berjalan.",
            "Run the backtest in Reports, Backtesting. Mermaid studies the result by itself while serve is running.",
          )}
        />
      </Section>
    );
  return (
    <Section
      title={title}
      subtitle={t(
        "Mermaid belajar sinyal strategi A mana yang layak diambil dan mana yang sebaiknya dilewati. Hanya bayangan, tidak memengaruhi order.",
        "Mermaid learns which strategy A signals are worth taking and which to skip. Shadow only, no effect on orders.",
      )}
      action={
        <StatusBadge tone={l.gate.eligible ? "success" : "warning"}>
          {l.gate.eligible
            ? t("Lolos ujian (tetap bayangan)", "Passed (still shadow)")
            : t("Belum lolos ujian", "Not passed yet")}
        </StatusBadge>
      }
    >
      <div className="metric-grid">
        <MetricCard
          label={t("Sinyal dipelajari", "Signals studied")}
          value={l.data.signals.toLocaleString()}
          sub={
            pct(l.data.wins / l.data.signals) +
            t(" berakhir untung", " ended in profit")
          }
        />
        <MetricCard
          label={t("Model", "Model")}
          value={`${l.layers ?? "—"} layer`}
          sub={utcTime(l.created)}
        />
        <MetricCard
          label={t("Diuji pada sinyal baru", "Tested on new signals")}
          value={String(l.later.signals)}
          sub={
            l.later.signals
              ? t(
                  `diambil ${l.later.taken}: ${l.later.pips.toFixed(1)} pip, semua: ${l.later.allPips.toFixed(1)} pip`,
                  `took ${l.later.taken}: ${l.later.pips.toFixed(1)} pips, all: ${l.later.allPips.toFixed(1)} pips`,
                )
              : t("menunggu sinyal berikutnya", "waiting for the next signals")
          }
        />
      </div>
      {l.insights.length > 0 && (
        <DataTable
          caption={t(
            "Yang dipelajari: semua sinyal, dinilai satu per satu setelah biaya",
            "What it studied: every signal, judged one by one after costs",
          )}
          headers={[
            t("Pelajaran", "Lesson"),
            t("Sinyal", "Signals"),
            t("Untung", "Profitable"),
            "PF",
          ]}
          rows={l.insights.map((x) => [
            lessonName(x, en),
            x.signals,
            pct(x.win),
            n2(x.pf),
          ])}
        />
      )}
      <DataTable
        caption={t(
          "Ujian pada periode yang tidak dilihat saat belajar, setelah biaya",
          "Tests on periods not seen while learning, after costs",
        )}
        headers={[
          t("Ujian", "Test"),
          t("Periode", "Period"),
          t("Diambil", "Taken"),
          t("PF pilihan Mermaid", "PF of Mermaid's picks"),
          t("PF bila semua diambil", "PF taking all"),
        ]}
        rows={l.folds.map((f) => [
          f.name,
          `${utcTime(f.start).slice(0, 10)} – ${utcTime(f.end).slice(0, 10)}`,
          `${f.taken} / ${f.signals}`,
          n2(f.pf),
          n2(f.allPf),
        ])}
      />
      {!l.gate.eligible && (
        <ul>
          {l.gate.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      )}
      <p className="muted small">
        {t(
          "Sinyal yang berurutan sering berasal dari pergerakan harga yang sama, jadi jumlah pelajaran yang benar-benar berbeda lebih sedikit.",
          "Consecutive signals often come from the same price move, so there are fewer truly different lessons.",
        )}
      </p>
    </Section>
  );
}
