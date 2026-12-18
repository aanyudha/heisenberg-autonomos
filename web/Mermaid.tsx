import { translateStatus, predictionText, fixed, locale } from "./utils.js";
import React, { useState, useEffect } from "react";
import type {
  Action,
  Source,
  Decision,
  MermaidStatus,
} from "../src/mermaid.js";
import { name as costName } from "./Costs.js";
import { HistoryPanel } from "./HistoryPanel.js";
import type { Report, Score } from "../src/mermaid-worker.js";

type Props = { s: MermaidStatus; en: boolean };
const label = (en: boolean) => (id: string, eng: string) => (en ? eng : id);
const date = (x?: number | null) =>
  x ? new Date(x).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "—";
const fmt = (x?: number | null) => (x == null ? "—" : fixed(x, 3));
const short = (x?: string) => x?.slice(0, 8) ?? "—";
function CostEvidence({
  pricing,
  en,
}: {
  pricing: import("../src/mermaid-worker.js").Pricing;
  en: boolean;
}) {
  const t = label(en),
    { broker, reason, spec } = pricing;
  // Section 60 M8: missing values are named, never shown as "null".
  const na = (v: unknown) =>
    v === null ||
    v === undefined ||
    (typeof v === "number" && !Number.isFinite(v))
      ? t("tidak tersedia", "unavailable")
      : String(v);
  return (
    <section>
      <h3>{t("Kontrak broker dan biaya B", "Broker contract and B costs")}</h3>
      {broker && (
        <p>
          {na(broker.symbol)} · {date(Number(broker.at))} ·{" "}
          {t("Spread saat pengamatan", "Spot spread")}{" "}
          {na(broker.spreadPips)} pip ·{" "}
          {t("bukan riwayat spread", "historical spread unknown")}
        </p>
      )}
      {reason && (
        <p>
          {translateStatus(reason, en)} ·{" "}
          {reason.startsWith("COST") || reason === "NO_COST_FILE"
            ? t(
                "Buka Pengaturan → Broker & Biaya Transaksi, lalu validasi dan bandingkan.",
                "Check Settings → Broker & Transaction Costs, then validate and compare.",
              )
            : t(
                "Periksa pin demo, properti EURUSD dan jam HAObserver. Kumpulkan observasi baru, validasi dan bandingkan.",
                "Check demo pin, EURUSD properties and HAObserver clock. Collect a new observation, validate and compare.",
              )}
        </p>
      )}
      {pricing.configuration && (
        <p>
          {costName(pricing.configuration.scenario, en)} · v
          {pricing.configuration.revision}
        </p>
      )}
      {spec && (
        <p>
          {t("Estimasi · pip pulang pergi", "Estimate · round-trip pips")} ·
          spread {na(spec.spread)} · {t("komisi", "commission")}{" "}
          {na(spec.commission)} · slippage {na(spec.slippage)} ·{" "}
          {t("latensi", "latency")} {na(spec.latency)} · swap BUY / SELL{" "}
          {na(spec.swapLong)} / {na(spec.swapShort)}{" "}
          {spec.schedule ? "pip/rollover" : "pip/h"} · {na(spec.lot)} lot
        </p>
      )}
      {broker && (
        <details>
          <summary>{t("Properti MT5", "MT5 properties")}</summary>
          {Object.entries(broker).map(([k, v]) => (
            <div key={k}>
              {k} · {String(v ?? t("tidak tersedia", "unavailable"))}
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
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
        Mermaid ·{" "}
        {market
          ? t("Bukti observasi MT5", "MT5 evidence")
          : translateStatus(s.status, en)}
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
      <h2>Mermaid · {translateStatus(s.status, en)}</h2>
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
              (p.issue ? " · " + translateStatus(p.issue, en) : ""),
          )
          .join(" / ")}
      </p>
      <Compatibility s={s} en={en} />
    </article>
  );
}
// Section 60 M4/M7/M8: exact expected vs actual values, blockers and the
// separation between approved and candidate research predictions.
function Compatibility({ s, en }: { s: MermaidStatus; en: boolean }) {
  const t = label(en);
  const c = s.compatibility;
  if (!c) return null;
  const show = (v: unknown) =>
    v === null || v === undefined
      ? t("belum ada", "not available")
      : typeof v === "object"
        ? JSON.stringify(v)
        : String(v);
  const keys = Object.keys(c.expected).filter(
    (k) => k !== "python" && k !== "schema",
  ) as (keyof typeof c.actual)[];
  const models = Object.entries(c.models) as [
    string,
    {
      id: string;
      checked: boolean;
      promoted: boolean;
      manifest: {
        exists: boolean;
        hashMatches: boolean;
        schema: number | null;
        versions: Record<string, string> | null;
        featureCount: number | null;
      };
    },
  ][];
  const counts = s.counts as { predictions: number; outcomes: number };
  const research = s.researchCounts as { predictions: number; outcomes: number };
  return (
    <details open={!c.compatible}>
      <summary>
        {t("Kompatibilitas ruang kerja", "Workspace compatibility")} ·{" "}
        {c.compatible ? t("cocok", "compatible") : t("tidak cocok", "incompatible")}
      </summary>
      <table>
        <thead>
          <tr>
            <th>{t("Bidang", "Field")}</th>
            <th>{t("Diharapkan", "Expected")}</th>
            <th>{t("Aktual", "Actual")}</th>
          </tr>
        </thead>
        <tbody>
          {keys.map((k) => (
            <tr key={k}>
              <td>{k}</td>
              <td>{show(c.expected[k as keyof typeof c.expected])}</td>
              <td>{show(c.actual[k])}</td>
            </tr>
          ))}
          <tr>
            <td>Python</td>
            <td>{show(c.expected.python)}</td>
            <td>{show(s.health?.libraries)}</td>
          </tr>
        </tbody>
      </table>
      {models.map(([name, m]) => (
        <p key={name}>
          {name === "active" ? t("Model aktif", "Active model") : t("Kandidat terbaru", "Latest candidate")}{" "}
          {m.id.slice(0, 8)} · {m.promoted ? t("disetujui", "approved") : t("belum disetujui", "not approved")} ·{" "}
          {m.checked ? t("sudah dibandingkan", "compared") : t("belum dibandingkan", "not compared")} ·{" "}
          {t("berkas", "file")} {m.manifest.exists ? (m.manifest.hashMatches ? "OK" : "⚠ hash") : t("hilang", "missing")} ·
          schema {show(m.manifest.schema)} · {show(m.manifest.featureCount)} {t("fitur", "features")}
        </p>
      ))}
      {c.mismatches.length > 0 && (
        <ul>
          {c.mismatches.map((m) => (
            <li key={m.field}>
              {m.blocking ? "⛔" : "⚠"} {m.field}: {t("diharapkan", "expected")} {show(m.expected)} ·{" "}
              {t("aktual", "actual")} {show(m.actual)} · {m.hint}
            </li>
          ))}
        </ul>
      )}
      <p>
        {t("Operasional, tidak membatalkan model", "Operational, never invalidates a model")}: TRADING_MODE{" "}
        {c.operational.mode} · {t("Sidik jari", "Fingerprint")} {c.fingerprint.value.slice(0, 12)} ·{" "}
        {t("bidang kosmetik dalam sidik jari", "cosmetic fields inside the fingerprint")}:{" "}
        {c.fingerprint.cosmeticFields.join(", ")}
      </p>
      <p>
        {t("Prediksi model disetujui", "Approved model predictions")} {counts.predictions} /{" "}
        {t("hasil", "outcomes")} {counts.outcomes} · {t("Riset kandidat", "Candidate research")}{" "}
        {research.predictions} / {t("hasil", "outcomes")} {research.outcomes}
      </p>
      {s.blockers.length > 0 && (
        <ul>
          {s.blockers.map((b) => (
            <li key={b.code + b.message}>
              <strong>{translateStatus(b.code, en)}</strong> · {b.message} · {b.hint}
            </li>
          ))}
        </ul>
      )}
    </details>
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
  const en = locale() === "en-US";
  // Triple-barrier reports carry the pre-cost PF and a random-side baseline
  // on the same bars, so a precision near chance is visible at a glance.
  const extended = Object.values(scores).some((v) => v.baseline);
  return (
    <div className="mlTable">
      <table>
        <thead>
          <tr>
            {[
              "Shadow",
              "N",
              en ? "Net pip" : "Pip bersih",
              "Pip / H1",
              en ? "Pip / signal" : "Pip / sinyal",
              en ? "Coverage" : "Cakupan",
              "WAIT",
              en ? "Precision" : "Presisi",
              ...(extended ? [en ? "Random precision" : "Presisi acak"] : []),
              "Recall",
              "PF",
              ...(extended
                ? [
                    en ? "Gross PF" : "PF kotor",
                    en ? "Random PF" : "PF acak",
                    en ? "Random gross PF" : "PF kotor acak",
                    en ? "SE / signal" : "SE / sinyal",
                  ]
                : []),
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
                ...(extended ? [v.baseline?.precision] : []),
                v.recall,
                v.profitFactor,
                ...(extended
                  ? [
                      v.grossProfitFactor,
                      v.baseline?.profitFactor,
                      v.baseline?.grossProfitFactor,
                      v.tradeStandardError,
                    ]
                  : []),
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
const sessionNames: Record<string, [string, string]> = {
  asia: ["Asia 00–07 UTC", "Asia 00–07 UTC"],
  london: ["London 07–12 UTC", "London 07–12 UTC"],
  overlap: ["Tumpang tindih 12–16 UTC", "Overlap 12–16 UTC"],
  newYork: ["New York 16–21 UTC", "New York 16–21 UTC"],
  late: ["Malam 21–24 UTC", "Late 21–24 UTC"],
};
const exitNames: Record<string, [string, string]> = {
  target: ["Target", "Target"],
  stop: ["Stop", "Stop"],
  gap: ["Gap melewati stop", "Gap through stop"],
  timeout: ["Batas waktu 6 H1", "6 H1 timeout"],
};
function Breakdown({
  scores,
  en,
}: {
  scores: Record<string, Score>;
  en: boolean;
}) {
  const t = label(en);
  const rows = Object.entries(scores).filter(([, v]) => v.sides);
  if (!rows.length) return null;
  const slice = (name: string, x?: Score["sides"]) =>
    x && (
      <table key={name}>
        <thead>
          <tr>
            {[
              name,
              "N",
              t("Presisi", "Precision"),
              t("Pip / sinyal", "Pip / signal"),
              "PF",
              t("PF kotor", "Gross PF"),
            ].map((v) => (
              <th key={v}>{v}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Object.entries(x).map(([k, v]) => (
            <tr key={k}>
              <td>{sessionNames[k] ? t(...sessionNames[k]) : k}</td>
              <td>{v.trades}</td>
              {[
                v.precision,
                v.mean_per_trade,
                v.profitFactor,
                v.grossProfitFactor,
              ].map((n, i) => (
                <td key={i}>{fmt(n)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  return (
    <>
      <p>
        {t(
          "Rincian hanya untuk diagnosis. Filter sesi atau arah tidak diturunkan dari data uji ini.",
          "Breakdown for diagnosis only. No session or side filter is derived from this test data.",
        )}
      </p>
      {rows.map(([k, v]) => (
        <details key={k}>
          <summary>
            {k} · {t("arah, sesi dan cara keluar", "side, session and exit")}
          </summary>
          <div className="mlTable">
            {slice(t("Arah", "Side"), v.sides)}
            {slice(t("Sesi", "Session"), v.sessions)}
            {v.exits && (
              <table>
                <thead>
                  <tr>
                    {[
                      t("Keluar", "Exit"),
                      t("Porsi", "Share"),
                      t("Pip / trade", "Pip / trade"),
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(v.exits).map(([e, x]) => (
                    <tr key={e}>
                      <td>{exitNames[e] ? t(...exitNames[e]) : e}</td>
                      <td>{fmt(x.share)}</td>
                      <td>{fmt(x.mean)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td>{t("Bar ambigu (stop dulu)", "Ambiguous bars (stop first)")}</td>
                    <td colSpan={2}>{v.ambiguous ?? "—"}</td>
                  </tr>
                </tbody>
              </table>
            )}
          </div>
        </details>
      ))}
    </>
  );
}
function Basis({ report, en }: { report: Report; en: boolean }) {
  const t = label(en);
  const b = report.basis;
  return (
    <>
      {b ? (
        <p>
          {t(
            "Label dan skor A: trade simulasi itu sendiri",
            "Labels and A scores: the simulated trade itself",
          )}{" "}
          · SL {b.stopATR} ATR · TP {b.targetR}R ·{" "}
          {t("maks", "max")} {b.timeoutH1} H1 ·{" "}
          {t("stop dulu bila ambigu", "stop first when ambiguous")} ·{" "}
          {t("biaya", "cost")} {fmt(b.costPips)} pip (
          {b.costSource === "contract"
            ? t("kontrak", "contract")
            : t("kontrak default, belum diukur", "default contract, not measured")}
          ) · {t("kelas jual/netral/beli", "classes sell/neutral/buy")}{" "}
          {b.classes.join("/")}.{" "}
          {t(
            "Presisi = porsi sinyal yang trade-nya berakhir dengan pip bersih positif.",
            "Precision = share of signals whose own trade ended with positive net pips.",
          )}
        </p>
      ) : (
        <p role="alert" className="warn">
          {t(
            "Laporan lama: presisi dan PF dihitung dari gerakan open→close satu H1 berikutnya dikurangi biaya, bukan dari trade SL/TP. Titik impas 1:2 tidak berlaku.",
            "Legacy report: precision and PF come from the next H1 open→close move minus cost, not from the SL/TP trade. The 1:2 break-even does not apply.",
          )}
        </p>
      )}
      {!report.exits && (
        <p role="alert" className="warn">
          {t(
            "Simulasi dengan biaya terukur (B) belum dijalankan",
            "Simulation with measured costs (B) was not run",
          )}
          {report.evaluation?.reason || report.exitReason
            ? " · " +
              translateStatus(
                (report.evaluation?.reason || report.exitReason)!,
                en,
              )
            : ""}
          .{" "}
          {t(
            "Angka di bawah memakai biaya default. Lengkapi Biaya lalu pilih Bandingkan.",
            "Figures below use default costs. Complete Costs, then choose Compare.",
          )}
        </p>
      )}
    </>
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
        .catch(() => fail(t("Laporan belum tersedia", "Report unavailable")));
    if (tab === 4)
      void get("predictions")
        .then((x) => {
          if (current) setRows(x);
        })
        .catch(() => fail(t("Bukti belum tersedia", "Evidence unavailable")));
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
          {translateStatus(s.status, en)}{" "}
          <span>
            {sources(en)[s.source]} · {short(s.active)}
          </span>
        </h2>
        <p>{hint(s, en)}</p>
        {j && (
          <div role="status">
            {translateStatus(j.op, en)} · {sources(en)[j.source]} · {j.progress}
            % · {fixed(((j.end ?? now) - j.start) / 1000, 1)} s{" "}
            {j.error && (
              <strong className="warn">
                {" "}
                {translateStatus(j.error, en)} · {t("Coba lagi", "Retry")}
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
            <p>{predictionText(s.latest, en)}</p>
            <p>
              {t("Latih ulang otomatis", "Auto retrain")}{" "}
              {s.retrain ? "ON" : "OFF"} · {t("Sumber data", "Data source")}{" "}
              {translateStatus(s.info?.clock, en)}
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
                {date(i.first)} → {date(i.last)} ·{" "}
                {translateStatus(i.clock, en)}
              </p>
              <p>
                {i.rejected}{" "}
                {t(
                  "ditolak karena pemanasan, celah atau kerangka belum tersedia",
                  "excluded for warm-up, gaps or unavailable frames",
                )}{" "}
                · {i.gaps} {t("celah", "gaps")} · {i.longGaps} ≥40h
              </p>
              <p>
                {t("Kerangka tidak disertakan", "Excluded frames")} ·{" "}
                {i.missing.join(", ") || "—"}
              </p>
              <details>
                <summary>{t("Identitas dataset", "Dataset identity")}</summary>
                SHA256 {i.hash}
              </details>
              {i.pricing && <CostEvidence pricing={i.pricing} en={en} />}
              {i.audit && (
                <section>
                  <h3>{t("Mutu data H1", "H1 data quality")}</h3>
                  {i.audit.cap && (
                    <p>
                      {t("Kelengkapan · tersimpan", "Completeness · stored")}{" "}
                      {i.audit.inventory ?? t("belum tersedia", "unavailable")}{" "}
                      · {t("dibaca", "read")} {i.audit.read} / {i.audit.cap} ·{" "}
                      {t("duplikat saat digabung", "merge duplicates")}{" "}
                      {i.audit.duplicates} ·{" "}
                      {t("tersisih saat digabung", "merge exclusions")}{" "}
                      {i.audit.omitted}
                    </p>
                  )}
                  <p>
                    {t(
                      "Kegunaan · menunggu hasil",
                      "Usability · awaiting outcome",
                    )}{" "}
                    {i.audit.pending} ·{" "}
                    {t(
                      "Kelayakan sampel bukan akurasi prediksi.",
                      "Sample eligibility does not measure prediction accuracy.",
                    )}
                  </p>
                  {i.audit.holdout !== undefined && (
                    <p>
                      {t(
                        "Rencana validasi · latih awal tanpa skor",
                        "Validation plan · initial unscored training",
                      )}{" "}
                      {i.audit.unscored} ·{" "}
                      {t(
                        "dikeluarkan di batas holdout",
                        "purged before holdout",
                      )}{" "}
                      {i.audit.purged} · holdout {i.audit.holdout}
                    </p>
                  )}
                  <p>
                    {t(
                      "Kebenaran · urutan, OHLC dan waktu penutupan lolos pemeriksaan. Jam kosong",
                      "Correctness · order, OHLC and close times checked. Empty hours",
                    )}{" "}
                    {i.audit.missingSlots} ·{" "}
                    {t("interval tidak bulat", "irregular intervals")}{" "}
                    {i.audit.irregular}.{" "}
                    {t(
                      "Akhir pekan dan libur belum dikonfirmasi.",
                      "Weekends and holidays unconfirmed.",
                    )}{" "}
                    {i.audit.cap &&
                      t(
                        "Proyeksi sesi belum memastikan DST historis.",
                        "Session projection cannot verify historical DST.",
                      )}
                  </p>
                </section>
              )}
              <Chart
                values={i.classes.map((n, k) => [
                  ["SELL", "WAIT", "BUY"][k],
                  n,
                ])}
              />
              <p>
                EMA 20 / 50 · close · RSI 14 (30 / 70) · ATR 14 · {i.cost} pip /
                {t("pulang pergi", "round trip")}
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
                          <td key={k}>{fixed(x, k === 2 ? 2 : 6)}</td>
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
              <Basis report={report} en={en} />
              <Scores scores={report.combined} />
              <Breakdown scores={report.combined} en={en} />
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
              <Breakdown scores={report.holdout.scores} en={en} />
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
              {report.evaluation && (
                <>
                  <p>
                    {t(
                      "Holdout yang sudah ditinjau · peluang independen dan portofolio berurutan",
                      "Previously inspected holdout · independent opportunities and sequential portfolio",
                    )}{" "}
                    · {short(report.evaluation.id)}
                  </p>
                  {report.evaluation.scenarios && (
                    <details>
                      <summary>
                        {t("Skenario biaya", "Cost scenarios")} · Hold · pip
                      </summary>
                      <p>
                        {t(
                          "Bruto / biaya / neto / biaya per sinyal / impas per sinyal / penurunan vs bruto (%)",
                          "Gross / costs / net / cost per signal / break-even per signal / deterioration vs gross (%)",
                        )}
                      </p>
                      {Object.entries(report.evaluation.scenarios).map(
                        ([scenario, models]) => (
                          <section key={scenario}>
                            <h3>
                              {costName(scenario, en)}{" "}
                              {["stress", "conservative"].includes(scenario) &&
                                "× " +
                                  fmt(
                                    report.evaluation?.pricing.configuration?.alternatives.find(
                                      (v) => v.name === scenario,
                                    )?.factor,
                                  )}
                            </h3>
                            {Object.entries(models).map(([model, v]) => (
                              <p key={model}>
                                {model} ·{" "}
                                {[
                                  v.gross,
                                  v.costs,
                                  v.net,
                                  v.active ? v.costs / v.active : null,
                                  v.active ? v.gross / v.active : null,
                                  v.gross
                                    ? (100 * (v.gross - v.net)) /
                                      Math.abs(v.gross)
                                    : null,
                                ]
                                  .map((z) =>
                                    z == null
                                      ? costName("UNAVAILABLE", en)
                                      : fmt(z),
                                  )
                                  .join(" / ")}{" "}
                                · USD {fmt(v.usd)}
                              </p>
                            ))}
                          </section>
                        ),
                      )}
                    </details>
                  )}
                  <CostEvidence pricing={report.evaluation.pricing} en={en} />
                  {report.exits && !report.evaluation.portfolioReason && (
                    <p>
                      {t(
                        "Portofolio memakai batas risiko yang sama. Target kotor 2R dapat gagal memenuhi minimum 2R setelah biaya (reward). Akhir pekan diblokir (session).",
                        "Portfolio uses the existing risk limits. A gross 2R target can fail the net 2R minimum after costs (reward). Weekends are blocked (session).",
                      )}
                    </p>
                  )}
                  {report.evaluation.portfolioReason && (
                    <p>
                      {t(
                        "Portofolio belum tersedia. Periksa modal di pengaturan biaya dan properti broker",
                        "Portfolio unavailable. Check capital in cost settings and broker properties",
                      )}{" "}
                      ·{" "}
                      {costName(
                        report.evaluation.portfolioReason === "CAPITAL_USD"
                          ? "capitalUSD"
                          : report.evaluation.portfolioReason,
                        en,
                      )}
                    </p>
                  )}
                </>
              )}
              {report.exits ? (
                Object.entries(report.exits).map(([name, rules]) => (
                  <details key={name}>
                    <summary>{name}</summary>
                    <Chart
                      values={Object.entries(rules).map(([k, x]) => [k, x.net])}
                    />
                    {Object.entries(rules).map(
                      ([k, x]) =>
                        x.gross !== undefined && (
                          <div key={k}>
                            <strong>{k}</strong>
                            <p>
                              {t(
                                "Kotor / biaya / bersih",
                                "Gross / costs / net",
                              )}{" "}
                              · {fmt(x.gross)} / {fmt(x.costs)} / {fmt(x.net)}{" "}
                              pip · USD{" "}
                              {x.usd === null
                                ? t(
                                    "konversi tidak tersedia, periksa nilai tick",
                                    "conversion unavailable, check tick values",
                                  )
                                : fmt(x.usd)}
                            </p>
                            <p>
                              {x.active} / {x.n}{" "}
                              {t(
                                "transaksi per peluang",
                                "trades per opportunity set",
                              )}{" "}
                              · {x.heldHours} H1 · {x.ambiguous}{" "}
                              {t("ambigu", "ambiguous")} · {x.excluded}{" "}
                              {t(
                                "tanpa enam bar berurutan",
                                "without six consecutive bars",
                              )}
                            </p>
                            {x.sequential && (
                              <p>
                                {t("Berurutan", "Sequential")} ·{" "}
                                {x.sequential.trades} {t("transaksi", "trades")}{" "}
                                · USD {fmt(x.sequential.usd)} ·{" "}
                                {t("Diblokir", "Blocked")}{" "}
                                {Object.entries(x.sequential.blocked)
                                  .map(
                                    ([key, n]) =>
                                      translateStatus(key, en) + " " + n,
                                  )
                                  .join(", ") || 0}
                              </p>
                            )}
                          </div>
                        ),
                    )}
                  </details>
                ))
              ) : (
                <p>
                  {report.evaluation?.reason
                    ? translateStatus(report.evaluation.reason, en)
                    : t(
                        "Laporan lama atau tanpa kontrak",
                        "Legacy or missing contract",
                      )}{" "}
                  ·{" "}
                  {report.evaluation?.reason === "NO_SIX_CLOSED_BARS"
                    ? t(
                        "Sinkronkan enam H1 berurutan dan latih kandidat baru.",
                        "Sync six consecutive H1 bars and train a new candidate.",
                      )
                    : [
                          "PRICE_GRID",
                          "FEATURE_MISMATCH",
                          "DATASET_INTEGRITY",
                        ].includes(report.evaluation?.reason ?? "")
                      ? t(
                          "Periksa grid harga, fitur dan cadangan dataset asli. Pulihkan salinan terverifikasi.",
                          "Check price grid, features and original dataset backup. Restore a verified copy.",
                        )
                      : t(
                          "Periksa kontrak dan asumsi di Data & Indikator lalu pilih Bandingkan untuk kandidat terbaru.",
                          "Check contract and assumptions in Data & Indicators then Compare the latest candidate.",
                        )}
                </p>
              )}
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
