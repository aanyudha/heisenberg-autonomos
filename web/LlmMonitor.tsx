import React, { useEffect, useState } from "react";
import {
  Section,
  StatusBadge,
  MetricCard,
  EmptyState,
  DataTable,
  TechnicalDetails,
} from "./ui.js";
import { brainName, tr, utcTime } from "./utils.js";
import {
  ActivityPanel,
  LessonsPanel,
  LearnPanel,
  type Learn,
  type Lessons,
  ReadinessPanel,
  ShadowPanel,
  VersionsPanel,
  type Activity,
  type Readiness,
  type Shadow,
  type Version,
} from "./LlmProgress.js";
import { ManagerPanel, type Manager } from "./ManagerPanel.js";
import { ArchitecturePanel, type Architecture } from "./MermaidArchitecture.js";

// Large Language Mermaid (mermaid_py): monitoring only. No controls that
// change trading, risk or account state.
type Metrics = {
  trades: number;
  pf: number | null;
  precision: number | null;
  random_pf: number | null;
  random_precision: number | null;
  pips: number;
  max_dd: number;
};
type Fold = {
  name: string;
  start?: number;
  end?: number;
  train?: number;
  test?: number;
  epochs?: number;
  transformer?: Metrics;
  boosting?: Metrics;
};
type Gate = {
  eligible: boolean;
  reasons: string[];
  wf_pf_wins: number;
  wf_trades: number;
  holdout_pf: number | null;
  holdout_trades: number;
};
type Loss = { epoch: number; train_loss: number; val_loss: number };
type Status = {
  name: string;
  api: { online: boolean; port: number };
  checked: number;
  activity?: Activity;
  readiness?: Readiness;
  versions?: Version[];
  shadow?: Shadow;
  lessons?: Lessons;
  manager?: Manager;
  architecture?: Architecture;
  learn?: Learn;
  model: null | {
    id: string;
    created?: number;
    source?: string;
    backend?: string;
    parameters?: number;
    model?: {
      arch?: string;
      gru_hidden?: number;
      n_layers: number;
      d_model: number;
      n_heads: number;
      seq_len: number;
    };
    threshold?: number;
    data?: { h1: number; decisions: number; first: number; last: number };
    costs?: {
      spread: number;
      commission: number;
      slippage: number;
      latency: number;
      source: string;
    };
    gate?: Gate;
    boostingGate?: Gate | null;
    loss: Loss[];
    folds: Fold[];
  };
  signal: null | {
    error?: string;
    action?: "BUY" | "SELL" | "SKIP";
    probabilities?: Record<"BUY" | "SELL" | "SKIP", number>;
    actionable?: boolean;
    eligible?: boolean;
    decisionTime?: number;
    barAgeSeconds?: number;
  };
};

const n2 = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : Number.isFinite(v) ? v.toFixed(2) : "∞";
const pct = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : (v * 100).toFixed(0) + "%";

function LossChart({ loss, en }: { loss: Loss[]; en: boolean }) {
  if (loss.length < 2)
    return (
      <p className="muted">
        {tr(en, "Belum ada riwayat loss", "No loss history yet")}
      </p>
    );
  const w = 520,
    h = 160,
    pad = 28;
  const all = loss.flatMap((l) => [l.train_loss, l.val_loss]);
  const lo = Math.min(...all),
    hi = Math.max(...all),
    span = hi - lo || 1;
  const x = (i: number) => pad + (i * (w - 2 * pad)) / (loss.length - 1);
  const y = (v: number) => h - pad - ((v - lo) / span) * (h - 2 * pad);
  const line = (k: "train_loss" | "val_loss") =>
    loss.map((l, i) => `${x(i).toFixed(1)},${y(l[k]).toFixed(1)}`).join(" ");
  return (
    <figure className="llm-loss">
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Cross-entropy loss">
        <line
          x1={pad}
          y1={h - pad}
          x2={w - pad}
          y2={h - pad}
          stroke="currentColor"
          opacity="0.3"
        />
        <text x={pad} y={14} fontSize="11" fill="currentColor" opacity="0.7">
          {hi.toFixed(3)}
        </text>
        <text x={pad} y={h - 8} fontSize="11" fill="currentColor" opacity="0.7">
          {lo.toFixed(3)} · epoch 1–{loss.length}
        </text>
        <polyline
          points={line("train_loss")}
          fill="none"
          stroke="#3b82f6"
          strokeWidth="2"
        />
        <polyline
          points={line("val_loss")}
          fill="none"
          stroke="#f59e0b"
          strokeWidth="2"
        />
      </svg>
      <figcaption className="muted small">
        <span style={{ color: "#3b82f6" }}>■</span>{" "}
        {tr(en, "loss latih", "train loss")}{" "}
        <span style={{ color: "#f59e0b" }}>■</span>{" "}
        {tr(en, "loss validasi", "validation loss")}
      </figcaption>
    </figure>
  );
}

