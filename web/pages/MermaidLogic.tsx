import React, { useState } from "react";
import type { AppState, MemoryRow } from "../types.js";
import { Costs } from "../Costs.js";
import { MermaidPanel } from "../Mermaid.js";
import { LlmMonitor } from "../LlmMonitor.js";
import { MermaidLogo } from "../MermaidLogo.js";
import { signalHolder } from "../status.js";
import {
  Section,
  StatusBadge,
  MetricCard,
  ProgressCard,
  EmptyState,
  TechnicalDetails,
} from "../ui.js";
import {
  localTime,
  mermaidActivity,
  readinessChecklist,
  recommendedAction,
  statusLabel,
  translateStatus,
  fixed,
  tr,
  utcTime,
} from "../utils.js";

const TAB_INDEX: Record<string, number> = {
  overview: 0,
  data: 1,
  training: 2,
  comparison: 3,
  evaluation: 4,
  history: 5,
};

function MemoryPanel({
  memory,
  en,
  simple,
  search,
  act,
  onSearch,
}: {
  memory: MemoryRow[];
  en: boolean;
  simple: boolean;
  search: (q: string) => Promise<void>;
  act: (action: string, value?: string) => Promise<void>;
  onSearch: () => void;
}) {
  const [query, setQuery] = useState("");
  const categories: Record<string, [string, string]> = {
    manual: [
      "Catatan manual pemilik. Tidak dihitung dalam statistik performa otomatis.",
      "Owner manual notes. Not included in automated performance statistics.",
    ],
    preference: [
      "Preferensi pemilik yang tersimpan.",
      "Saved owner preferences.",
    ],
    semantic: [
      "Ringkasan pengalaman dari jurnal.",
      "Consolidated experience from the journal.",
    ],
    decision: [
      "Referensi keputusan dan bukti terkait.",
      "Decision references and related evidence.",
    ],
    market: ["Catatan kondisi pasar.", "Market condition notes."],
    trade: ["Catatan pengalaman transaksi.", "Trade experience notes."],
    strategy: [
      "Catatan strategi dan evaluasi.",
      "Strategy and evaluation notes.",
    ],
    mistake: [
      "Catatan kesalahan yang perlu dihindari.",
      "Lessons about mistakes to avoid.",
    ],
    risk: ["Catatan risiko dan batas.", "Risk and limit notes."],
    capital: ["Catatan modal.", "Capital notes."],
  };
  const groups: Record<string, MemoryRow[]> = {};
  for (const m of memory) {
    groups[m.category] ??= [];
    groups[m.category].push(m);
  }
  return (
    <div className="stack">
      <Section
        title={tr(en, "Memori", "Memory")}
        subtitle={tr(
          en,
          "Pengetahuan lokal yang dipakai sebagai konteks. Bukti manual tidak masuk statistik otomatis.",
          "Local knowledge used as context. Manual evidence is excluded from automated statistics.",
        )}
      >
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            void search(query);
          }}
        >
          <input
            aria-label={tr(en, "Cari memori", "Search memory")}
            placeholder={tr(en, "Cari memori...", "Search memory...")}
            value={query}
            maxLength={80}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="submit">{tr(en, "Cari", "Search")}</button>
          <button type="button" onClick={onSearch}>
            {tr(en, "Muat semua", "Load all")}
          </button>
        </form>
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            const f = e.currentTarget;
            const input = f.elements.namedItem("note") as HTMLInputElement;
            if (input.value.trim()) {
              void act("manual", input.value);
              input.value = "";
            }
          }}
        >
          <input
            name="note"
            aria-label={tr(en, "Impor catatan", "Import note")}
            placeholder={tr(
              en,
              "Tulis catatan manual...",
              "Write a manual note...",
            )}
            maxLength={4000}
          />
          <button type="submit">
            {tr(en, "Impor catatan", "Import note")}
          </button>
        </form>
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            const f = e.currentTarget;
            const input = f.elements.namedItem("pref") as HTMLInputElement;
            if (input.value.trim()) {
              void act("preference", input.value);
              input.value = "";
            }
          }}
        >
          <input
            name="pref"
            aria-label={tr(en, "Simpan preferensi", "Save preference")}
            placeholder={tr(en, "Preferensi pemilik...", "Owner preference...")}
            maxLength={4000}
          />
          <button type="submit">
            {tr(en, "Simpan preferensi", "Save preference")}
          </button>
        </form>
        {memory.length === 0 ? (
          <EmptyState
            title={tr(en, "Belum ada memori.", "No memory entries yet.")}
            detail={tr(
              en,
              "Gunakan pencarian atau tambahkan catatan manual.",
              "Use search or add a manual note.",
            )}
          />
        ) : (
          Object.entries(groups).map(([cat, rows]) => (
            <div key={cat} className="memory-group">
              <h3>
                {cat}{" "}
                <span className="muted small">
                  {en
                    ? (categories[cat]?.[1] ?? "Memory category.")
                    : (categories[cat]?.[0] ?? "Kategori memori.")}
                </span>
              </h3>
              {rows.map((r) => (
                <article key={r.id} className="memory-item">
                  <div className="badge-line">
                    <StatusBadge
                      tone={
                        r.status === "verified"
                          ? "success"
                          : r.status === "disabled"
                            ? "neutral"
                            : "warning"
                      }
                    >
                      {r.status === "verified"
                        ? tr(en, "Terverifikasi", "Verified")
                        : r.status === "disabled"
                          ? tr(en, "Nonaktif", "Disabled")
                          : tr(en, "Belum terverifikasi", "Unverified")}
                    </StatusBadge>
                    <span className="muted small">
                      {r.category} / {r.source}
                    </span>
                    {r.updated && (
                      <span className="muted small">
                        {localTime(r.updated)}
                      </span>
                    )}
                  </div>
                  <pre className="readable small">{r.content}</pre>
                  {r.evidence && (
                    <p className="muted small">
                      {tr(en, "Bukti: ", "Provenance: ")}
                      {r.evidence}
                    </p>
                  )}
                  <div className="inline-actions">
                    <button
                      type="button"
                      onClick={() => void act("disable", r.id)}
                    >
                      {tr(en, "Nonaktifkan", "Disable")}
                    </button>
                    <button
                      type="button"
                      className="danger-ghost"
                      onClick={() => {
                        if (
                          confirm(
                            tr(en, "Hapus permanen?", "Delete permanently?"),
                          )
                        )
                          void act("delete", r.id);
                      }}
                    >
                      {tr(en, "Hapus", "Delete")}
                    </button>
                  </div>
                  {!simple && <TechnicalDetails en={en} data={r} />}
                </article>
              ))}
            </div>
          ))
        )}
      </Section>
    </div>
  );
}

