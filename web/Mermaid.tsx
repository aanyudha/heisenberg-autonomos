import React, { useState, useEffect } from "react";
import type {
  Action,
  Source,
  Decision,
  MermaidStatus,
} from "../src/mermaid.js";
import { HistoryPanel } from "./HistoryPanel.js";
import type { Report, Score } from "../src/mermaid-worker.js";

type Props = { s: MermaidStatus; en: boolean };
const label = (en: boolean) => (id: string, eng: string) => (en ? eng : id);
const date = (x?: number | null) =>
  x ? new Date(x).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "—";
const fmt = (x?: number | null) => (x == null ? "—" : x.toFixed(3));
const short = (x?: string) => x?.slice(0, 8) ?? "—";
function action(d: Decision) {
  return d.action > 0 ? "BUY" : d.action < 0 ? "SELL" : "WAIT";
}
function sources(en: boolean) {
  const t = label(en);
  return {
    observed: t("Observasi MT5", "Observed MT5"),
    archive: t("Arsip MT5 · historis", "MT5 archive · historical"),
    import: t("Impor UTC · historis", "UTC import · historical"),
    synthetic: t("Sintetis · simulasi", "Synthetic · simulation"),
  };
}
function hint(s: MermaidStatus, en: boolean) {
  const t = label(en);
  if (!s.enabled)
    return t(
      "Mesin lokal nonaktif. Periksa pilihan penyedia.",
      "Engine disabled. Check provider settings.",
    );
  if (!s.installed || s.status === "DEPENDENCIES")
    return "npm run mermaid:setup";
  if (!s.resources)
    return t("Memori rendah. Tutup aplikasi lain.", "Low memory. Free RAM.");
  if (s.status.startsWith("MODEL_"))
    return t(
      "Periksa integritas model atau pulihkan versi lama.",
      "Check integrity or roll back.",
    );
  if (!s.info)
    return t(
      "Mermaid belum dilatih. Pilih data historis yang sudah diverifikasi.",
      "Untrained. Choose verified historical data.",
    );
  if (!s.info.ready)
    return t(
      "Perlu 600 H1, 350 sampel dan dua kelas.",
      "Need 600 H1 bars, 350 samples and two classes.",
    );
  if (!s.versions.length)
    return t("Latih kandidat pertama.", "Train a first candidate.");
  if (!s.versions[0].checked)
    return t(
      "Bandingkan hasil sebelum persetujuan.",
      "Compare before approval.",
    );
  return s.active
    ? t("Pantau hasil saat H1 ditutup.", "Review at the H1 close.")
    : t("Tinjau kandidat di riwayat model.", "Review in model history.");
}
export function MermaidCard({
  s,
  en,
  open,
  observed,
}: { observed?: Decision | null; open: () => void } & Props) {
  const t = label(en),
    market = observed !== undefined,
    d = market ? observed : s.latest;
  return (
    <button className="mlCard" onClick={open}>
      <strong>
        Mermaid · {market ? t("Bukti observasi MT5", "MT5 evidence") : s.status}
      </strong>
      <span>Observer · Shadow · {t("Tanpa order", "No orders")}</span>
      {!market && (
        <span>
          {sources(en)[s.source]} ·{" "}
          {s.paused
            ? t("Dijeda", "Paused")
            : s.auto
              ? t("Belajar otomatis", "Auto learning")
              : "Manual"}{" "}
          · {t("Model", "Model")} {short(s.active)} ·{" "}
          {t("Evaluasi", "Evaluation")} {date(s.versions[0]?.checked)}
        </span>
      )}
      <span>
        {d
          ? t("Tersimpan", "Saved") +
            " · " +
            date(d.at) +
            " · " +
            t("Tren", "Trend") +
            " " +
            (d.trend > 0 ? "↑" : d.trend < 0 ? "↓" : "—") +
            " · " +
            t("Aksi bayangan", "Shadow action") +
            " " +
            action(d) +
            " · " +
            (Date.now() >= d.next
              ? t("Historis", "Historical")
              : t("Belum jatuh tempo", "Pending"))
          : t("Belum ada penilaian tersimpan", "No saved assessment")}
      </span>
      {market ? t("Lihat bukti →", "View evidence →") : hint(s, en) + " →"}
    </button>
  );
}
export function EngineHealth({ s, en, clock }: Props & { clock?: string }) {
  const t = label(en);
  return (
    <article className="ml">
      <h2>Mermaid · {s.status}</h2>
      <p>
        Python {s.health?.python ?? "—"} ·{" "}
        {s.installed ? ".venv-mermaid" : t("Belum terpasang", "Not installed")}{" "}
        ·{" "}
        {Object.entries(s.health?.libraries ?? {})
          .map(([k, v]) => k + " " + v)
          .join(" · ")}
      </p>
      <p>
        Heartbeat {date(s.job?.beat ?? s.lastCheck)} · {s.cpuCount} CPU ·{" "}
        {s.freeMB} MB RAM {t("bebas", "free")} · {fmt(s.job?.cpu)} CPU s
      </p>
      <p>
        {sources(en)[s.source]} · H1 {date(s.info?.last)} ·{" "}
        {t("Integritas", "Integrity")}{" "}
        {s.integrity == null ? "—" : s.integrity ? "OK" : "⚠"} · MT5{" "}
        {clock ?? "—"}
      </p>
      <p>
        Observer · Shadow ·{" "}
        {t("Tidak dapat mengirim order", "Cannot send orders")} · OpenAI{" "}
        {t("opsional", "optional")}{" "}
        {s.providers.find((x) => x.id === "openai")?.enabled ? "ON" : "OFF"}
      </p>
      <strong>{hint(s, en)}</strong>
      <p>
        {s.providers
          .map(
            (p) =>
              p.id +
              " · " +
              (p.enabled
                ? p.ready
                  ? "OK"
                  : t("belum siap", "not ready")
                : "OFF") +
              (p.issue ? " · " + p.issue : ""),
          )
          .join(" / ")}
      </p>
    </article>
  );
}
function Chart({ values }: { values: [string, number][] }) {
  const scale = Math.max(1e-10, ...values.map(([, v]) => Math.abs(v)));
  return (
    <div className="mlChart" role="img" aria-label="Mermaid">
      {values.map(([k, v]) => (
        <div key={k}>
          <span>{k}</span>
          <i>
            <em
              style={{
                width: (100 * Math.abs(v)) / scale + "%",
                background: v < 0 ? "#fc858d" : "#51dbb6",
              }}
            />
          </i>
          {fmt(v)}
        </div>
      ))}
    </div>
  );
}
function Scores({ scores }: { scores: Record<string, Score> }) {
  return (
    <div className="mlTable">
      <table>
        <thead>
          <tr>
            {[
              "Shadow",
              "N",
              "Net pip",
              "Pip / H1",
              "Pip / signal",
              "Coverage",
              "WAIT",
              "Precision",
              "Recall",
              "PF",
              "DD pip",
              "SE",
            ].map((v) => (
              <th key={v}>{v}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Object.entries(scores).map(([k, v]) => (
            <tr key={k}>
              <td>{k}</td>
              <td>{v.trades}</td>
              {[
                v.net_pips,
                v.expectancy,
                v.mean_per_trade,
                v.coverage,
                v.wait,
                v.precision,
                v.recall,
                v.profitFactor,
                v.max_closed_drawdown_pips,
                v.standardError,
              ].map((x, i) => (
                <td key={i}>{fmt(x)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function MermaidPanel({
  s,
  en,
  tab,
  show,
  reload,
  hideTabs = false,
}: Props & {
  tab: number;
  show: (n: number) => void;
  reload: () => Promise<void>;
  hideTabs?: boolean;
}) {
  const t = label(en),
    i = s.info,
    j = s.job,
    busy = !!j && !j.end,
    v = s.versions[0];
  const [version, pick] = useState(""),
    [report, setReport] = useState<Report>(),
    [rows, setRows] = useState<Decision[]>([]),
    [error, fail] = useState(""),
    [now, tick] = useState(Date.now);
  const shown = s.versions.find((x) => x.id === version) ?? v;
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    let current = true;
    setReport(undefined);
    setRows([]);
    const get = async (path: string) => {
      const r = await fetch("/api/mermaid/" + path);
      if (!r.ok) throw Error();
      return r.json();
    };
    if (shown && tab === 3)
      void get("comparison/" + shown.id)
        .then((x) => {
          if (current) setReport(x);
        })
        .catch(() => fail("Report unavailable"));
    if (tab === 4)
      void get("predictions")
        .then((x) => {
          if (current) setRows(x);
        })
        .catch(() => fail("Evidence unavailable"));
    return () => {
      current = false;
    };
  }, [tab, shown?.id, s.source, j?.end]);
  async function run(a: Action, extra: Record<string, unknown> = {}) {
    fail("");
    if (
      (a === "promote" || a === "rollback") &&
      !confirm(
        t(
          "Konfirmasi pergantian model bayangan saja?",
          "Confirm shadow model change only?",
        ),
      )
    )
      return;
    const res = await fetch("/api/mermaid/control", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: a,
        request: crypto.randomUUID(),
        ...extra,
      }),
    }).catch(() => null);
    if (!res?.ok)
      fail(t("Periksa status, lalu coba lagi.", "Check status and retry."));
    else {
      if (a === "train" || a === "source") pick("");
      await reload();
    }
  }
  function button(
    a: Action,
    title: string,
    blocked = false,
    extra: Record<string, unknown> = {},
  ) {
    return (
      <button
        disabled={
          blocked ||
          (busy && !["pause", "resume", "cancel"].includes(a)) ||
          !s.enabled
        }
        onClick={() => run(a, extra)}
      >
        {title}
      </button>
    );
  }
  const tabs = en
    ? [
        "Overview",
        "Data & indicators",
        "Training",
        "Comparison",
        "Predictions & evaluation",
        "Model history",
      ]
    : [
        "Ringkasan",
        "Data & Indikator",
        "Pelatihan",
        "Perbandingan",
        "Prediksi & Evaluasi",
        "Riwayat Model",
      ];
  return (
    <div className="ml">
      {!hideTabs && (
        <div className="mlTabs">
          {tabs.map((name, n) => (
            <button
              key={name}
              className={n === tab ? "selected" : ""}
              onClick={() => show(n)}
            >
              {name}
            </button>
          ))}
        </div>
      )}
      <article>
        <small>
          EURUSD · H1 · Observer · Shadow · {t("Tanpa order", "No orders")}
        </small>
        <h2>
          {s.status}{" "}
          <span>
            {sources(en)[s.source]} · {short(s.active)}
          </span>
        </h2>
        <p>{hint(s, en)}</p>
        {j && (
          <div role="status">
            {j.op} · {j.source} · {j.progress}% ·{" "}
            {(((j.end ?? now) - j.start) / 1000).toFixed(1)} s{" "}
            {j.error && (
              <strong className="warn">
                {" "}
                {j.error} · {t("Coba lagi", "Retry")}
              </strong>
            )}
            {busy && (
              <>
                <progress value={j.progress} max={100} />
                {button("cancel", t("Batalkan", "Cancel"))}
              </>
            )}
          </div>
        )}
        {error && <p role="alert">{error}</p>}
      </article>
      {tab === 0 && (
        <>
          <article>
            <div className="frames">
              {button("doctor", t("Periksa kesiapan", "Check readiness"))}
              <button onClick={() => show(1)}>
                {t("Pilih sumber", "Select source")}
              </button>
              <button onClick={() => show(5)}>
                {t("Lihat riwayat", "View history")}
              </button>
            </div>
            <h2>
              {s.counts.predictions} {t("prediksi", "predictions")} ·{" "}
              {s.counts.outcomes} {t("hasil", "outcomes")}
            </h2>
            <p>{s.latest?.message}</p>
            <p>
              {t("Latih ulang otomatis", "Auto retrain")}{" "}
              {s.retrain ? "ON" : "OFF"} · {t("Sumber data", "Data source")}{" "}
              {s.info?.clock ?? "—"}
            </p>
          </article>
          <EngineHealth s={s} en={en} />
        </>
      )}
      {tab === 1 && (
        <article>
          <label>
            {t("Pilih sumber", "Select source")}{" "}
            <select
              value={s.source}
              disabled={busy}
              onChange={(e) =>
                run("source", { source: e.target.value as Source })
              }
            >
              {Object.entries(sources(en)).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          {s.source === "import" && (
            <p>data/imports/mermaid.json · EURUSD · UTC · bid</p>
          )}
          {s.source === "observed" && s.historyUnavailable ? (
            <p role="alert">
              {t(
                "Penyimpanan histori gagal. Periksa izin dan integritas history.db lalu mulai ulang.",
                "History storage unavailable. Check history.db permissions and integrity then restart.",
              )}
            </p>
          ) : s.source === "observed" && s.history ? (
            <HistoryPanel s={s} en={en} run={run} />
          ) : (
            button("validate", t("Validasi data", "Validate data"))
          )}
          {i && (
            <>
              <h2>
                {i.usable} {t("sampel layak", "usable samples")} / {i.rows} H1
              </h2>
              <p>
                {date(i.first)} → {date(i.last)} · {i.clock}
              </p>
              <p>
                {i.rejected}{" "}
                {t(
                  "ditolak karena pemanasan, celah atau kerangka belum tersedia",
                  "excluded for warm-up, gaps or unavailable frames",
                )}{" "}
                · {i.gaps} gaps · {i.longGaps} ≥40h
              </p>
              <p>
                {t("Kerangka tidak disertakan", "Excluded frames")} ·{" "}
                {i.missing.join(", ") || "—"} · SHA256 {i.hash}
              </p>
              <Chart
                values={i.classes.map((n, k) => [
                  ["SELL", "WAIT", "BUY"][k],
                  n,
                ])}
              />
              <p>
                EMA 20 / 50 · close · RSI 14 (30 / 70) · ATR 14 · {i.cost} pip /
                round trip
              </p>
              <div className="mlTable">
                <table>
                  <thead>
                    <tr>
                      {[
                        "Frame",
                        "N",
                        t("Tersedia", "Available"),
                        "EMA20",
                        "EMA50",
                        "RSI14",
                        "ATR14",
                        t("Waktu asli", "Raw open"),
                      ].map((x) => (
                        <th key={x}>{x}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {i.indicators?.map((row) => (
                      <tr key={row.frame}>
                        <td>
                          {row.frame} {row.usable ? "" : "⚠"}
                        </td>
                        <td>{row.count}</td>
                        <td>{date(row.available)}</td>
                        {row.values.map((x, k) => (
                          <td key={k}>{x.toFixed(k === 2 ? 2 : 6)}</td>
                        ))}
                        <td>{row.raw}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p>
                {t(
                  "Waktu pembukaan UTC dan ketersediaan saat candle tutup. Biaya spread, komisi, slippage dan latensi dalam pip. Swap per jam. Tick dalam harga, volume dalam lot, nilai tick dalam USD per lot.",
                  "UTC opens, available on close. Spread, commission, slippage and latency in pips. Hourly swap. Price ticks, lots and USD tick value per lot.",
                )}
              </p>
              <p>
                {i.contract
                  ? Object.entries(i.contract)
                      .map(([k, v]) => k + " " + v)
                      .join(" · ")
                  : t(
                      "Biaya tetap asumsi. Spesifikasi tidak lengkap untuk B.",
                      "Assumed fixed cost. Missing contract inputs for B.",
                    )}
              </p>
            </>
          )}
        </article>
      )}
      {tab === 2 && (
        <article>
          <h2>
            {s.paused
              ? t("Dijeda", "Paused")
              : s.auto
                ? t("Pembelajaran otomatis", "Auto learning")
                : "Manual"}
          </h2>
          <p>
            {t("Terakhir", "Last")} {date(v?.at)} ·{" "}
            {t("Paling awal", "Earliest")} {date(s.next)} · {s.needed}{" "}
            {t("sampel lagi", "more samples")}
          </p>
          <p>
            {t(
              "Pelatihan ulang memerlukan 24 hasil baru dan jeda 24 jam. Promosi selalu manual.",
              "Retraining needs 24 new labels and 24 hours. Approval is manual.",
            )}
          </p>
          <div className="frames">
            {button(
              "train",
              t("Latih kandidat", "Train candidate"),
              !s.trainingReady || !!(v && v.data === i?.hash),
            )}
            {button(
              s.paused ? "resume" : "pause",
              s.paused
                ? t("Lanjutkan", "Resume")
                : t("Jeda pelatihan otomatis", "Pause auto training"),
            )}
          </div>
          {v && v.data === i?.hash && (
            <p>{t("Data belum berubah.", "Data unchanged.")}</p>
          )}
        </article>
      )}
      {tab === 3 && (
        <article>
          {button("compare", t("Bandingkan", "Compare"), !v)}
          {report && shown && (
            <>
              <h2>{short(shown.id)} · Walk-forward</h2>
              <p>
                {Object.entries(report.params)
                  .map(([k, x]) => k + " " + x)
                  .join(" · ")}
              </p>
              <Chart
                values={Object.entries(report.combined).map(([k, x]) => [
                  k,
                  x.net_pips,
                ])}
              />
              <Scores scores={report.combined} />
              <p>
                {t(
                  "Simulasi pip bersih. DD hanya hasil tertutup, SE deskriptif per peluang. Tanpa probabilitas.",
                  "Simulated net pips. Closed-only drawdown, descriptive SE per opportunity. No probabilities.",
                )}
              </p>
              {report.folds.map((f, n) => (
                <details key={n}>
                  <summary>
                    {n + 1} · {date(f.first_test_decision_ms)} →{" "}
                    {date(f.last_test_decision_ms)} · {f.train_n} / {f.test_n}
                  </summary>
                  <Scores scores={f.scores} />
                </details>
              ))}
              <h2>Holdout · {date(report.holdout.first_test_decision_ms)}</h2>
              <Scores scores={report.holdout.scores} />
              {shown.forward && (
                <>
                  <h2>Forward · {shown.forward.n}</h2>
                  {shown.forward.candidate && (
                    <Scores
                      scores={{
                        candidate: shown.forward.candidate,
                        ...(shown.forward.champion
                          ? { champion: shown.forward.champion }
                          : {}),
                      }}
                    />
                  )}
                </>
              )}
              <h2>{t("Pengaruh fitur", "Feature influence")}</h2>
              <p>
                Random Forest ·{" "}
                {t(
                  "penurunan impuritas. Bukan sebab-akibat.",
                  "impurity decrease. No causal interpretation.",
                )}
              </p>
              <Chart values={report.importance} />
              <h2>B · SL 1.5 ATR · TP 2R · 6 H1</h2>
              <p>
                {t(
                  "Stop lebih dahulu jika ambigu. Alternatif hipotetis dalam pip.",
                  "Stop first on ambiguous bars. Hypothetical alternatives in pips.",
                )}
              </p>
              {report.exits
                ? Object.entries(report.exits).map(([name, rules]) => (
                    <details key={name}>
                      <summary>{name}</summary>
                      <Chart
                        values={Object.entries(rules).map(([k, x]) => [
                          k,
                          x.net,
                        ])}
                      />
                    </details>
                  ))
                : "—"}
            </>
          )}
        </article>
      )}
      {tab === 4 && (
        <article>
          <div className="frames">
            {button("evaluate", t("Evaluasi ulang", "Re-evaluate"), !v)}
            {s.source === "synthetic" && (
              <>
                {button(
                  "predict",
                  t("Prediksi simulasi", "Simulate forecast"),
                  !s.active,
                )}
                {button("advance", "+1 H1", !s.active, { hours: 1 })}
                {button("advance", "+24 H1", !s.active, { hours: 24 })}
              </>
            )}
          </div>
          {s.degraded && (
            <p role="alert">
              {t(
                "Tinjau perubahan fitur atau penurunan hasil.",
                "Review drift or degradation.",
              )}
            </p>
          )}
          {!rows.length && (
            <p>{t("Belum ada prediksi tersimpan.", "No saved predictions.")}</p>
          )}
          {rows.map((d) => (
            <details key={d.at} open={d.at === rows[0].at}>
              <summary>
                {date(d.at)} · {action(d)} · {fmt(d.pips)} pip
              </summary>
              <p>
                {short(d.model)} · {sources(en)[d.source]} ·{" "}
                {t("Tren", "Trend")}{" "}
                {d.trend > 0 ? "↑" : d.trend < 0 ? "↓" : "—"} ·{" "}
                {en
                  ? "RSI " +
                    fmt(d.rsi) +
                    " · Votes " +
                    d.votes.join(" / ") +
                    " · No calibrated probabilities"
                  : d.message}
              </p>
              <p>
                SHA256 {d.data} · H1 → {date(d.next)}
              </p>
            </details>
          ))}
        </article>
      )}
      {tab === 5 && (
        <article>
          {!v && <p>{hint(s, en)}</p>}
          {s.versions.map((m) => (
            <div key={m.id}>
              <h2>
                {short(m.id)} ·{" "}
                {m.id === s.active
                  ? "Shadow"
                  : m.checked
                    ? t("Dievaluasi", "Evaluated")
                    : t("Kandidat", "Candidate")}
              </h2>
              <p>
                {date(m.at)} · {m.info.usable} H1 ·{" "}
                {m.automatic ? "Auto" : "Manual"} · SHA256 {m.hash}
              </p>
              <div className="frames">
                <button
                  onClick={() => {
                    pick(m.id);
                    show(3);
                  }}
                >
                  {t("Lihat bukti", "View evidence")}
                </button>
                {m === v &&
                  m.id !== s.active &&
                  button(
                    "promote",
                    t("Promosikan bayangan", "Promote shadow"),
                    !m.checked,
                    { version: m.id, confirm: true },
                  )}
                {m.id === s.previous &&
                  button("rollback", t("Pulihkan", "Roll back"), false, {
                    version: m.id,
                    confirm: true,
                  })}
              </div>
            </div>
          ))}
        </article>
      )}
    </div>
  );
}
