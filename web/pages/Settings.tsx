import { FeedHealth } from "../FeedHealth.js";
import React, { useEffect, useState } from "react";
import type { AppState, ConfigRow, ConfigView } from "../types.js";
import { EngineHealth } from "../Mermaid.js";
import {
  Section,
  StatusBadge,
  DataTable,
  MetricCard,
  TechnicalDetails,
  EmptyState,
} from "../ui.js";
import {
  localTime,
  tr,
  duration,
  friendlyError,
  translateStatus,
} from "../utils.js";

function ConfigTable({ rows, en }: { rows: ConfigRow[]; en: boolean }) {
  if (rows.length === 0)
    return (
      <EmptyState
        title={tr(
          en,
          "Belum ada konfigurasi untuk bagian ini.",
          "No configuration for this section.",
        )}
      />
    );
  return (
    <div className="config-list">
      {rows.map((r) => (
        <div key={r.label} className="config-row">
          <div className="config-head">
            <strong>{r.label}</strong>
            <StatusBadge tone="neutral">{r.value}</StatusBadge>
          </div>
          <p>{r.description}</p>
          <dl className="kv">
            <div>
              <dt>{tr(en, "Dampak operasional", "Operational impact")}</dt>
              <dd>{r.impact}</dd>
            </div>
            {r.defaultValue !== undefined && (
              <div>
                <dt>{tr(en, "Nilai bawaan", "Default value")}</dt>
                <dd>{r.defaultValue}</dd>
              </div>
            )}
            <div>
              <dt>{tr(en, "Perlu mulai ulang", "Restart required")}</dt>
              <dd>
                {r.restartRequired
                  ? tr(en, "Ya", "Yes")
                  : tr(en, "Tidak", "No")}
              </dd>
            </div>
            <div>
              <dt>
                {tr(en, "Dapat diubah di dasbor", "Editable in dashboard")}
              </dt>
              <dd>{tr(en, "Tidak · baca-saja", "No · read-only")}</dd>
            </div>
          </dl>
        </div>
      ))}
    </div>
  );
}