function OverviewStats({ state, en }: { state: AppState; en: boolean }) {
  const m = state.mermaid;
  const checklist = readinessChecklist(state, en);
  const done = checklist.filter((i) => i.ok).length;
  const next = recommendedAction(state, en);
  const h = m.history;
  const h1 =
    m.info?.rows ?? (m.source === "observed" ? h?.counts?.H1 : undefined);
  const missing = !m.info?.ready;
  return (
    <>
      <div className="dash-grid">
        <Section
          title={tr(
            en,
            "Kesiapan belajar Mermaid",
            "Mermaid learning readiness",
          )}
          subtitle={tr(
            en,
            "Minimal 600 candle H1, 350 sampel layak dan dua kelas target.",
            "At least 600 H1 candles, 350 eligible samples and two target classes.",
          )}
        >
          {m.info?.ready && !m.trainingReady ? (
            <p className="banner banner-warning">
              {tr(
                en,
                "Data siap. Periksa kesiapan mesin di Sistem & Diagnostik.",
                "Data ready. Check engine readiness in System & Diagnostics.",
              )}
            </p>
          ) : m.trainingReady ? (
            <div className="action-card tone-success">
              <StatusBadge tone="success">
                {tr(en, "Mermaid siap belajar", "Mermaid is ready to learn")}
              </StatusBadge>
              <p>
                {tr(
                  en,
                  "Data dan mesin siap. Periksa versi kandidat sebelum melatih ulang.",
                  "Data and engine ready. Check candidate versions before retraining.",
                )}
              </p>
            </div>
          ) : (
            <div className="action-card tone-warning">
              <StatusBadge tone="warning">
                {tr(
                  en,
                  "Mermaid belum siap belajar",
                  "Mermaid is not ready to learn yet",
                )}
              </StatusBadge>
              <p>
                {tr(en, "Masih diperlukan: ", "Still needed: ")}
                {[
                  h1 !== undefined && h1 < 600
                    ? Math.max(0, 600 - h1) + " candle H1"
                    : null,
                  m.info && m.info.usable < 350
                    ? Math.max(0, 350 - (m.info?.usable ?? 0)) +
                      (en ? " eligible samples" : " sampel layak")
                    : null,
                  m.info && m.info.classes.filter((n) => n > 0).length < 2
                    ? en
                      ? "target classes"
                      : "kelas target"
                    : null,
                ]
                  .filter(Boolean)
                  .join(", ") ||
                  tr(en, "validasi dataset", "dataset validation")}
              </p>
            </div>
          )}
          <div className="progress-list">
            <ProgressCard
              label={tr(en, "Candle H1", "H1 candles")}
              value={h1}
              max={600}
              text={(h1 ?? "—") + " / 600"}
              tone={(h1 ?? 0) >= 600 ? "success" : "warning"}
            />
            <ProgressCard
              label={tr(en, "Sampel layak", "Eligible samples")}
              value={m.info?.usable}
              max={350}
              text={(m.info?.usable ?? "—") + " / 350"}
              tone={(m.info?.usable ?? 0) >= 350 ? "success" : "warning"}
            />
            <ProgressCard
              label={tr(en, "Jumlah kelas", "Target classes")}
              value={m.info?.classes.filter((n) => n > 0).length}
              max={2}
              text={
                (m.info?.classes.filter((n) => n > 0).length ?? "—") + " / 2"
              }
              tone={
                (m.info?.classes.filter((n) => n > 0).length ?? 0) >= 2
                  ? "success"
                  : "warning"
              }
            />
          </div>
          {missing && (
            <p className="inline-actions">
              <a className="button-link" href="#/mermaid/data">
                {tr(en, "Lengkapi data yang kurang", "Complete missing data")}
              </a>
            </p>
          )}
          <p className="muted small">
            {done} / {checklist.length}{" "}
            {tr(en, "langkah kesiapan selesai.", "readiness steps complete.")}
          </p>
          <details className="tech">
            <summary>
              {tr(en, "Lihat daftar kesiapan", "View readiness checklist")}
            </summary>
            <ul className="checklist compact">
              {checklist.map((c) => (
                <li key={c.key} className={c.ok ? "ok" : ""}>
                  <StatusBadge tone={c.ok ? "success" : "warning"}>
                    {c.ok ? "OK" : tr(en, "Belum", "Pending")}
                  </StatusBadge>
                  <span>
                    {c.label} · <small className="muted">{c.detail}</small>
                  </span>
                </li>
              ))}
            </ul>
          </details>
        </Section>
        <Section
          title={tr(en, "Status mesin", "Engine status")}
          subtitle={tr(
            en,
            "Penjelasan sederhana untuk setiap status.",
            "Plain-language explanation for each status.",
          )}
        >
          <div className="metric-grid">
            <MetricCard
              label={tr(en, "Status mesin", "Engine status")}
              value={
                <StatusBadge tone={statusLabel(m.status, en).tone}>
                  {statusLabel(m.status, en).label}
                </StatusBadge>
              }
            />
            <MetricCard
              label={tr(en, "Aktivitas", "Activity")}
              value={mermaidActivity(state, en).label}
            />
            <MetricCard
              label={tr(en, "Kesiapan model", "Model readiness")}
              value={
                m.active
                  ? tr(en, "Siap bayangan", "Shadow ready")
                  : m.versions.length
                    ? tr(en, "Kandidat", "Candidate")
                    : tr(en, "Belum ada", "None")
              }
            />
            <MetricCard
              label={tr(en, "Model aktif", "Active model")}
              value={m.active ? m.active.slice(0, 8) : "—"}
              sub={tr(
                en,
                "Promosi selalu manual",
                "Promotion is always manual",
              )}
            />
            <MetricCard
              label={tr(en, "Model kandidat", "Candidate model")}
              value={m.candidate ? m.candidate.slice(0, 8) : "—"}
            />
            <MetricCard
              label={tr(en, "Sumber data", "Dataset source")}
              value={translateStatus(m.source, en)}
            />
            <MetricCard
              label={tr(en, "Total sampel", "Historical samples")}
              value={String(m.info?.rows ?? "—")}
            />
            <MetricCard
              label={tr(en, "Sampel layak", "Eligible samples")}
              value={String(m.info?.usable ?? "—")}
            />
            <MetricCard
              label={tr(en, "Sampel ditolak", "Rejected samples")}
              value={String(m.info?.rejected ?? "—")}
            />
            <MetricCard
              label={tr(en, "Pelatihan terakhir", "Last training")}
              value={m.versions[0] ? localTime(m.versions[0].at) : "—"}
            />
            <MetricCard
              label={tr(en, "Latih ulang berikutnya", "Next retraining")}
              value={localTime(m.next)}
            />
            <MetricCard
              label={tr(en, "Prediksi terakhir", "Last prediction")}
              value={localTime(m.latest?.at)}
            />
            <MetricCard
              label={tr(en, "Prediksi dievaluasi", "Evaluated predictions")}
              value={String(m.counts?.outcomes ?? 0)}
            />
            <MetricCard
              label={tr(en, "CPU", "CPU")}
              value={(m.cpuCount ?? "—") + " " + tr(en, "inti", "cores")}
              sub={
                m.job?.cpu !== undefined
                  ? tr(en, "Waktu CPU pekerja ", "Worker CPU time ") +
                    fixed(m.job.cpu, 1) +
                    " s"
                  : undefined
              }
            />
            <MetricCard
              label={tr(en, "RAM tersedia", "Available RAM")}
              value={(m.freeMB ?? "—") + " MB"}
            />
            <MetricCard
              label={tr(en, "Kesehatan pekerja", "Worker health")}
              value={
                m.health?.heartbeat
                  ? tr(en, "Baik", "Healthy")
                  : m.health
                    ? tr(en, "Perlu diperiksa", "Check")
                    : tr(en, "Belum ada heartbeat", "No heartbeat yet")
              }
            />
            <MetricCard
              label={tr(en, "Penjadwal", "Scheduler")}
              value={
                m.paused
                  ? tr(en, "Dijeda", "Paused")
                  : m.auto
                    ? tr(en, "Aktif", "Active")
                    : tr(en, "Manual", "Manual")
              }
            />
            <MetricCard
              label={tr(en, "Mode bayangan", "Shadow mode")}
              value={
                m.shadow ? tr(en, "Aktif", "Active") : tr(en, "Nonaktif", "Off")
              }
            />
            <MetricCard
              label={tr(en, "Belajar otomatis", "Auto learning")}
              value={m.auto ? tr(en, "Aktif", "On") : tr(en, "Nonaktif", "Off")}
            />
            <MetricCard
              label={tr(en, "Latih ulang otomatis", "Auto retraining")}
              value={
                m.retrain ? tr(en, "Aktif", "On") : tr(en, "Nonaktif", "Off")
              }
            />
            <MetricCard
              label={tr(en, "Promosi otomatis", "Auto promotion")}
              value={tr(en, "Nonaktif", "Off")}
            />
          </div>
          <p className="muted small">
            {tr(
              en,
              "Mermaid hanya memprediksi arah sebagai hipotesis bayangan. Tidak ada probabilitas terkalibrasi dan tidak ada jalur order.",
              "Mermaid only predicts direction as a shadow hypothesis. No calibrated probability and no order path.",
            )}
          </p>
        </Section>
      </div>
      <Section title={tr(en, "Tindakan berikutnya", "Next recommended action")}>
        <div className={"action-card tone-" + next.tone}>
          <StatusBadge tone={next.tone}>{next.title}</StatusBadge>
          <p>{next.detail}</p>
        </div>
      </Section>
    </>
  );
}