export function LlmMonitor({
  en,
  holder,
}: {
  en: boolean;
  holder?: { engine: string; letter: string } | null;
}) {
  const leads = holder?.engine === "llm";
  const [s, set] = useState<Status>();
  const [error, fail] = useState(false);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let live = true;
    const load = () =>
      fetch("/api/llm/status")
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then((x: Status) => {
          if (live) {
            set(x);
            fail(false);
          }
        })
        .catch(() => live && fail(true));
    void load();
    const timer = setInterval(load, 30000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [turn]);
  const m = s?.model,
    sig = s?.signal,
    gate = m?.gate;
  return (
    <>
      <Section
        title="Large Language Mermaid"
        subtitle={tr(
          en,
          leads
            ? `Neural network ${brainName(m?.model, false)} (PyTorch/NumPy). Memegang sinyal entri sumber ${holder!.letter} lewat override pemilik. Order tetap lewat batas risiko, biaya dan SL/TP aplikasi; Mermaid tidak pernah mengirim order sendiri.`
            : `Neural network ${brainName(m?.model, false)} (PyTorch/NumPy). Hanya pemantauan mode bayangan, tanpa wewenang order.`,
          leads
            ? `${brainName(m?.model, true)} neural network (PyTorch/NumPy). Holds the source ${holder!.letter} entry signal through the owner override. Orders still pass the app's risk limits, costs and SL/TP; Mermaid never sends orders itself.`
            : `${brainName(m?.model, true)} neural network (PyTorch/NumPy). Shadow-mode monitoring only, no order authority.`,
        )}
        action={
          <div className="badge-line">
            <StatusBadge tone={s?.api.online ? "success" : "neutral"}>
              {s?.api.online
                ? tr(en, "API aktif", "API online")
                : tr(en, "API tidak berjalan", "API not running")}
            </StatusBadge>
            <StatusBadge tone={leads ? "success" : "warning"}>
              {leads
                ? tr(
                    en,
                    `Memegang sinyal ${holder!.letter} (override pemilik)`,
                    `Holds signal ${holder!.letter} (owner override)`,
                  )
                : tr(en, "Mode bayangan", "Shadow mode")}
            </StatusBadge>
            {gate && (
              <StatusBadge
                tone={gate.eligible ? "success" : leads ? "warning" : "danger"}
              >
                {gate.eligible
                  ? tr(en, "Lolos gerbang PF > 1", "Passed PF > 1 gate")
                  : leads
                    ? tr(
                        en,
                        "Belum lolos PF > 1, dibuka lewat override",
                        "PF > 1 gate not passed, unlocked by override",
                      )
                    : tr(en, "Sinyal terkunci", "Signal locked")}
              </StatusBadge>
            )}
          </div>
        }
      >
        {error && (
          <p className="banner banner-warning">
            {tr(en, "Status belum bisa dibaca.", "Status unavailable.")}
          </p>
        )}
        {!m ? (
          <EmptyState
            title={tr(en, "Belum ada model", "No model yet")}
            detail={tr(
              en,
              "Latih dari PowerShell: .venv-mermaid\\Scripts\\python.exe -m mermaid_py train --source history",
              "Train from PowerShell: .venv-mermaid\\Scripts\\python.exe -m mermaid_py train --source history",
            )}
          />
        ) : (
          <div className="metric-grid">
            <MetricCard
              label={tr(en, "Model", "Model")}
              value={m.id}
              sub={m.created ? utcTime(m.created) : undefined}
            />
            <MetricCard
              label={tr(en, "Arsitektur", "Architecture")}
              value={brainName(m.model, en)}
              sub={`${(m.parameters ?? 0).toLocaleString()} ${tr(en, "parameter", "parameters")} · ${m.backend}`}
            />
            <MetricCard
              label={tr(en, "Data latih", "Training data")}
              value={`${m.data?.decisions ?? "—"}`}
              sub={`${m.data?.h1 ?? "—"} H1 · ${m.source}`}
            />
            <MetricCard
              label={tr(en, "Biaya evaluasi", "Evaluation cost")}
              value={
                m.costs
                  ? (
                      m.costs.spread +
                      m.costs.commission +
                      m.costs.slippage +
                      m.costs.latency
                    ).toFixed(2) + " pip"
                  : "—"
              }
              sub={m.costs?.source}
            />
          </div>
        )}
      </Section>

      <ArchitecturePanel a={s?.architecture ?? null} en={en} />
      <ActivityPanel a={s?.activity ?? null} en={en} />
      <ManagerPanel m={s?.manager ?? null} en={en} />
      <LearnPanel
        l={s?.learn ?? null}
        en={en}
        reload={() => setTurn((x) => x + 1)}
      />
      <ReadinessPanel r={s?.readiness ?? null} en={en} />
      <LessonsPanel l={s?.lessons ?? null} en={en} />

      <Section
        title={tr(en, "Sinyal bayangan terbaru", "Latest shadow signal")}
        subtitle={tr(
          en,
          "Peluang BUY / SELL / SKIP untuk candle H1 terakhir yang sudah tutup.",
          "BUY / SELL / SKIP probabilities for the latest closed H1 candle.",
        )}
      >
        {!s?.api.online ? (
          <EmptyState
            title={tr(
              en,
              "API shadow tidak berjalan",
              "Shadow API not running",
            )}
            detail={tr(
              en,
              "Jalankan: .venv-mermaid\\Scripts\\python.exe -m mermaid_py serve --source history",
              "Run: .venv-mermaid\\Scripts\\python.exe -m mermaid_py serve --source history",
            )}
          />
        ) : !sig?.probabilities ? (
          <EmptyState
            title={tr(en, "Sinyal belum tersedia", "Signal unavailable")}
            detail={sig?.error}
          />
        ) : (
          <>
            <div className="badge-line">
              <StatusBadge tone={sig.action === "SKIP" ? "neutral" : "info"}>
                {sig.action}
              </StatusBadge>
              <StatusBadge tone={sig.actionable ? "success" : "neutral"}>
                {sig.actionable
                  ? tr(en, "Layak (bayangan)", "Actionable (shadow)")
                  : tr(en, "Tidak dipakai", "Not used")}
              </StatusBadge>
              {sig.decisionTime && (
                <span className="muted small">
                  {tr(en, "Candle tutup ", "Candle closed ")}
                  {utcTime(sig.decisionTime)}
                </span>
              )}
            </div>
            <div className="llm-probs">
              {(["BUY", "SELL", "SKIP"] as const).map((k) => (
                <div key={k} className="llm-prob">
                  <span>{k}</span>
                  <div className="llm-bar">
                    <div
                      className={"llm-fill llm-" + k.toLowerCase()}
                      style={{
                        width: (sig.probabilities![k] * 100).toFixed(1) + "%",
                      }}
                    />
                  </div>
                  <strong>{pct(sig.probabilities![k])}</strong>
                </div>
              ))}
            </div>
          </>
        )}
      </Section>

      <ShadowPanel s={s?.shadow} en={en} />
      <VersionsPanel v={s?.versions ?? []} en={en} />

      {m && (
        <>
          <Section
            title={tr(
              en,
              "Cross-entropy loss model akhir",
              "Final model cross-entropy loss",
            )}
            subtitle={tr(
              en,
              "Turun berarti backpropagation berhasil mengurangi kesalahan tebakan.",
              "A falling curve means backpropagation is reducing prediction error.",
            )}
          >
            <LossChart loss={m.loss} en={en} />
          </Section>

          <Section
            title={tr(
              en,
              "Walk-forward & holdout (setelah biaya)",
              "Walk-forward & holdout (after costs)",
            )}
            subtitle={tr(
              en,
              "Dibandingkan dengan model boosting dan arah acak pada data dan biaya yang sama.",
              "Compared with a boosting model and random side on the same data and costs.",
            )}
          >
            <DataTable
              headers={[
                tr(en, "Uji", "Test"),
                tr(en, "Periode", "Period"),
                "Trade",
                "PF",
                tr(en, "Presisi", "Precision"),
                tr(en, "PF acak", "Random PF"),
                tr(en, "PF boosting", "Boosting PF"),
              ]}
              rows={m.folds.map((f) => [
                f.name,
                f.start && f.end
                  ? `${utcTime(f.start).slice(0, 10)} – ${utcTime(f.end).slice(0, 10)}`
                  : "—",
                f.transformer?.trades ?? "—",
                n2(f.transformer?.pf),
                pct(f.transformer?.precision),
                n2(f.transformer?.random_pf),
                n2(f.boosting?.pf),
              ])}
            />
            {gate && (
              <>
                <p
                  className={
                    "banner " +
                    (gate.eligible ? "banner-success" : "banner-warning")
                  }
                >
                  {gate.eligible
                    ? tr(
                        en,
                        "Semua syarat gerbang terpenuhi.",
                        "All gate conditions met.",
                      )
                    : tr(en, "Belum layak dipakai:", "Not eligible yet:")}
                </p>
                {!gate.eligible && (
                  <ul>
                    {gate.reasons.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </Section>
          <TechnicalDetails
            en={en}
            label="Large Language Mermaid · manifest"
            data={s}
          />
        </>
      )}
    </>
  );
}