import { Costs } from "../Costs.js";
export function SettingsPage({
  state,
  sub,
  en,
  simple,
  onLanguage,
  onSimple,
  onReopenGuide,
  act,
}: {
  state: AppState;
  sub: string;
  en: boolean;
  simple: boolean;
  onLanguage: (v: boolean) => void;
  onSimple: (v: boolean) => void;
  onReopenGuide: () => void;
  act: (action: string, value?: string) => Promise<void>;
}) {
  const [config, setConfig] = useState<ConfigView | null>(null);
  const [configError, setConfigError] = useState("");
  const [diagnostic, setDiagnostic] = useState<unknown>(null);
  const [diagError, setDiagError] = useState("");
  useEffect(() => {
    let live = true;
    setConfigError("");
    setConfig(null);
    setDiagError("");
    fetch("/api/config?lang=" + (en ? "en" : "id"))
      .then((r) =>
        r.ok ? r.json() : Promise.reject(new Error(String(r.status))),
      )
      .then((x) => {
        if (live) setConfig(x as ConfigView);
      })
      .catch(() => {
        if (live)
          setConfigError(
            en
              ? "Configuration view unavailable."
              : "Tampilan konfigurasi belum tersedia.",
          );
      });
    return () => {
      live = false;
    };
  }, [en]);
  const group = (name: string) =>
    (config?.rows ?? []).filter((r) => r.group === name);
  const inspection = state.workspace.inspection;

  async function runDiagnostics() {
    setDiagError("");
    try {
      const r = await fetch("/api/diagnostics");
      if (!r.ok) throw new Error(String(r.status));
      setDiagnostic(await r.json());
    } catch {
      setDiagError(
        en ? "Diagnostics unavailable." : "Diagnostik belum tersedia.",
      );
    }
  }

  const health = state.reliability;
  const causes =
    health?.rows.filter(
      (i) =>
        ["ACTIVE", "RECOVERING"].includes(i.status) &&
        ["runtime", "stream", "charts", "maintenance"].includes(i.source),
    ) ?? [];
  const unavailable = tr(en, "Belum tersedia", "Unavailable");
  const reliability = (
    <Section title={tr(en, "Keandalan koneksi", "Connection reliability")}>
      <FeedHealth state={state} en={en} />
      <dl className="kv">
        {[
          [
            tr(en, "Siklus MT5", "MT5 observation"),
            state.connected
              ? tr(en, "Terhubung", "Connected")
              : tr(en, "Belum terverifikasi", "Unverified"),
          ],
          [
            tr(en, "Koneksi terakhir berhasil", "Last successful connection"),
            health?.success ? localTime(health.success) : unavailable,
          ],
          [
            tr(en, "Kegagalan terakhir", "Last failed poll"),
            health?.failure ? localTime(health.failure) : unavailable,
          ],
          [
            tr(en, "Pemulihan terakhir", "Last recovery"),
            health?.recovery ? localTime(health.recovery) : unavailable,
          ],
          [
            tr(en, "Pemeriksaan gagal hari ini", "Failed polls today"),
            health?.attempts ?? unavailable,
          ],
          [
            tr(
              en,
              "Durasi gangguan terakhir terukur",
              "Last measured downtime",
            ),
            health?.downtime == null ? unavailable : duration(health.downtime),
          ],
          [
            tr(en, "Penyebab aktif", "Current causes"),
            causes.map((i) => friendlyError(i.reason, en).what).join(" · ") ||
              tr(en, "Tidak ada laporan aktif", "No active reports"),
          ],
        ].map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
  const diagnosticFields: Record<string, [string, string]> = {
    provider: ["Penyedia", "Provider"],
    openai: ["OpenAI", "OpenAI"],
    chat: ["Percakapan", "Chat"],
    mermaid: ["Mermaid Logic", "Mermaid Logic"],
    at: ["Waktu pemeriksaan", "Checked at"],
    node: ["Node.js", "Node.js"],
    cpu: ["CPU", "CPU"],
    ramFreeMB: ["RAM bebas (MB)", "Free RAM (MB)"],
    ramTotalMB: ["RAM total (MB)", "Total RAM (MB)"],
    diskFreeGB: ["Disk bebas (GB)", "Free disk (GB)"],
    database: ["Basis data", "Database"],
    journal: ["Jurnal", "Journal"],
    mode: ["Mode", "Mode"],
    mt5: ["MT5", "MT5"],
    symbol: ["Simbol", "Symbol"],
    frames: ["Kerangka waktu", "Timeframes"],
    native: ["Grafik asli", "Native charts"],
    ai: ["AI", "AI"],
    aiIssue: ["Kendala AI", "AI issue"],
    mt5Issue: ["Kendala MT5", "MT5 issue"],
    keyConfigured: ["Kunci tersedia", "Key configured"],
    modelConfigured: ["Model diatur", "Model configured"],
    worker: ["Pekerja lokal", "Local worker"],
  };
  function diagnosticValue(k: string, v: unknown): string {
    if (v == null) return unavailable;
    if (typeof v === "boolean")
      return v ? tr(en, "Ya", "Yes") : tr(en, "Tidak", "No");
    if (k === "at") return localTime(Date.parse(String(v)));
    if (Array.isArray(v)) return v.join(", ");
    if (typeof v === "object") {
      const fields = v as Record<string, unknown>;
      const names: Record<string, [string, string]> = {
        enabled: ["Aktif", "Enabled"],
        installed: ["Terpasang", "Installed"],
        status: ["Status", "Status"],
        source: ["Sumber", "Source"],
        shadow: ["Bayangan", "Shadow"],
        execution: ["Eksekusi", "Execution"],
        ipcHeartbeat: ["Respons IPC", "IPC heartbeat"],
        python: ["Python", "Python"],
        trainingReady: ["Siap dilatih", "Ready to train"],
      };
      return (
        Object.entries(names)
          .filter(
            ([key]) => typeof fields[key] !== "object" && fields[key] != null,
          )
          .map(
            ([key, title]) =>
              title[en ? 1 : 0] + " · " + diagnosticValue(key, fields[key]),
          )
          .join(" / ") || unavailable
      );
    }
    return translateStatus(String(v), en);
  }
  const diagnosticsBody = (
    <>
      {reliability}
      <Section
        title={tr(en, "Kesehatan mesin Mermaid", "Mermaid engine health")}
        subtitle={tr(
          en,
          "Nilai dari backend lokal. Tidak ada uji koneksi berbayar.",
          "Values from the local backend. No paid connectivity probe.",
        )}
      >
        <EngineHealth
          s={state.mermaid}
          en={en}
          clock={state.connected ? inspection?.clock?.status : undefined}
        />
        <div className="metric-grid">
          <MetricCard
            label={tr(en, "CPU logis", "Logical CPUs")}
            value={state.health.cpu}
          />
          <MetricCard
            label={tr(en, "RAM terpakai", "RAM in use")}
            value={state.health.ram + "%"}
          />
          <MetricCard
            label={tr(en, "Ruang disk", "Disk space")}
            value={state.health.diskGB + " GB"}
          />
          <MetricCard
            label={tr(en, "Waktu aktif layanan", "Service uptime")}
            value={localTime(Date.now() - state.health.uptime * 1000)}
          />
        </div>
        <div className="inline-actions">
          <button type="button" onClick={() => void runDiagnostics()}>
            {tr(en, "Diagnostik", "Diagnostics")}
          </button>
        </div>
        {diagError && <p className="warn">{diagError}</p>}
        {diagnostic !== null && (
          <>
            <h3>{tr(en, "Ringkasan diagnostik", "Diagnostic summary")}</h3>
            <DataTable
              headers={[
                tr(en, "Komponen", "Component"),
                tr(en, "Status", "Status"),
              ]}
              rows={Object.entries(diagnostic as Record<string, unknown>).map(
                ([key, value]) => [
                  diagnosticFields[key]?.[en ? 1 : 0] ?? key,
                  diagnosticValue(key, value),
                ],
              )}
            />
            {!simple && (
              <TechnicalDetails
                label={tr(en, "Lihat detail teknis", "View technical details")}
                en={en}
                data={diagnostic}
                defaultOpen
              />
            )}
          </>
        )}
      </Section>
      {!simple && (
        <Section
          title={tr(en, "Pemeriksaan lingkungan", "Environment inspection")}
        >
          <TechnicalDetails
            label={tr(en, "Lihat detail teknis", "View technical details")}
            en={en}
            data={state.workspace.inspection}
            defaultOpen
          />
          <TechnicalDetails
            label={tr(en, "Alur kerja", "Workflow")}
            en={en}
            data={{ workflow: state.workspace.workflow, usage: state.usage }}
          />
        </Section>
      )}
    </>
  );

  if (sub === "costs") return <Costs en={en} state={state} />;
  if (sub === "diagnostics")
    return (
      <div className="page">
        <div className="page-head">
          <h1>{tr(en, "Sistem & Diagnostik", "System & Diagnostics")}</h1>
        </div>
        {diagnosticsBody}
      </div>
    );

  if (sub === "backup")
    return (
      <div className="page">
        <Section
          title={tr(en, "Backup & Restore", "Backup & Restore")}
          subtitle={tr(
            en,
            "Cadangan lokal database. Pemulihan dilakukan dari berkas cadangan terpercaya.",
            "Local database backup. Restore uses a trusted backup file.",
          )}
        >
          <div className="inline-actions">
            <button type="button" onClick={() => void act("backup")}>
              {tr(en, "Buat cadangan", "Create backup")}
            </button>
            <button type="button" onClick={() => void act("reports")}>
              {tr(en, "Buat laporan", "Generate reports")}
            </button>
          </div>
          <p className="muted">
            {tr(
              en,
              "Cadangan disimpan di direktori data privat yang diabaikan Git. Pemulihan memerlukan penghentian server dan cadangan tepercaya. Jangan membagikan berkas cadangan karena dapat berisi data pribadi.",
              "Backups are stored in the ignored private data directory. Restore requires a stopped server and a trusted backup. Do not share backup files because they may contain private data.",
            )}
          </p>
          <StatusBadge tone="warning">
            {tr(
              en,
              "Cadangan plaintext kecuali sandi cadangan diatur",
              "Plaintext backup unless a backup password is set",
            )}
          </StatusBadge>
        </Section>
      </div>
    );

  if (sub === "appearance")
    return (
      <div className="page">
        <Section
          title={tr(en, "Tampilan & Bahasa", "Appearance & Language")}
          subtitle={tr(
            en,
            "Preferensi tampilan disimpan di browser ini dan tidak mengubah izin atau batas risiko.",
            "Display preferences are stored in this browser and never change permissions or risk limits.",
          )}
        >
          <div className="pref-row">
            <div>
              <strong>{tr(en, "Mode tampilan", "Presentation mode")}</strong>
              <p className="muted small">
                {tr(
                  en,
                  "Sederhana menampilkan informasi penting. Lanjutan menampilkan bukti teknis dan JSON yang sudah disaring.",
                  "Simple shows essential information. Advanced shows technical evidence and sanitized JSON.",
                )}
              </p>
            </div>
            <div className="segmented">
              <button
                type="button"
                className={simple ? "selected" : ""}
                aria-pressed={simple}
                onClick={() => onSimple(true)}
              >
                {tr(en, "Sederhana", "Simple")}
              </button>
              <button
                type="button"
                className={!simple ? "selected" : ""}
                aria-pressed={!simple}
                onClick={() => onSimple(false)}
              >
                {tr(en, "Lanjutan", "Advanced")}
              </button>
            </div>
          </div>
          <div className="pref-row">
            <div>
              <strong>{tr(en, "Bahasa", "Language")}</strong>
              <p className="muted small">
                {tr(
                  en,
                  "Bahasa Indonesia adalah bawaan.",
                  "Indonesian is the default language.",
                )}
              </p>
            </div>
            <div className="segmented">
              <button
                type="button"
                className={!en ? "selected" : ""}
                aria-pressed={!en}
                onClick={() => onLanguage(false)}
              >
                Indonesia
              </button>
              <button
                type="button"
                className={en ? "selected" : ""}
                aria-pressed={en}
                onClick={() => onLanguage(true)}
              >
                English
              </button>
            </div>
          </div>
          <div className="pref-row">
            <div>
              <strong>{tr(en, "Panduan awal", "Getting started guide")}</strong>
              <p className="muted small">
                {tr(
                  en,
                  "Buka kembali daftar langkah persiapan.",
                  "Reopen the setup checklist.",
                )}
              </p>
            </div>
            <button type="button" onClick={onReopenGuide}>
              {tr(en, "Buka panduan", "Open guide")}
            </button>
          </div>
          <p className="muted small">
            {tr(en, "Zona waktu perangkat: ", "Device timezone: ")}
            {Intl.DateTimeFormat().resolvedOptions().timeZone || "—"}
          </p>
        </Section>
      </div>
    );

  if (sub === "account")
    return (
      <div className="page">
        <Section
          title={tr(en, "Akun & Keamanan", "Account & Security")}
          subtitle={tr(
            en,
            "Akun pemilik lokal dan sesi aman.",
            "Local owner account and secure session.",
          )}
        >
          <dl className="kv">
            <div>
              <dt>{tr(en, "Akun pemilik", "Owner account")}</dt>
              <dd>{tr(en, "Aktif", "Active")}</dd>
            </div>
            <div>
              <dt>{tr(en, "Autentikasi", "Authentication")}</dt>
              <dd>
                {tr(
                  en,
                  "Kata sandi lokal dengan hash scrypt",
                  "Local password with scrypt hash",
                )}
              </dd>
            </div>
            <div>
              <dt>{tr(en, "Sesi", "Session")}</dt>
              <dd>
                {tr(
                  en,
                  "Cookie httpOnly, SameSite strict",
                  "httpOnly cookie, SameSite strict",
                )}
              </dd>
            </div>
            <div>
              <dt>{tr(en, "Alamat akses", "Access address")}</dt>
              <dd>127.0.0.1</dd>
            </div>
            <div>
              <dt>{tr(en, "WebSocket", "WebSocket")}</dt>
              <dd>
                {tr(
                  en,
                  "Terkautentikasi dengan sesi yang sama",
                  "Authenticated with the same session",
                )}
              </dd>
            </div>
          </dl>
          <div className="banner banner-warning">
            <strong>
              {tr(en, "Pemulihan kata sandi", "Password recovery")}
            </strong>
            <p>
              {tr(
                en,
                "Kata sandi tidak dapat diubah dari dasbor. Hentikan server lalu jalankan perintah npm run owner:reset-password di terminal lokal. Kata sandi, hash dan token tidak pernah ditampilkan di sini.",
                "The password cannot be changed from the dashboard. Stop the server and run npm run owner:reset-password in the local terminal. Passwords, hashes and tokens are never shown here.",
              )}
            </p>
          </div>
          {configError && <p className="warn">{configError}</p>}
        </Section>
      </div>
    );

  const map: Record<
    string,
    { group: string; title: string; subtitle: string }
  > = {
    mt5: {
      group: "mt5",
      title: tr(en, "Koneksi MetaTrader 5", "MetaTrader 5 Connection"),
      subtitle: tr(
        en,
        "Konfigurasi koneksi bersifat baca-saja di dasbor.",
        "Connection configuration is read-only in the dashboard.",
      ),
    },
    risk: {
      group: "risk",
      title: tr(en, "Risiko & Modal", "Risk & Capital"),
      subtitle: tr(
        en,
        "Batas risiko tidak dapat diubah dari dasbor.",
        "Risk limits cannot be changed from the dashboard.",
      ),
    },
    strategy: {
      group: "strategy",
      title: tr(en, "Parameter Strategi", "Strategy Parameters"),
      subtitle: tr(
        en,
        "Parameter yang dipakai analisis deterministik.",
        "Parameters used by deterministic analysis.",
      ),
    },
    mermaid: {
      group: "mermaid",
      title: tr(en, "Konfigurasi Mermaid", "Mermaid Configuration"),
      subtitle: tr(
        en,
        "Mesin lokal tetap bayangan dan tanpa order.",
        "The local engine stays shadow-only and cannot order.",
      ),
    },
    notifications: {
      group: "notifications",
      title: tr(en, "Notifikasi", "Notifications"),
      subtitle: tr(
        en,
        "Notifikasi internal di dalam dasbor.",
        "Internal notifications inside the dashboard.",
      ),
    },
    desktop: {
      group: "desktop",
      title: tr(en, "Otomatisasi Desktop", "Desktop Automation"),
      subtitle: tr(
        en,
        "Tangkapan layar dan fokus jendela yang disetujui.",
        "Approved screenshots and window focus.",
      ),
    },
    advanced: {
      group: "advanced",
      title: tr(en, "Pengaturan Lanjutan", "Advanced Settings"),
      subtitle: tr(
        en,
        "Nilai lanjutan baca-saja. Rahasia tidak ditampilkan.",
        "Read-only advanced values. Secrets are never shown.",
      ),
    },
  };
  const current = map[sub] ?? map.mt5;
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{current.title}</h1>
          <p className="muted">{current.subtitle}</p>
        </div>
      </div>
      {sub === "mt5" && (
        <Section
          title={tr(en, "Status koneksi saat ini", "Current connection status")}
        >
          <dl className="kv">
            <div>
              <dt>{tr(en, "Terminal MT5", "MT5 terminal")}</dt>
              <dd>
                {state.terminalAvailable == null
                  ? unavailable
                  : state.terminalAvailable
                    ? tr(en, "Terdeteksi", "Detected")
                    : tr(en, "Tidak terdeteksi", "Not detected")}
              </dd>
            </div>
            <div>
              <dt>{tr(en, "Koneksi broker", "Broker connectivity")}</dt>
              <dd>
                {state.brokerConnected
                  ? tr(en, "Terhubung", "Connected")
                  : state.brokerConnected === false
                    ? tr(en, "Terputus", "Disconnected")
                    : tr(en, "Belum terverifikasi", "Unverified")}
              </dd>
            </div>
            <div>
              <dt>{tr(en, "Identitas akun", "Account identity")}</dt>
              <dd>
                {inspection?.identity
                  ? tr(en, "Sesuai", "Verified")
                  : tr(en, "Belum sesuai", "Not verified")}
              </dd>
            </div>
            <div>
              <dt>{tr(en, "Klasifikasi akun", "Account classification")}</dt>
              <dd>{inspection?.classification ?? "—"}</dd>
            </div>
            <div>
              <dt>{tr(en, "Mata uang akun", "Account currency")}</dt>
              <dd>{inspection?.currency ?? "—"}</dd>
            </div>
          </dl>
        </Section>
      )}
      {["mt5", "notifications"].includes(sub) && reliability}
      {sub === "risk" && (
        <Section title={tr(en, "Posisi dan modal", "Positions and capital")}>
          <div className="metric-grid">
            <MetricCard
              label={tr(en, "Mode trading", "Trading mode")}
              value={state.mode}
            />
            <MetricCard
              label={tr(en, "Kontrol operasi", "Operational control")}
              value={translateStatus(state.control, en)}
            />
          </div>
          <p className="muted small">
            {tr(
              en,
              "Tidak ada perubahan batas risiko yang dapat dilakukan dari dasbor.",
              "No risk limit changes can be made from the dashboard.",
            )}
          </p>
        </Section>
      )}
      {sub === "advanced" && diagnosticsBody}
      <Section
        title={tr(en, "Nilai konfigurasi", "Configuration values")}
        subtitle={tr(
          en,
          "Baca-saja. Ubah berkas .env lokal lalu mulai ulang server bila perlu.",
          "Read-only. Edit the local .env file then restart the server when needed.",
        )}
      >
        {configError && (
          <p className="warn" role="alert">
            {configError}
          </p>
        )}
        {!config && !configError && (
          <p className="muted">
            {tr(en, "Memuat konfigurasi...", "Loading configuration...")}
          </p>
        )}
        {config && (
          <>
            <p className="muted small">{config.note}</p>
            <ConfigTable
              rows={
                sub === "advanced"
                  ? [...group("system"), ...group("advanced")]
                  : group(current.group)
              }
              en={en}
            />
            {!simple && (
              <TechnicalDetails
                label={tr(en, "Lihat detail teknis", "View technical details")}
                en={en}
                data={config.rows}
              />
            )}
          </>
        )}
      </Section>
    </div>
  );
}