export function MermaidLogicPage({
  state,
  sub,
  en,
  simple,
  reload,
  memory,
  search,
  act,
  onSearch,
}: {
  state: AppState;
  sub: string;
  en: boolean;
  simple: boolean;
  reload: () => Promise<void>;
  memory: MemoryRow[];
  search: (q: string) => Promise<void>;
  act: (action: string, value?: string) => Promise<void>;
  onSearch: () => void;
}) {
  const holder = signalHolder(state);
  if (sub === "llm")
    return (
      <div className="page page-mermaid">
        <LlmMonitor en={en} holder={holder} />
      </div>
    );
  if (sub === "memory")
    return (
      <div className="page page-mermaid">
        {["overview", "data", "comparison"].includes(sub) && (
          <Costs en={en} compact />
        )}
        <button
          disabled={!state.connected}
          onClick={() => {
            if (
              confirm(
                tr(
                  en,
                  "Impor riwayat demo 30 hari?",
                  "Import 30 days of demo history?",
                ),
              )
            )
              void act("history");
          }}
        >
          {tr(en, "Impor riwayat demo MT5", "Import MT5 demo history")}
        </button>
        <MemoryPanel
          memory={memory}
          en={en}
          simple={simple}
          search={search}
          act={act}
          onSearch={onSearch}
        />
      </div>
    );
  const tab = TAB_INDEX[sub] ?? 0;
  const m = state.mermaid;
  const h = m.history;
  return (
    <div className="page page-mermaid">
      <div className="page-head">
        <div className={tab === 0 ? "mermaid-head" : undefined}>
          {tab === 0 && <MermaidLogo size={56} />}
          <div>
            <h1>{tr(en, "Mermaid Logic", "Mermaid Logic")}</h1>
            <p className="muted">
              {tr(
                en,
                "Pusat pengelolaan kecerdasan lokal. Tetap bayangan dan tanpa order.",
                "Local intelligence management center. Shadow-only and no orders.",
              )}
            </p>
          </div>
        </div>
        <div className="badge-line">
          <StatusBadge tone={m.enabled ? "info" : "danger"}>
            {m.enabled
              ? tr(en, "Mesin lokal aktif", "Local engine active")
              : tr(en, "Mesin nonaktif", "Engine off")}
          </StatusBadge>
          <StatusBadge tone={m.shadow ? "warning" : "neutral"}>
            {tr(en, "Mode bayangan", "Shadow mode")}
          </StatusBadge>
          {holder?.engine === "llm" && (
            <StatusBadge tone="success">
              {tr(
                en,
                `Trading memakai Large Language Mermaid (sumber ${holder.letter}), bukan mesin ini`,
                `Trading uses Large Language Mermaid (source ${holder.letter}), not this engine`,
              )}
            </StatusBadge>
          )}
        </div>
      </div>
      {tab === 0 && <OverviewStats state={state} en={en} />}
      {tab === 1 && (
        <Section
          title={tr(en, "Data & Indikator", "Data & Indicators")}
          subtitle={tr(
            en,
            "Sumber data, unduhan historis, validasi dan progres per kerangka waktu.",
            "Data source, historical download, validation and per-timeframe progress.",
          )}
        >
          <div className="badge-line">
            <span className="muted small">
              {tr(en, "Akumulasi semua kerangka: ", "All-timeframe progress: ")}
              {h ? h.progress + "%" : "—"}
            </span>
            {h?.status && (
              <StatusBadge
                tone={
                  h.status === "complete"
                    ? "success"
                    : h.status === "error"
                      ? "danger"
                      : h.status === "running"
                        ? "info"
                        : "warning"
                }
              >
                {translateStatus(h.status, en)}
              </StatusBadge>
            )}
            {h?.common && (
              <span className="muted small">
                {tr(en, "Jendela bersama: ", "Common window: ")}
                {utcTime(h.common[0])} → {utcTime(h.common[1])}
              </span>
            )}
          </div>
          {!simple && h && (
            <details className="tech">
              <summary>
                {tr(
                  en,
                  "Lihat status mentah akuisisi",
                  "View raw acquisition state",
                )}
              </summary>
              <pre>
                {JSON.stringify(
                  {
                    status: h.status,
                    frame: h.frame,
                    error: h.error,
                    pages: h.pages,
                    added: h.added,
                    recovered: h.recovered,
                  },
                  null,
                  2,
                )}
              </pre>
            </details>
          )}
        </Section>
      )}
      {tab === 2 && (
        <Section
          title={tr(en, "Pelatihan", "Training")}
          subtitle={tr(
            en,
            "Latih kandidat model secara lokal. Promosi model tetap manual.",
            "Train candidate models locally. Model promotion stays manual.",
          )}
        />
      )}
      {tab === 3 && (
        <Section
          title={tr(en, "Perbandingan Model", "Model Comparison")}
          subtitle={tr(
            en,
            "Akurasi prediksi dibedakan dari profitabilitas finansial. Hasil historis dibedakan dari forward.",
            "Prediction accuracy is distinct from financial profitability. Historical results are distinct from forward results.",
          )}
        >
          <p className="muted small">
            {tr(
              en,
              "Nilai — berarti metrik tidak tersedia. Tidak ada metrik yang dikarang. Kandidat tidak pernah dipromosikan otomatis.",
              "A dash means the metric is unavailable. No metrics are invented. Candidates are never promoted automatically.",
            )}
          </p>
        </Section>
      )}
      {tab === 4 && (
        <Section
          title={tr(en, "Prediksi & Evaluasi", "Predictions & Evaluation")}
          subtitle={tr(
            en,
            "Prediksi bayangan dan hasil yang sudah matang.",
            "Shadow predictions and matured outcomes.",
          )}
        />
      )}
      {tab === 5 && (
        <Section
          title={tr(en, "Riwayat Model", "Model History")}
          subtitle={tr(
            en,
            "Semua versi tetap terbatas pada sumber asal. Persetujuan selalu manual.",
            "All versions stay scoped to their source. Approval is always manual.",
          )}
        />
      )}
      {tab !== 6 && (
        <MermaidPanel
          s={state.mermaid}
          en={en}
          tab={tab}
          show={(index) => {
            location.hash = "/mermaid/" + Object.keys(TAB_INDEX)[index];
          }}
          reload={reload}
          hideTabs
        />
      )}
    </div>
  );
}
