import { legacy, label, messages } from "../src/messages.js";
import type { Incident } from "../src/incidents.js";
export const locale = () =>
  typeof localStorage !== "undefined" && localStorage.lang === "en"
    ? "en-US"
    : "id-ID";
export const fixed = (n: number, d: number) =>
  n.toLocaleString(locale(), {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
    useGrouping: false,
  });
import type { AppState, EventRow, Tone } from "./types.js";

export const tr = (en: boolean, id: string, eng: string) => (en ? eng : id);

export function price(value: number | undefined | null, symbol = "EURUSD") {
  if (value === undefined || value === null || !Number.isFinite(value))
    return "—";
  const digits = symbol.includes("JPY") ? 3 : symbol.startsWith("XAU") ? 2 : 5;
  return fixed(value, digits);
}

export function money(value: number | undefined | null, digits = 2) {
  if (value === undefined || value === null || !Number.isFinite(value))
    return "—";
  return new Intl.NumberFormat(locale(), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function number(value: number | undefined | null, digits = 2) {
  if (value === undefined || value === null || !Number.isFinite(value))
    return "—";
  return fixed(value, digits);
}

export function pct(value: number | undefined | null, digits = 1) {
  if (value === undefined || value === null || !Number.isFinite(value))
    return "—";
  return fixed(value, digits) + "%";
}

export function localTime(ms?: number | null) {
  if (!ms || !Number.isFinite(ms)) return "—";
  return new Date(ms).toLocaleString(locale(), { timeZoneName: "short" });
}

export function clockTime(ms?: number | null) {
  if (!ms || !Number.isFinite(ms)) return "—";
  return new Date(ms).toLocaleTimeString(locale(), { timeZoneName: "short" });
}

export function utcTime(ms?: number | null) {
  if (!ms || !Number.isFinite(ms)) return "—";
  return new Date(ms).toISOString().replace("T", " ").slice(0, 19) + " UTC";
}

export function duration(ms?: number | null) {
  if (ms === undefined || ms === null || !Number.isFinite(ms) || ms < 0)
    return "—";
  const s = Math.floor(ms / 1000);
  const en = locale() === "en-US";
  if (s < 60) return s + (en ? " s" : " dtk");
  const m = Math.floor(s / 60),
    h = Math.floor(m / 60);
  return (
    (h ? h + (en ? " h " : " jam ") : "") + (m % 60) + (en ? " min" : " mnt")
  );
}

export function maskAccount(value?: string | null) {
  if (!value) return "—";
  if (/[•*]/.test(value)) return value;
  if (value.length <= 4) return "••••" + value.slice(-2);
  return "••••" + value.slice(-4);
}

export function statusMeta(code?: string | null) {
  const c = (code ?? "").toUpperCase();
  if (
    [
      "SHADOW_READY",
      "READY",
      "OK",
      "CURRENT",
      "CONNECTED",
      "VERIFIED",
      "APPROVED",
      "RUNNING",
      "HEALTHY",
      "SUCCESS",
    ].includes(c)
  )
    return { tone: "success" as Tone, label: c };
  if (
    [
      "INSUFFICIENT_DATA",
      "UNTRAINED",
      "WAIT",
      "PAUSED",
      "CANDIDATE_ONLY",
      "PENDING",
      "STALE_DATA",
      "IDLE",
      "CHECK_INTEGRITY",
      "TRAINING",
      "VALIDATING",
      "COMPARING",
      "COLLECTING",
      "DISABLED",
    ].includes(c)
  )
    return { tone: "warning" as Tone, label: c };
  if (
    [
      "FAILED",
      "BLOCKED",
      "DISCONNECTED",
      "ACCOUNT_MISMATCH",
      "MODEL_UNAVAILABLE",
      "ERROR",
      "TIMEOUT",
      "LOW_MEMORY",
      "WORKER_UNAVAILABLE",
      "EMERGENCY_STOPPED",
      "STOPPED",
      "CANCELLED",
      "REJECT_TRADE",
      "INVALID",
      "DEGRADED",
      "UNAVAILABLE",
    ].includes(c)
  )
    return { tone: "danger" as Tone, label: c };
  return { tone: "neutral" as Tone, label: c || "—" };
}

export function translateStatus(code: string | undefined | null, en: boolean) {
  const c = (code ?? "").toUpperCase();
  const map: Record<string, [string, string]> = {
    VISUAL: ["Konflik grafik", "Chart conflict"],
    STRUCTURE: [
      "Struktur harga tidak mendukung",
      "Price structure does not support entry",
    ],
    EXPOSURE: ["Eksposur sudah ada", "Existing exposure"],
    SPREAD: ["Spread terlalu besar", "Spread too wide"],
    HOLD: ["Pertahankan", "Hold"],
    STALE: ["Data lama", "Stale data"],
    "AWAITING VERIFIED QUOTE": [
      "Menunggu harga terverifikasi",
      "Awaiting verified quote",
    ],
    "TERMINAL SESSION PROJECTION": [
      "Proyeksi sesi terminal",
      "Terminal session projection",
    ],
    "HISTORICAL SESSION PROJECTION": [
      "Proyeksi sesi historis",
      "Historical session projection",
    ],
    "SYNTHETIC UTC": ["Simulasi UTC", "Synthetic UTC"],
    "OWNER UTC DECLARATION": ["Deklarasi UTC pemilik", "Owner UTC declaration"],
    "MT5 NONAKTIF": ["MT5 nonaktif", "MT5 disabled"],
    "CONFIGURE EXPECTED DEMO LOGIN AND SERVER": [
      "Atur pin akun dan server demo",
      "Configure expected demo login and server",
    ],
    "BACKFILL-PAUSE": ["Pengunduhan dijeda", "Download paused"],
    "BACKFILL-CANCEL": ["Pengunduhan dibatalkan", "Download cancelled"],
    MODEL_INTEGRITY: ["Integritas model gagal", "Model integrity failed"],
    MODEL_INCOMPATIBLE: ["Model tidak kompatibel", "Incompatible model"],
    DEPENDENCIES: ["Pustaka belum tersedia", "Dependencies missing"],
    RUN_MERMAID_SETUP: [
      "Jalankan npm run mermaid:setup",
      "Run npm run mermaid:setup",
    ],
    BUSY: ["Pekerja sibuk", "Worker busy"],
    UNCHANGED_DATA: ["Data tidak berubah", "Data unchanged"],
    FEATURE_MISMATCH: ["Fitur berbeda", "Feature mismatch"],
    CONFLICTING_CANDLE: [
      "Nilai candle bertentangan",
      "Conflicting candle values",
    ],
    LOW_DISK: ["Ruang tidak cukup", "Insufficient space"],
    INVALID_TIME_OR_OHLC: [
      "Waktu atau harga tidak valid",
      "Invalid time or OHLC",
    ],
    "HISTORY-CHECK": ["Periksa histori", "History check"],
    "HISTORY-SYNC": ["Sinkronisasi", "History sync"],
    "HISTORY-REPAIR": ["Perbaikan histori", "History repair"],
    BACKFILL: ["Unduh histori", "History download"],
    INSPECT_ENVIRONMENT: ["Periksa lingkungan", "Inspect environment"],
    PREPARE_WORKSPACE: ["Siapkan ruang kerja", "Prepare workspace"],
    VERIFY_CHART_CONFIGURATION: [
      "Periksa konfigurasi grafik",
      "Verify chart settings",
    ],
    COLLECT_MARKET_DATA: ["Ambil data pasar", "Collect market data"],
    CALCULATE_INDICATORS: ["Hitung indikator", "Calculate indicators"],
    CAPTURE_AND_ANALYZE_CHARTS: [
      "Ambil dan analisis grafik",
      "Capture and analyze charts",
    ],
    ANALYZE_MULTIPLE_TIMEFRAMES: [
      "Analisis lintas kerangka waktu",
      "Analyze timeframes",
    ],
    RETRIEVE_HISTORICAL_MEMORY: ["Baca memori historis", "Retrieve history"],
    GENERATE_MARKET_ANALYSIS: ["Analisis pasar", "Market analysis"],
    GENERATE_TRADING_PLAN: ["Susun rencana", "Prepare plan"],
    VALIDATE_RISK: ["Validasi risiko", "Validate risk"],
    EXECUTE_OR_WAIT: ["Periksa izin atau tunggu", "Check permissions or wait"],
    VERIFY_EXECUTION: ["Verifikasi pelaksanaan", "Verify execution"],
    MONITOR_POSITION: ["Pantau posisi", "Monitor position"],
    EVALUATE_OUTCOME: ["Evaluasi hasil", "Evaluate outcome"],
    CONSOLIDATE_MEMORY: ["Gabungkan memori", "Consolidate memory"],
    SCHEDULE_NEXT_OBSERVATION: [
      "Jadwalkan observasi berikutnya",
      "Schedule next observation",
    ],
    ACTIVE: ["Aktif", "Active"],
    RECOVERING: ["Memeriksa pemulihan", "Recovering"],
    RESOLVED: ["Pulih", "Resolved"],
    HISTORICAL: ["Riwayat", "Historical"],
    UNKNOWN: ["Belum diketahui", "Unknown"],
    COMPLETE: ["Selesai", "Complete"],
    OBSERVED: ["Observasi", "Observed"],
    SYNTHETIC: ["Sintetis", "Synthetic"],
    ARCHIVE: ["Arsip", "Archive"],
    IMPORT: ["Impor", "Import"],
    TRAIN: ["Pelatihan", "Training"],
    VALIDATE: ["Validasi", "Validation"],
    COMPARE: ["Perbandingan", "Comparison"],
    COLLECT: ["Pengumpulan", "Collection"],
    EVALUATE: ["Evaluasi", "Evaluation"],
    PREDICT: ["Prediksi", "Prediction"],
    DOCTOR: ["Diagnostik", "Diagnostics"],
    ADVANCE: ["Majukan", "Advance"],
    PROMOTE: ["Persetujuan bayangan", "Shadow approval"],
    ROLLBACK: ["Pemulihan versi", "Rollback"],
    CAPITAL: ["Modal tidak cukup", "Insufficient capital"],
    REWARD: ["Imbalan bersih terlalu rendah", "Net reward too low"],
    LIMIT: ["Batas risiko", "Risk limit"],
    COOLDOWN: ["Masa tunggu", "Cooldown"],
    SESSION: ["Sesi tutup", "Session closed"],
    STOP: ["Jarak stop", "Stop distance"],
    DUPLICATE: ["Posisi ganda", "Duplicate position"],
    MARGIN: ["Margin tidak cukup", "Insufficient margin"],
    OVERLAP: ["Tumpang tindih", "Overlap"],
    SHADOW_READY: ["Siap bayangan", "Shadow ready"],
    READY: ["Siap", "Ready"],
    OK: ["Baik", "OK"],
    CURRENT: ["Terkini", "Current"],
    CONNECTED: ["Terhubung", "Connected"],
    VERIFIED: ["Terverifikasi", "Verified"],
    APPROVED: ["Disetujui", "Approved"],
    RUNNING: ["Berjalan", "Running"],
    INSUFFICIENT_DATA: ["Data belum mencukupi", "Insufficient data"],
    UNTRAINED: ["Belum terlatih", "Untrained"],
    WAIT: ["Menunggu", "Wait"],
    PAUSED: ["Dijeda", "Paused"],
    CANDIDATE_ONLY: ["Kandidat menunggu validasi", "Candidate only"],
    PENDING: ["Menunggu", "Pending"],
    STALE_DATA: ["Data harga lama", "Stale data"],
    IDLE: ["Diam", "Idle"],
    CHECK_INTEGRITY: ["Periksa integritas model", "Check integrity"],
    TRAINING: ["Melatih model", "Training"],
    VALIDATING: ["Memvalidasi dataset", "Validating"],
    COMPARING: ["Membandingkan model", "Comparing"],
    COLLECTING: ["Mengumpulkan data", "Collecting"],
    DISABLED: ["Nonaktif", "Disabled"],
    FAILED: ["Gagal", "Failed"],
    BLOCKED: ["Diblokir", "Blocked"],
    DISCONNECTED: ["Terputus", "Disconnected"],
    ACCOUNT_MISMATCH: ["Akun tidak cocok", "Account mismatch"],
    MODEL_UNAVAILABLE: ["Model tidak tersedia", "Model unavailable"],
    ERROR: ["Terjadi gangguan", "Error"],
    TIMEOUT: ["Waktu habis", "Timeout"],
    LOW_MEMORY: ["Memori rendah", "Low memory"],
    WORKER_UNAVAILABLE: ["Pekerja tidak tersedia", "Worker unavailable"],
    EMERGENCY_STOPPED: ["Dihentikan darurat", "Emergency stopped"],
    STOPPED: ["Dihentikan", "Stopped"],
    CANCELLED: ["Dibatalkan", "Cancelled"],
    REJECT_TRADE: ["Transaksi ditolak", "Trade rejected"],
    INVALID: ["Tidak valid", "Invalid"],
    DEGRADED: ["Hasil menurun", "Degraded"],
    UNAVAILABLE: ["Belum tersedia", "Unavailable"],
    DEMO: ["Akun demo", "Demo account"],
    OBSERVER: ["Observer", "Observer"],
    PAPER: ["Paper", "Paper"],
    BOOTSTRAP: ["Konfigurasi awal", "Bootstrap"],
    DISABLED_OPENAI: ["OpenAI nonaktif", "OpenAI disabled"],
    LIVE_DISABLED: ["Live dinonaktifkan", "Live disabled"],
  };
  const hit = map[c];
  return hit
    ? en
      ? hit[1]
      : hit[0]
    : messages[c] || /^(CHART_CONFLICT|INVALID_BARS|MISSING_BARS)_/.test(c)
      ? label(c, en)
      : code || "—";
}

export function friendlyError(code: string | undefined | null, en: boolean) {
  const c = (code ?? "").toUpperCase();
  const known =
    messages[c] || /^(CHART_CONFLICT|INVALID_BARS|MISSING_BARS)_/.test(c)
      ? c
      : c.startsWith("STALE FRAME ")
        ? "STALE"
        : c.startsWith("SQLITE") || c === "ENOSPC"
          ? "STORAGE"
          : c === "CHART_UNAVAILABLE"
            ? "CHART"
            : c === "OUT OF ORDER"
              ? "TIMESTAMP"
              : "";
  if (known) {
    const next =
      known === "ACCOUNT_CHANGED"
        ? tr(
            en,
            "Periksa pin akun demo USD dan server.",
            "Check the USD demo account and server pins.",
          )
        : ["STORAGE", "ENOSPC", "SQLITE_BUSY"].includes(known)
          ? tr(
              en,
              "Periksa ruang dan izin data.",
              "Check disk space and data permissions.",
            )
          : [
                "WORKER_INTERRUPTED",
                "WORKER_TIMEOUT",
                "IPC_TIMEOUT",
                "PYTHON TIMEOUT",
              ].includes(known)
            ? tr(
                en,
                "Periksa pekerja Python dan SDK di diagnostik lokal.",
                "Check the Python worker and SDK in local diagnostics.",
              )
            : known === "NOT_CONNECTED"
              ? tr(
                  en,
                  "Periksa sesi demo dan koneksi terminal ke broker.",
                  "Check the demo session and terminal connection to the broker.",
                )
              : known === "STREAM"
                ? tr(
                    en,
                    "Periksa layanan lokal. Sambungan dicoba ulang.",
                    "Check the local service. Reconnection is automatic.",
                  )
                : known === "CLOCK_DRIFT"
                  ? tr(
                      en,
                      "Buka Settings Windows, Time & language, Date & time, lalu tekan Sync now. Aplikasi memeriksa ulang sendiri dalam sekitar satu menit.",
                      "Open Windows Settings, Time & language, Date & time, then press Sync now. The app rechecks by itself within about a minute.",
                    )
                  : known === "TERMINAL_REQUIRED"
                    ? tr(
                        en,
                        "Periksa jalur dan jumlah terminal MT5.",
                        "Check the MT5 path and running terminal count.",
                      )
                    : known === "STALE" || known === "SESSION"
                      ? tr(
                          en,
                          "Tunggu sesi aktif dan tick baru.",
                          "Wait for an open session and fresh tick.",
                        )
                      : tr(
                          en,
                          "Periksa diagnostik lokal, jam dan HAObserver.",
                          "Check local diagnostics, clock and HAObserver.",
                        );
    return {
      what: label(known, en),
      why: label(known, en),
      impact:
        known === "STREAM"
          ? tr(en, "Status dasbor tertunda.", "Dashboard updates delayed.")
          : tr(en, "Entri diblokir.", "Entries blocked."),
      next,
    };
  }
  const map: Record<string, [string, string, string, string]> = {
    DISCONNECTED: [
      "Koneksi MetaTrader 5 terputus.",
      "Terminal tidak merespons atau sesi demo tertutup.",
      "Analisis dan posisi baru diblokir.",
      "Pastikan MetaTrader 5 terbuka dan akun demo aktif.",
    ],
    STALE_DATA: [
      "Data harga MT5 belum diperbarui.",
      "Tick terakhir lebih lama dari batas aman.",
      "Analisis dan pembukaan posisi dihentikan sementara.",
      "Pastikan MetaTrader 5 tetap terbuka dan terhubung.",
    ],
    ACCOUNT_MISMATCH: [
      "Akun yang terhubung tidak sesuai dengan akun yang dikunci.",
      "Nomor akun atau server berbeda dari konfigurasi.",
      "Semua operasi diblokir untuk melindungi akun.",
      "Periksa konfigurasi akun di Pengaturan.",
    ],
    INSUFFICIENT_DATA: [
      "Data historis belum mencukupi.",
      "Jumlah candle atau sampel layak di bawah ambang.",
      "Mermaid belum dapat melatih model.",
      "Lengkapi data historis lalu validasi dataset.",
    ],
    UNTRAINED: [
      "Mermaid belum memiliki model terlatih.",
      "Belum ada kandidat yang selesai dilatih.",
      "Prediksi Mermaid belum tersedia.",
      "Siapkan data lalu latih kandidat.",
    ],
    LOW_MEMORY: [
      "Memori komputer rendah.",
      "RAM tersedia di bawah batas aman.",
      "Pelatihan dan pembaruan ditunda.",
      "Tutup aplikasi lain lalu coba lagi.",
    ],
    MODEL_UNAVAILABLE: [
      "Model Mermaid tidak dapat dimuat.",
      "Berkas model rusak atau tidak cocok.",
      "Prediksi bayangan tidak berjalan.",
      "Periksa integritas atau pulihkan versi sebelumnya.",
    ],
    WORKER_UNAVAILABLE: [
      "Pekerja Mermaid tidak tersedia.",
      "Proses lokal berhenti atau gagal dijalankan.",
      "Pelatihan dan prediksi tertunda.",
      "Periksa diagnostik dan jalankan npm run mermaid:setup bila perlu.",
    ],
    REJECT_TRADE: [
      "Usulan transaksi ditolak.",
      "Validasi risiko tidak menyetujui usulan.",
      "Tidak ada posisi dibuka.",
      "Tinjau alasan validasi risiko.",
    ],
    WAIT: [
      "Belum ada sinyal yang memenuhi syarat.",
      "Tren lintas kerangka waktu belum sepakat.",
      "Sistem menunggu candle berikutnya.",
      "Tidak ada tindakan yang diperlukan.",
    ],
  };
  if (en) {
    const reasons: Record<string, string[]> = {
      DISCONNECTED: [
        "MT5 is offline",
        "No demo feed",
        "Market analysis blocked",
        "Check the demo terminal and connection.",
      ],
      STALE_DATA: [
        "Prices are stale",
        "The last tick is too old",
        "Analysis blocked",
        "Check market hours and the terminal clock.",
      ],
      ACCOUNT_MISMATCH: [
        "Account mismatch",
        "Demo identity differs",
        "Access blocked",
        "Verify the configured demo login and server.",
      ],
      INSUFFICIENT_DATA: [
        "More history needed",
        "Too few eligible samples",
        "Training blocked",
        "Sync closed bars and validate the dataset.",
      ],
      UNTRAINED: [
        "No trained model",
        "No approved version",
        "Predictions unavailable",
        "Validate data and train a candidate.",
      ],
      LOW_MEMORY: [
        "Low memory",
        "Insufficient free RAM",
        "Job deferred",
        "Free memory and retry.",
      ],
      MODEL_UNAVAILABLE: [
        "Model unavailable",
        "No usable artifact",
        "Predictions unavailable",
        "Review model history.",
      ],
      WORKER_UNAVAILABLE: [
        "Worker offline",
        "Local Python unavailable",
        "Training unavailable",
        "Check system diagnostics.",
      ],
      REJECT_TRADE: [
        "Trade rejected",
        "Validation failed",
        "No entry",
        "Review risk checks.",
      ],
      WAIT: [
        "Waiting",
        "Setup incomplete",
        "No entry",
        "Wait for a closed bar.",
      ],
    };
    const [what, why, impact, next] = reasons[c] ?? [
      "Status needs review",
      "Cause unconfirmed",
      "Check affected services",
      "Open system diagnostics.",
    ];
    return { what, why, impact, next };
  }
  const hit = map[c] ?? [
    "Terjadi gangguan pada sistem.",
    "Penyebab belum diketahui.",
    "Operasi terkait diblokir sampai pulih.",
    "Periksa diagnostik sistem.",
  ];
  return { what: hit[0], why: hit[1], impact: hit[2], next: hit[3] };
}

export function statusLabel(
  code: string | undefined | null,
  en: boolean,
): { tone: Tone; label: string } {
  const meta = statusMeta(code);
  return { tone: meta.tone, label: translateStatus(meta.label, en) };
}

export function trendLabel(direction: number | undefined, en: boolean) {
  if (direction === undefined)
    return {
      text: tr(en, "Tidak tersedia", "Unavailable"),
      tone: "neutral" as Tone,
    };
  if (direction > 0)
    return { text: tr(en, "Naik", "Bullish"), tone: "success" as Tone };
  if (direction < 0)
    return { text: tr(en, "Turun", "Bearish"), tone: "danger" as Tone };
  return { text: tr(en, "Mendatar", "Sideways"), tone: "neutral" as Tone };
}

export function describeEvent(
  e: EventRow,
  en: boolean,
): { text: string; tone: Tone } {
  const msg = e.body.message ?? "";
  if (e.kind === "startup" && e.body.restart)
    return { text: label("RESTART", en), tone: "info" };
  if (e.kind === "alert") {
    const parsed = legacy(msg),
      code = String(e.body.code ?? parsed.code);
    const reason = e.body.reason ?? parsed.reason,
      source = e.body.source ?? parsed.source;
    return {
      text: [
        label(code, en),
        source && translateStatus(String(source), en),
        reason &&
          reason !== code &&
          (messages[String(reason)]
            ? label(String(reason), en)
            : translateStatus(String(reason), en)),
      ]
        .filter(Boolean)
        .join(" · "),
      tone: "warning",
    };
  }
  if (e.kind === "failure")
    return {
      text: label(String(e.body.reason), en, String(e.body.kind)),
      tone: "danger",
    };
  if (e.kind === "mermaid")
    return {
      text:
        "Mermaid Logic · " + translateStatus(String(e.body.action ?? ""), en),
      tone: "info",
    };
  const action = e.body.action ?? "";
  if (e.kind === "auth" && e.body.ok === false)
    return { text: tr(en, "Login gagal", "Sign-in failed"), tone: "warning" };
  if (e.kind === "auth")
    return {
      text: tr(en, "Pemilik masuk ke dasbor", "Owner signed in"),
      tone: "info",
    };
  if (e.kind === "startup")
    return {
      text: tr(en, "Layanan Heisenberg dimulai", "Heisenberg service started"),
      tone: "info",
    };
  if (e.kind === "import")
    return {
      text: tr(en, "Riwayat transaksi diimpor", "Transaction history imported"),
      tone: "info",
    };
  if (e.kind === "workspace")
    return {
      text: tr(
        en,
        "Grafik dan indikator MT5 disiapkan",
        "MT5 charts and indicators prepared",
      ),
      tone: "info",
    };
  if (e.kind === "mermaid-shadow")
    return {
      text: tr(
        en,
        "Prediksi bayangan Mermaid dibuat",
        "Mermaid shadow prediction generated",
      ),
      tone: "info",
    };
  if (e.kind === "mermaid-history")
    return {
      text: tr(
        en,
        "Aktivitas data historis diperbarui",
        "Historical data activity updated",
      ),
      tone: "info",
    };
  if (e.kind === "market-analysis")
    return {
      text: tr(
        en,
        "Analisis pasar deterministik selesai",
        "Deterministic market analysis completed",
      ),
      tone: "info",
    };
  if (e.kind === "decision") {
    const a = String(e.body.action ?? "—");
    return {
      text: tr(en, "Keputusan pasar: ", "Market decision: ") + a,
      tone: a === "REJECT_TRADE" ? "warning" : "info",
    };
  }
  if (e.kind === "close")
    return {
      text: tr(en, "Posisi ditutup", "Position closed"),
      tone: "success",
    };
  if (e.kind === "open")
    return { text: tr(en, "Posisi dibuka", "Position opened"), tone: "info" };
  if (e.kind === "control") {
    if (action === "stop")
      return {
        text: tr(en, "Emergency Stop diaktifkan", "Emergency Stop activated"),
        tone: "danger",
      };
    if (action === "pause")
      return {
        text: tr(en, "Operasi dijeda", "Operations paused"),
        tone: "warning",
      };
    if (action === "resume")
      return {
        text: tr(en, "Operasi dilanjutkan", "Operations resumed"),
        tone: "success",
      };
    if (action === "reset")
      return {
        text: tr(
          en,
          "Emergency Stop diatur ke jeda",
          "Emergency Stop reset to pause",
        ),
        tone: "warning",
      };
    return {
      text: tr(en, "Kontrol operasi diubah", "Operational control changed"),
      tone: "info",
    };
  }
  if (e.kind === "failure-recovered")
    return {
      text: tr(
        en,
        "Koneksi dan layanan pulih",
        "Connection and service recovered",
      ),
      tone: "success",
    };
  if (e.kind === "audit")
    return {
      text: tr(en, "Tindakan pemilik dicatat", "Owner action recorded"),
      tone: "info",
    };
  if (e.kind === "experiment")
    return {
      text: tr(
        en,
        "Simulasi/backtest selesai",
        "Simulation/backtest completed",
      ),
      tone: "info",
    };
  if (e.kind === "performance")
    return {
      text: tr(
        en,
        "Statistik performa diperbarui",
        "Performance statistics updated",
      ),
      tone: "info",
    };
  if (e.kind === "capital")
    return {
      text: tr(en, "Pemeriksaan modal selesai", "Capital review completed"),
      tone: "warning",
    };
  if (e.kind === "evaluation")
    return {
      text: tr(
        en,
        "Evaluasi hasil keputusan selesai",
        "Decision outcome evaluation completed",
      ),
      tone: "info",
    };
  if (e.kind === "desktop" || e.kind === "capture")
    return {
      text: tr(en, "Tangkapan desktop MT5", "MT5 desktop capture"),
      tone: "info",
    };
  if (e.kind === "chat" || e.kind === "preference" || e.kind === "manual")
    return {
      text: tr(en, "Catatan pemilik disimpan", "Owner note saved"),
      tone: "info",
    };
  return { text: msg || e.kind, tone: "neutral" };
}

export function significantEvents(
  events: EventRow[],
  en: boolean,
  limit = 10,
  ledger: Incident[] = [],
) {
  const notices = notifications(events, 0, en, ledger);
  const timeline = notices
    .filter((n) => !n.id.startsWith("event-") && n.source !== "stream")
    .map((n) => ({
      id: n.id,
      at: n.at,
      text: translateStatus(n.status, en) + " · " + n.text,
      tone: n.severity,
    }));
  const skip = ["capture", "desktop", "ai", "visual", "evaluation", "audit"];
  const seen = new Set<string>();
  const out: { id: number; at: number; text: string; tone: Tone }[] = [];
  for (const e of events) {
    if (
      skip.includes(e.kind) ||
      e.kind === "failure" ||
      e.kind === "failure-recovered" ||
      ((e.kind === "alert" || e.kind === "control") &&
        !notices.some((n) => n.id === "event-" + e.id))
    )
      continue;
    const d = describeEvent(e, en);
    if (e.kind === "decision" && /WAIT|HOLD/.test(String(e.body.action ?? "")))
      continue;
    const key = e.kind + "|" + d.text;
    if (seen.has(key) && out.some((x) => x.text === d.text)) continue;
    seen.add(key);
    out.push({ id: e.id, at: e.at, ...d });
    if (out.length >= limit) break;
  }
  return [...out, ...timeline].sort((a, b) => b.at - a.at).slice(0, limit);
}

// Historical audit rows have no shared ID. Pair only adjacent, matching
// message templates, and never infer a recovery from elapsed time.
export function notifications(
  events: EventRow[],
  ack: number,
  en: boolean,
  ledger: Incident[] = [],
) {
  const rows = ledger.map((i) => ({ ...i }));
  let previous: EventRow | undefined;
  for (const e of [...events].sort((a, b) => a.id - b.id)) {
    if (e.body.incidentId && ledger.some((i) => i.id === e.body.incidentId))
      continue;
    if (e.kind === "alert" && e.body.incidentId) continue;
    const reason = String(e.body.reason ?? "UNKNOWN"),
      kind = String(e.body.kind ?? "unknown");
    const correlation =
      typeof e.body.incidentId === "string" ? e.body.incidentId : undefined;
    const module =
      typeof e.body.source === "string" ? e.body.source : "runtime";
    const old = rows.findLast(
      (i) =>
        (correlation
          ? i.id === "legacy-event-" + correlation
          : i.id.startsWith("legacy-")) &&
        i.source === module &&
        i.kind === kind &&
        i.reason === reason &&
        !i.recovered &&
        i.first <= e.at,
    );
    const sameLegacy = rows.find(
      (i) =>
        i.id.startsWith("legacy-") &&
        !i.id.startsWith("legacy-event-") &&
        i.reason === reason &&
        i.kind === kind &&
        i.source === module &&
        Math.abs(i.first - e.at) < 1000,
    );
    if (e.kind === "failure") {
      if (sameLegacy) {
        previous = e;
        continue;
      }
      rows.push({
        id: "legacy-event-" + (correlation ?? e.id),
        source: module,
        reason,
        kind,
        first: e.at,
        last: e.at,
        count: 1,
        status: reason === "UNKNOWN" ? "UNKNOWN" : "HISTORICAL",
        severity: "warning",
      });
    } else if (e.kind === "failure-recovered") {
      if (old && old.status === "HISTORICAL" && reason !== "UNKNOWN") {
        old.recovered = e.at;
        old.status = "RESOLVED";
      } else
        rows.push({
          id: "past-" + e.id,
          source: module,
          reason,
          kind,
          first: e.at - Number(e.body.downMs ?? 0),
          last: e.at,
          count: 1,
          status: reason === "UNKNOWN" ? "UNKNOWN" : "RESOLVED",
          recovered: reason === "UNKNOWN" ? undefined : e.at,
          severity: "info",
        });
    } else if (
      (e.kind === "mermaid-history" &&
        ["complete", "backfill-pause", "backfill-cancel"].includes(
          String(e.body.action),
        )) ||
      (e.kind === "mermaid" &&
        !e.body.error &&
        ["promote", "rollback", "compare", "evaluate"].includes(
          String(e.body.action),
        ))
    ) {
      const source = e.kind === "mermaid-history" ? "history" : "mermaid";
      rows.push({
        id: "event-" + e.id,
        source,
        kind: e.kind,
        reason: String(e.body.action),
        first: e.at,
        last: e.at,
        count: 1,
        status: "HISTORICAL",
        severity: "info",
      });
    } else if (
      e.kind === "alert" ||
      e.kind === "control" ||
      (e.kind === "startup" && e.body.restart)
    ) {
      const code =
        e.kind === "alert"
          ? String(e.body.code ?? legacy(String(e.body.message)).code)
          : e.kind === "startup"
            ? "RESTART"
            : String(e.body.action);
      if (
        previous?.kind === "failure" &&
        previous.id + 1 === e.id &&
        e.kind === "alert" &&
        e.at >= previous.at &&
        e.at - previous.at <= 1000 &&
        (label(String(previous.body.kind), false) === e.body.message ||
          (previous.body.kind === "broker" && code === "NOT_CONNECTED"))
      )
        continue;
      if (
        e.kind === "control" &&
        !["stop", "pause", "resume", "reset"].includes(code)
      )
        continue;
      if (
        e.kind === "control" &&
        ledger.some(
          (i) =>
            i.source === "emergency" &&
            ((code === "stop" && e.at >= i.first && e.at <= i.last + 1000) ||
              (code === "reset" &&
                e.body.old === "stopped" &&
                i.recovered !== undefined &&
                e.at >= i.recovered &&
                e.at <= i.recovered + 1000)),
        )
      )
        continue;
      rows.push({
        id: "event-" + e.id,
        source: /MERMAID|ML_|CANDIDATE|JOB|DRIFT/.test(code)
          ? "mermaid"
          : e.kind,
        reason: code,
        kind: code,
        first: e.at,
        last: e.at,
        count: 1,
        status: "HISTORICAL",
        severity: "info",
      });
    }
    previous = e;
  }
  return rows
    .map((i) => {
      const active = ["ACTIVE", "RECOVERING"].includes(i.status),
        at = i.recovered ?? i.last;
      const event = i.id.startsWith("event-")
        ? events.find((e) => "event-" + e.id === i.id)
        : undefined;
      const isHistory = i.source.startsWith("history"),
        ml = i.source.startsWith("mermaid");
      const link = i.reason.startsWith("COST_")
        ? "#/settings/costs"
        : isHistory || i.reason === "MERMAID"
          ? "#/mermaid/data"
          : ml
            ? i.reason === "CANDIDATE"
              ? "#/mermaid/history"
              : "#/mermaid/training"
            : ["control", "emergency"].includes(i.source)
              ? "#/dashboard"
              : i.reason === "ACCOUNT_CHANGED"
                ? "#/settings/mt5"
                : i.source === "charts"
                  ? "#/trading/chart"
                  : "#/settings/diagnostics";
      const error = friendlyError(i.reason, en);
      const description = event
        ? event.kind === "mermaid-history"
          ? tr(en, "Histori", "History") + " · " + translateStatus(i.reason, en)
          : describeEvent(event, en).text
        : ml
          ? [
              translateStatus(i.source.split(":")[1], en),
              translateStatus(i.source.split(":")[2], en),
              translateStatus(i.reason, en),
            ].join(" · ")
          : messages[i.reason] ||
              /^(CHART_CONFLICT|INVALID_BARS|MISSING_BARS)_/.test(i.reason)
            ? label(i.reason, en)
            : i.kind === "stale"
              ? label("STALE", en) + " " + (i.reason.split(" ")[2] ?? "")
              : label(i.kind, en, "UNKNOWN");
      // Separate the original cause from any present-tense safety impact.
      const text =
        i.source === "emergency" && i.recovered
          ? tr(
              en,
              "Penghentian darurat direset ke jeda.",
              "Emergency stop reset to pause.",
            )
          : description.replace(
              / (Entries (are )?blocked|Entri (diblokir|dinonaktifkan))\.$/,
              "",
            );
      const severity: Tone = i.recovered
        ? "success"
        : active
          ? i.severity
          : [
                "PROTECTION",
                "MISMATCH",
                "stop",
                "CAPITAL",
                "CHART_CONFLICT",
                "JOB_FAILED",
              ].includes(i.reason)
            ? "warning"
            : "info";
      return {
        ...i,
        recoveryOnly: i.id.startsWith("past-"),
        at,
        text,
        severity,
        active,
        link,
        read:
          i.id.startsWith("event-") ||
          i.id.startsWith("legacy-event") ||
          i.id.startsWith("past-")
            ? at <= ack
            : !!i.acknowledged,
        module: isHistory
          ? tr(en, "Histori MT5", "MT5 history")
          : ml
            ? "Mermaid Logic"
            : i.source === "maintenance"
              ? tr(en, "Penyimpanan", "Storage")
              : i.source === "charts"
                ? tr(en, "Grafik", "Charts")
                : i.source === "stream"
                  ? "WebSocket"
                  : i.source === "runtime"
                    ? "MT5"
                    : tr(en, "Sistem", "System"),
        impact: active
          ? isHistory
            ? tr(en, "Sinkronisasi terhenti.", "Sync interrupted.")
            : ml
              ? tr(en, "Pekerjaan gagal.", "Job interrupted.")
              : error.impact
          : "",
        action: active
          ? i.source === "emergency"
            ? tr(
                en,
                "Tinjau keselamatan sebelum mengatur ulang ke jeda.",
                "Review safety before resetting to pause.",
              )
            : isHistory || ml
              ? tr(
                  en,
                  "Periksa data dan ulangi proses.",
                  "Check data and retry.",
                )
              : error.next
          : tr(en, "Tinjau detail terkait.", "Review related details."),
      };
    })
    .sort((a, b) => Number(b.active) - Number(a.active) || b.at - a.at);
}

export function mermaidActivity(
  state: AppState,
  en: boolean,
): { label: string; tone: Tone } {
  const m = state.mermaid;
  if (m.paused) return { label: tr(en, "Dijeda", "Paused"), tone: "warning" };
  if (m.job && !m.job.end) {
    const ops: Record<string, [string, string]> = {
      validate: ["Memvalidasi dataset", "Validating dataset"],
      train: ["Melatih model kandidat", "Training candidate model"],
      compare: ["Membandingkan model", "Comparing models"],
      predict: ["Menganalisis pasar", "Analyzing market"],
      evaluate: ["Mengevaluasi hasil", "Evaluating outcomes"],
      doctor: ["Memeriksa kesiapan mesin", "Checking engine readiness"],
      backfill: ["Mengumpulkan data historis", "Collecting historical data"],
      "history-check": [
        "Memeriksa ketersediaan histori",
        "Checking history availability",
      ],
      "history-sync": [
        "Menyinkronkan data historis",
        "Synchronizing historical data",
      ],
      "history-repair": [
        "Melengkapi data historis",
        "Repairing historical data",
      ],
    };
    const hit = ops[m.job.op] ?? [tr(en, "Sedang memproses", "Processing"), ""];
    return { label: en ? hit[1] : hit[0], tone: "info" };
  }
  if (!state.connected)
    return {
      label: tr(en, "Menunggu koneksi MT5", "Waiting for MT5 connection"),
      tone: "warning",
    };
  if (!m.enabled)
    return {
      label: tr(en, "Terjadi gangguan", "Engine fault"),
      tone: "danger",
    };
  if (m.status === "INSUFFICIENT_DATA")
    return {
      label: tr(en, "Data belum mencukupi", "Insufficient data"),
      tone: "warning",
    };
  if (m.status === "UNTRAINED")
    return { label: tr(en, "Belum terlatih", "Untrained"), tone: "warning" };
  if (m.status === "CANDIDATE_ONLY")
    return {
      label: tr(en, "Menunggu validasi model", "Awaiting model validation"),
      tone: "warning",
    };
  if (m.status === "SHADOW_READY" || m.status === "CHECK_INTEGRITY") {
    if (m.degraded)
      return { label: tr(en, "Terjadi gangguan", "Degraded"), tone: "warning" };
    return {
      label: tr(en, "Menganalisis pasar", "Analyzing market"),
      tone: "info",
    };
  }
  return {
    label: tr(en, "Memantau posisi", "Monitoring positions"),
    tone: "info",
  };
}

export function mermaidExplanation(state: AppState, en: boolean): string {
  const a = state.workspace.analysis;
  const view = a?.views.find((v) => v.key === "H1") ?? a?.views[0];
  if (!view || !a) {
    if (!state.connected) {
      return tr(
        en,
        "Mermaid menunggu data pasar yang terverifikasi.",
        "Mermaid is waiting for verified market data.",
      );
    }
    return tr(
      en,
      "Belum ada analisis pasar yang valid. Mermaid menunggu data berikutnya.",
      "No valid market analysis yet. Mermaid is waiting for the next data.",
    );
  }
  const dir =
    view.direction > 0
      ? en
        ? "bullish"
        : "naik"
      : view.direction < 0
        ? en
          ? "bearish"
          : "bearish"
        : tr(en, "mendatar", "sideways");
  const ema =
    view.fast > view.slow
      ? tr(en, "EMA 20 berada di atas EMA 50", "EMA 20 is above EMA 50")
      : view.fast < view.slow
        ? tr(en, "EMA 20 berada di bawah EMA 50", "EMA 20 is below EMA 50")
        : tr(en, "EMA 20 sejajar dengan EMA 50", "EMA 20 is level with EMA 50");
  const rsi =
    view.rsi >= 70
      ? tr(en, "RSI berada di area jenuh beli", "RSI is in the overbought area")
      : view.rsi <= 30
        ? tr(en, "RSI mendekati area oversold", "RSI is near the oversold area")
        : tr(en, "RSI berada di area netral", "RSI is in the neutral area");
  const next = a.plan.order
    ? tr(
        en,
        "Usulan trading menunggu validasi risiko.",
        "A trade proposal awaits risk validation.",
      )
    : tr(
        en,
        "Mermaid menunggu konfirmasi candle berikutnya.",
        "Mermaid is waiting for the next candle confirmation.",
      );
  return (
    tr(en, "Tren ", "Trend ") +
    state.symbol +
    " " +
    (view.key ?? "H1") +
    " " +
    (view.direction === 0
      ? tr(en, "masih mendatar", "is still sideways")
      : tr(en, "masih ", "is still ") + dir) +
    ". " +
    ema +
    ". " +
    rsi +
    ". " +
    next
  );
}

export type NextAction = {
  title: string;
  detail: string;
  tone: Tone;
  route: string;
  label?: string;
  action?: string;
};

export function recommendedAction(state: AppState, en: boolean): NextAction {
  const { mermaid: m, workspace: w } = state;
  if (state.control === "stopped")
    return {
      title: tr(en, "Emergency Stop aktif", "Emergency Stop is active"),
      detail: tr(
        en,
        "Semua operasi dihentikan. Periksa kondisi lalu atur ke jeda sebelum melanjutkan.",
        "All operations are stopped. Review conditions, then reset to pause before resuming.",
      ),
      tone: "danger",
      route: "#/dashboard",
      label: tr(en, "Lihat status", "View status"),
    };
  const failure = w.failure;
  if (failure) {
    const reason = failure.reason?.toUpperCase() ?? "";
    if (reason.includes("ACCOUNT") || reason.includes("IDENTITY"))
      return {
        title: tr(
          en,
          "Periksa konfigurasi akun",
          "Check account configuration",
        ),
        detail: tr(
          en,
          "Akun MT5 yang terhubung tidak cocok dengan akun yang dikunci.",
          "The connected MT5 account does not match the locked account.",
        ),
        tone: "danger",
        route: "#/settings/mt5",
      };
    return {
      title: friendlyError(failure.reason, en).what,
      detail: friendlyError(failure.reason, en).next,
      tone: "danger",
      route: "#/settings/diagnostics",
    };
  }
  if (!state.connected && m.source === "observed")
    return {
      title: tr(
        en,
        "Periksa koneksi MetaTrader 5",
        "Check the MetaTrader 5 connection",
      ),
      detail: tr(
        en,
        "Buka terminal MT5 dengan akun demo yang benar dan pastikan HAObserver berjalan.",
        "Open MT5 with the correct demo account and make sure HAObserver is running.",
      ),
      tone: "warning",
      route: "#/settings/mt5",
    };
  if (m.job && !m.job.end)
    return {
      title: tr(en, "Lihat progres pelatihan", "View training progress"),
      detail: tr(
        en,
        "Mermaid sedang menjalankan pekerjaan lokal.",
        "Mermaid is running a local job.",
      ),
      tone: "info",
      route: "#/mermaid/training",
    };
  if (m.paused)
    return {
      title: tr(en, "Lanjutkan pembelajaran", "Resume learning"),
      detail: tr(
        en,
        "Pembelajaran otomatis Mermaid dijeda.",
        "Mermaid automatic learning is paused.",
      ),
      tone: "warning",
      route: "#/mermaid/overview",
    };
  if (m.history && ["paused", "error", "running"].includes(m.history.status))
    return {
      title:
        m.history.status === "running"
          ? tr(
              en,
              "Pantau pengunduhan data historis",
              "Monitor historical data download",
            )
          : tr(en, "Lengkapi data historis", "Complete historical data"),
      detail: tr(
        en,
        "Data historis EURUSD belum lengkap untuk pelatihan.",
        "EURUSD historical data is not yet complete for training.",
      ),
      tone: "warning",
      route: "#/mermaid/data",
    };
  if (m.status === "INSUFFICIENT_DATA" || !m.info?.ready) {
    const empty = !m.info;
    return {
      title: tr(en, "Lengkapi data historis", "Complete historical data"),
      detail: empty
        ? tr(
            en,
            "Dataset belum divalidasi. Unduh histori lalu validasi dataset.",
            "The dataset has not been validated. Download history, then validate it.",
          )
        : tr(
            en,
            "Data masih kurang. Gunakan Mermaid Logic → Data & Indikator untuk melengkapi.",
            "More data is needed. Use Mermaid Logic → Data & Indicators to complete it.",
          ),
      tone: "warning",
      route: "#/mermaid/data",
    };
  }
  if (!m.trainingReady && !m.versions.length)
    return {
      title: tr(en, "Periksa kesiapan mesin", "Check engine readiness"),
      detail: tr(
        en,
        "Data siap. Periksa pekerja lokal, RAM dan konfigurasi analisis.",
        "Data ready. Check the local worker, memory and analysis configuration.",
      ),
      tone: "warning",
      route: "#/settings/diagnostics",
    };
  if (!m.versions.length)
    return {
      title: tr(en, "Latih kandidat", "Train candidate"),
      detail: tr(
        en,
        "Dataset siap. Latih model kandidat pertama.",
        "The dataset is ready. Train the first candidate model.",
      ),
      tone: "info",
      route: "#/mermaid/training",
    };
  if (!m.versions[0].checked)
    return {
      title: tr(en, "Bandingkan model", "Compare models"),
      detail: tr(
        en,
        "Kandidat sudah dilatih tetapi belum dibandingkan.",
        "The candidate is trained but not yet compared.",
      ),
      tone: "info",
      route: "#/mermaid/comparison",
    };
  if (m.candidate && m.candidate !== m.active)
    return {
      title: tr(en, "Tinjau hasil validasi", "Review validation results"),
      detail: tr(
        en,
        "Kandidat model siap ditinjau. Promosi tetap manual.",
        "A candidate model is ready for review. Promotion stays manual.",
      ),
      tone: "warning",
      route: "#/mermaid/history",
    };
  if (m.degraded)
    return {
      title: tr(en, "Tinjau hasil prediksi", "Review prediction results"),
      detail: tr(
        en,
        "Mermaid mendeteksi perubahan fitur atau penurunan hasil.",
        "Mermaid detected feature drift or degraded results.",
      ),
      tone: "warning",
      route: "#/mermaid/evaluation",
    };
  if (!w.analysis)
    return {
      title: tr(
        en,
        "Menunggu data pasar berikutnya",
        "Wait for the next market data",
      ),
      detail: tr(
        en,
        "Koneksi aktif. Analisis akan berjalan saat data valid tersedia.",
        "Connection is active. Analysis runs when valid data is available.",
      ),
      tone: "info",
      route: "#/trading/market",
    };
  return {
    title: tr(en, "Tidak ada tindakan yang diperlukan", "No action required"),
    detail: tr(
      en,
      "Sistem berjalan normal dalam mode pengamatan. Mermaid tetap bayangan tanpa order.",
      "The system runs normally in observer mode. Mermaid stays shadow-only with no orders.",
    ),
    tone: "success",
    route: "#/dashboard",
  };
}

export type ReadinessItem = {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
};

export function readinessChecklist(
  state: AppState,
  en: boolean,
): ReadinessItem[] {
  const m = state.mermaid,
    i = m.info,
    h = m.history;
  const inspection = state.workspace.inspection;
  const h1 = h?.counts?.H1,
    h1Target = h?.targets?.H1 ?? 600;
  const classes = i?.classes.filter((n) => n > 0).length ?? 0;
  return [
    {
      key: "mt5",
      label: tr(en, "Koneksi MT5 terverifikasi", "MT5 connection verified"),
      ok: !!state.connected && inspection?.terminal === true,
      detail: state.connected
        ? tr(en, "Terhubung", "Connected")
        : tr(en, "Belum terhubung", "Not connected"),
    },
    {
      key: "demo",
      label: tr(
        en,
        "Akun demo yang benar terverifikasi",
        "Correct demo account verified",
      ),
      ok:
        state.connected &&
        inspection?.identity === true &&
        inspection?.classification === "demo",
      detail: inspection?.classification
        ? String(inspection.classification)
        : tr(en, "Belum ada bukti", "No evidence"),
    },
    {
      key: "history",
      label: tr(en, "Data historis tersedia", "Historical data available"),
      ok: h1 !== undefined && h1 >= 600 && !!h?.common,
      detail:
        tr(en, "Candle H1 ", "H1 candles ") +
        (h1 ?? "—") +
        " / " +
        Math.max(600, h1Target),
    },
    {
      key: "sync",
      label: tr(en, "Kerangka waktu sinkron", "Timeframes synchronized"),
      ok: !!h?.common && h.common.length === 2,
      detail:
        h?.common?.[0] && h?.common?.[1]
          ? utcTime(h.common[0]).slice(0, 10) +
            " → " +
            utcTime(h.common[1]).slice(5, 10)
          : tr(en, "Belum tersedia", "Unavailable"),
    },
    {
      key: "warmup",
      label: tr(
        en,
        "Pemanasan indikator selesai",
        "Indicator warm-up completed",
      ),
      ok: !!i && i.usable > 0,
      detail: i
        ? tr(en, "Ditolak pemanasan ", "Warm-up rejected ") +
          (i.reasons?.warmup ?? 0)
        : tr(en, "Belum divalidasi", "Not validated"),
    },
    {
      key: "h1",
      label: tr(
        en,
        "Minimal candle H1 terpenuhi",
        "Minimum H1 candles satisfied",
      ),
      ok: (i?.rows ?? 0) >= 600,
      detail: (i?.rows ?? "—") + " / 600",
    },
    {
      key: "samples",
      label: tr(
        en,
        "Minimal sampel layak terpenuhi",
        "Minimum eligible samples satisfied",
      ),
      ok: (i?.usable ?? 0) >= 350,
      detail: (i?.usable ?? "—") + " / 350",
    },
    {
      key: "classes",
      label: tr(
        en,
        "Minimal kelas target terpenuhi",
        "Minimum target classes satisfied",
      ),
      ok: classes >= 2,
      detail: (i ? classes : "—") + " / 2",
    },
    {
      key: "quality",
      label: tr(
        en,
        "Validasi mutu data lulus",
        "Data quality validation passed",
      ),
      ok: !!i && i.ready,
      detail: i
        ? i.ready
          ? tr(en, "Lulus", "Passed")
          : tr(en, "Belum lulus", "Not passed")
        : tr(en, "Belum divalidasi", "Not validated"),
    },
    {
      key: "trained",
      label: tr(en, "Model dilatih", "Model trained"),
      ok: m.versions.length > 0,
      detail: m.versions.length
        ? m.versions.length + tr(en, " versi", " versions")
        : tr(en, "Belum ada", "None"),
    },
    {
      key: "validation",
      label: tr(en, "Validasi model selesai", "Model validation completed"),
      ok: !!m.versions[0]?.checked || !!m.active,
      detail: m.versions[0]?.checked
        ? localTime(m.versions[0].checked)
        : m.active
          ? tr(en, "Model aktif tersedia", "Active model available")
          : tr(en, "Belum dibandingkan", "Not compared"),
    },
    {
      key: "owner",
      label: tr(
        en,
        "Persetujuan pemilik bila diperlukan",
        "Owner approval where required",
      ),
      ok: !!m.active,
      detail: m.active
        ? tr(en, "Model bayangan aktif", "Shadow model active")
        : tr(en, "Promosi manual", "Manual promotion"),
    },
    {
      key: "shadow",
      label: tr(
        en,
        "Evaluasi bayangan tersedia",
        "Shadow evaluation available",
      ),
      ok: m.predictionReady || (m.counts?.predictions ?? 0) > 0,
      detail:
        (m.counts?.predictions ?? 0) +
        tr(en, " prediksi · ", " predictions · ") +
        (m.counts?.outcomes ?? 0) +
        tr(en, " hasil", " outcomes"),
    },
  ];
}

export function mermaidDecision(state: AppState, en: boolean) {
  const a = state.workspace.analysis;
  const observed = state.observedMermaid;
  const latest = state.mermaid.latest;
  const view = a?.views.find((v) => v.key === "H1") ?? a?.views[0];
  const plan = a?.plan;
  const proposal = a?.validation.proposal;
  const approved = !!a?.validation.approved && !!proposal;
  return {
    deterministic: a
      ? {
          at: a.analysis.at,
          message: a.analysis.message,
          action: a.action,
          proposed: a.analysis.proposed,
          trend: view?.direction,
        }
      : null,
    prediction:
      state.mermaid.source === "observed"
        ? (observed ?? latest ?? null)
        : (latest ?? null),
    predictionFresh:
      !!observed && state.connected && state.mermaid.predictionReady,
    executionEligible:
      !state.mermaid.shadow &&
      state.mode === "demo" &&
      state.armed &&
      state.connected &&
      state.control === "running" &&
      approved,
    blockers: [
      state.control === "stopped"
        ? tr(en, "Emergency Stop aktif", "Emergency Stop active")
        : null,
      state.control === "paused"
        ? tr(en, "Operasi dijeda", "Operations paused")
        : null,
      !state.connected
        ? tr(en, "Menunggu verifikasi pasar", "Awaiting market verification")
        : null,
      state.mode === "observer"
        ? tr(
            en,
            "Mode observer: order tidak diizinkan",
            "Observer mode: orders are not allowed",
          )
        : null,
      state.mermaid.shadow
        ? tr(
            en,
            "Mermaid mode bayangan: tanpa order",
            "Mermaid shadow mode: no orders",
          )
        : null,
      a && !approved
        ? tr(
            en,
            "Validasi risiko belum menyetujui",
            "Risk validation not approved",
          )
        : null,
    ].filter((x): x is string => !!x),
    view,
    plan,
    proposal,
  };
}

// CSV export with formula-injection protection.
export function csvCell(value: unknown) {
  let s = value === null || value === undefined ? "" : String(value);
  if (typeof value === "string" && /^\s*[=+\-@\t\r\n]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
export function toCsv(headers: string[], rows: unknown[][]) {
  return [
    headers.map(csvCell).join(","),
    ...rows.map((r) => r.map(csvCell).join(",")),
  ].join("\r\n");
}
export function downloadCsv(filename: string, csv: string) {
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// Translate only controlled analysis vocabulary. Stored notes and imports are opaque.
export function marketTerm(term: string | undefined, en: boolean) {
  const terms: Record<string, string> = {
    "arah utama": "primary direction",
    "tren dominan": "dominant trend",
    konfirmasi: "confirmation",
    "waktu masuk": "entry timing",
    penyempurnaan: "refinement",
    konsolidasi: "consolidation",
    "penolakan bawah": "lower rejection",
    "penolakan atas": "upper rejection",
    "jenuh beli": "overbought",
    "jenuh jual": "oversold",
    positif: "positive",
    negatif: "negative",
    meningkat: "rising",
    "menurun/stabil": "falling/stable",
    naik: "up",
    turun: "down",
    netral: "neutral",
    "Harga menembus struktur atau tren berbalik":
      "Price breaks structure or the trend reverses",
  };
  return term ? (en ? (terms[term] ?? term) : term) : "—";
}
export function analysisText(
  a: NonNullable<AppState["workspace"]["analysis"]>["analysis"],
  en: boolean,
) {
  const t = (id: string, eng: string) => tr(en, id, eng);
  return [
    a.instrument +
      " · " +
      localTime(a.at) +
      " · " +
      t("Analisis candle tertutup", "Closed candle analysis"),
    "Bid " +
      price(a.bid) +
      " / Ask " +
      price(a.ask) +
      " · spread " +
      price(a.spread),
    ...a.frames.map((v) =>
      [
        v.key,
        marketTerm(
          v.direction > 0 ? "naik" : v.direction < 0 ? "turun" : "netral",
          en,
        ),
        marketTerm(v.structure, en),
        "EMA 20 " + price(v.fast) + " (Δ " + price(v.fastDistance) + ")",
        "EMA 50 " + price(v.slow) + " (Δ " + price(v.slowDistance) + ")",
        "RSI 14 " + number(v.rsi) + " " + marketTerm(v.momentum, en),
        "ATR 14 " + price(v.atr) + " " + marketTerm(v.volatility, en),
        t("Dukungan", "Support") + " " + price(v.support),
        t("Resistansi", "Resistance") + " " + price(v.resistance),
        marketTerm(v.pattern, en),
      ].join(" · "),
    ),
    t("Prospek", "Outlook") +
      " " +
      marketTerm(a.outlook, en) +
      " · " +
      t("Searah", "Aligned") +
      " " +
      (a.supporting.join(", ") || "—") +
      " · " +
      t("Berlawanan", "Opposed") +
      " " +
      (a.contrary.join(", ") || "—"),
    t(
      "Pembatalan saat arah berubah atau struktur dilanggar. Tinjau pada penutupan M5 berikutnya atau perubahan risiko.",
      "Invalidated by direction change or a structure break. Review at the next M5 close or risk change.",
    ),
  ].join("\n");
}
export function predictionText(
  d: AppState["mermaid"]["latest"] | undefined,
  en: boolean,
) {
  if (!d) return "";
  return (
    "RSI H1 " +
    number(d.rsi) +
    " · " +
    tr(en, "Suara model", "Model votes") +
    " " +
    d.votes
      .map((v) => marketTerm(v > 0 ? "naik" : v < 0 ? "turun" : "netral", en))
      .join(", ") +
    ". " +
    (d.action
      ? tr(en, "Dua atau lebih searah.", "At least two votes agree.")
      : tr(en, "Tidak ada mayoritas arah.", "No directional majority.")) +
    " " +
    tr(
      en,
      "Tanpa probabilitas terkalibrasi. Evaluasi saat H1 berikutnya tutup.",
      "No calibrated probabilities. Evaluate at the next H1 close.",
    )
  );
}

// Gate reasons of the Mermaid position manager come from Python in Indonesian.
// English text for the EN interface; an unknown reason is returned unchanged.
const MODE_EN: Record<string, string> = {
  fixed: "fixed SL / TP",
  breakEven: "break-even",
  trailing: "trailing",
  time: "time limit",
  invalidation: "signal reversal",
};
/** Short name of a model's brain for tables; old manifests lack arch (transformer). */
export function archName(a: string | undefined, en: boolean) {
  if (a === "stack") return en ? "Full chain" : "Rangkaian lengkap";
  if (a === "gru") return "GRU";
  return "Transformer";
}
/** Name of the signal brain from the manifest model config; old manifests lack arch (transformer). */
export function brainName(
  m:
    | { arch?: string; n_layers?: number; gru_hidden?: number }
    | null
    | undefined,
  en: boolean,
) {
  if (m?.arch === "stack")
    return en
      ? `guard + ${m.n_layers ?? 4}-layer transformer x5 + GRU x5 + judge`
      : `penjaga + transformer ${m.n_layers ?? 4} layer x5 + GRU x5 + hakim`;
  if (m?.arch === "gru")
    return en
      ? `GRU recurrent network, ${m.gru_hidden ?? 64} neurons`
      : `jaringan berulang GRU ${m.gru_hidden ?? 64} neuron`;
  return en
    ? `${m?.n_layers ?? "—"}-layer transformer`
    : `transformer ${m?.n_layers ?? "—"} layer`;
}
export function managerReasonEn(r: string) {
  const m = /^titik awal (\d+): (.*)$/.exec(r);
  const prefix = m ? `entry seed ${m[1]}: ` : "";
  const s = m ? m[2] : r;
  let x: RegExpExecArray | null;
  if (
    (x =
      /^ulangan (\d+): (-?[\d.]+) pip tidak mengalahkan (\w+) \((-?[\d.]+) pip\)$/.exec(
        s,
      ))
  )
    return `${prefix}repeat ${x[1]}: ${x[2]} pips does not beat ${MODE_EN[x[3]] ?? x[3]} (${x[4]} pips)`;
  if ((x = /^ulangan (\d+): PF total (\S+) tidak > 1$/.exec(s)))
    return `${prefix}repeat ${x[1]}: total PF ${x[2]} is not above 1`;
  if (
    (x =
      /^ulangan (\d+): lebih baik dari Fixed hanya di (\d+)\/(\d+) periode$/.exec(
        s,
      ))
  )
    return `${prefix}repeat ${x[1]}: beats fixed SL / TP in only ${x[2]} of ${x[3]} periods`;
  if (
    (x =
      /^ulangan (\d+): data latihan terlalu sedikit di sebagian periode$/.exec(
        s,
      ))
  )
    return `${prefix}repeat ${x[1]}: too little training data in some periods`;
  return r;
}
