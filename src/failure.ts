export type FailureKind =
  | "session"
  | "identity"
  | "stale"
  | "history"
  | "mermaid"
  | "broker"
  | "timestamp"
  | "chart"
  | "storage"
  | "unknown";
export type Failure = {
  kind: FailureKind;
  reason: string;
  message: string;
  hint: string;
  at: number;
};
const RULES: [FailureKind, RegExp][] = [
  ["session", /Sesi tidak tersedia/i],
  ["identity", /ACCOUNT_CHANGED|Identitas demo|Status akun/i],
  ["history", /HISTORY_UNAVAILABLE|INVALID_RATES|INVALID_RANGE/i],
  ["mermaid", /INSUFFICIENT_DATA|MISSING_H1/i],
  ["stale", /STALE|Stale feed|Stale frame|Harga kedaluwarsa/i],
  [
    "timestamp",
    /FUTURE|NO_CLOCK|CLOCK_DRIFT|TICK_MISMATCH|Waktu MT5|Out of order/i,
  ],
  [
    "chart",
    /Template mismatch|Grafik MT5|CHART_UNAVAILABLE|Invalid capture|Desktop disabled/i,
  ],
  [
    "storage",
    /ENOSPC|EBUSY|EACCES|EPERM|SQLITE|database|SIZE_LIMIT|DATA_UNAVAILABLE|UNSAFE_STORAGE|HA_BACKUP_PASSWORD/i,
  ],
  [
    "broker",
    /TERMINAL_REQUIRED|NOT_CONNECTED|ACCOUNT_CHANGED|IPC_TIMEOUT|NO_TICK|Unavailable|Worker failure|Python timeout|Missing bars|Invalid bars|M5 mismatch|Missing feed|Invalid quote|Invalid candle/i,
  ],
];
const TEXT: Record<FailureKind, [string, string]> = {
  session: [
    "Sesi pasar tidak tersedia. Entri diblokir.",
    "Tunggu sesi EURUSD aktif dan tick baru lalu ulangi pemeriksaan.",
  ],
  identity: [
    "Identitas akun demo gagal diverifikasi. Entri diblokir.",
    "Periksa pin login dan server demo USD di .env lalu mulai ulang.",
  ],
  stale: [
    "Data pasar kedaluwarsa. Entri diblokir.",
    "Tunggu tick dan candle baru pada sesi aktif lalu jalankan npm run doctor -- --probe.",
  ],
  history: [
    "Histori tidak dapat dibaca.",
    "Periksa rentang, Max bars in chart dan koneksi MT5 lalu ulangi sinkronisasi.",
  ],
  mermaid: [
    "Data latih belum cukup.",
    "Lengkapi enam timeframe lalu validasi 600 H1, 350 sampel dan dua kelas.",
  ],
  broker: [
    "Koneksi broker gagal. Entri diblokir.",
    "Periksa terminal MT5, sesi demo dan pin akun lalu jalankan npm run doctor -- --probe.",
  ],
  timestamp: [
    "Waktu pasar tidak valid. Entri diblokir.",
    "Periksa jam Windows dan umur tick lalu jalankan npm run doctor -- --probe.",
  ],
  chart: [
    "Grafik tidak tersedia. Entri diblokir.",
    "Periksa template grafik dan HAObserver lalu jalankan npm run doctor.",
  ],
  storage: [
    "Penyimpanan lokal gagal. Entri diblokir.",
    "Periksa kapasitas dan izin data/ lalu jalankan npm run doctor.",
  ],
  unknown: [
    "Pemeriksaan sistem gagal. Entri diblokir.",
    "Jalankan npm run doctor -- --probe.",
  ],
};
export function classify(reason: string): {
  kind: FailureKind;
  reason: string;
  message: string;
  hint: string;
} {
  const kind = RULES.find(([, rule]) => rule.test(reason))?.[0] ?? "unknown";
  const [message, hint] = TEXT[kind];
  const code = reason.match(
    /\b(ACCOUNT_CHANGED|TERMINAL_REQUIRED|NOT_CONNECTED|IPC_TIMEOUT|NO_TICK|FUTURE|NO_CLOCK|CLOCK_DRIFT|TICK_MISMATCH|CHART_UNAVAILABLE|ENOSPC|SQLITE_BUSY|HISTORY_UNAVAILABLE|INVALID_RATES|INVALID_RANGE|INSUFFICIENT_DATA|MISSING_H1|Stale frame (?:D1|H4|H1|M30|M15|M5)|Out of order|Invalid quote|Python timeout|Stale feed)\b/i,
  )?.[0];
  return {
    kind,
    message,
    hint,
    reason: code?.toUpperCase() ?? kind.toUpperCase(),
  };
}
