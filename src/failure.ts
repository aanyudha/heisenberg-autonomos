export type FailureKind =
  | "session"
  | "identity"
  | "stale"
  | "history"
  | "mermaid"
  | "broker"
  | "timestamp"
  | "chart"
  | "eligibility"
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
  ["stale", /NO_NEW_TICK|POLL_DELAY|OUT_OF_ORDER/],
  ["chart", /BARS_UNAVAILABLE|BAR_ALIGNMENT/],
  ["timestamp", /HEARTBEAT_EXPIRED|OFFSET_CHANGED/],
  ["broker", /IPC_FAILURE/],
  ["session", /Sesi tidak tersedia|^SESSION$/i],
  ["eligibility", /TRADING_PERMISSION|Izin transaksi demo/i],
  ["identity", /ACCOUNT_CHANGED|ACCOUNT_STATUS|Identitas demo|Status akun/i],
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
    "Periksa template grafik, posisi chart di bar terbaru dan HAObserver lalu jalankan npm run doctor.",
  ],
  eligibility: [
    "Izin transaksi demo tidak tersedia. Observasi tetap berjalan.",
    "Aktifkan izin algoritmik atau tetap di mode observer. Entri demo diblokir.",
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
  const frame = reason.match(
    /^(Invalid bars|Missing bars) (H1|H4|D1|M5|M15|M30)$/,
  );
  if (frame)
    return {
      kind,
      message,
      hint,
      reason: frame[1].toUpperCase().replace(" ", "_") + "_" + frame[2],
    };
  const code = reason.match(
    /\b(OFFSET_CHANGED|IPC_FAILURE|NO_NEW_TICK|HEARTBEAT_EXPIRED|POLL_DELAY|OUT_OF_ORDER|BARS_UNAVAILABLE|BAR_ALIGNMENT|TRADING_PERMISSION|ACCOUNT_STATUS|ACCOUNT_CHANGED|TERMINAL_REQUIRED|NOT_CONNECTED|IPC_TIMEOUT|NO_TICK|FUTURE|NO_CLOCK|CLOCK_DRIFT|TICK_MISMATCH|CHART_UNAVAILABLE|ENOSPC|SQLITE_BUSY|HISTORY_UNAVAILABLE|INVALID_RATES|INVALID_RANGE|INSUFFICIENT_DATA|MISSING_H1|Stale frame (?:D1|H4|H1|M30|M15|M5)|Out of order|Invalid quote|Python timeout|Stale feed)\b/i,
  )?.[0];
  return {
    kind,
    message,
    hint,
    reason: /Status akun/i.test(reason)
      ? "ACCOUNT_STATUS"
      : /Identitas demo/i.test(reason)
        ? "ACCOUNT_CHANGED"
        : /Izin transaksi demo/i.test(reason)
          ? "TRADING_PERMISSION"
          : /Worker failure/i.test(reason)
          ? "WORKER_INTERRUPTED"
          : /Python timeout/i.test(reason)
            ? "WORKER_TIMEOUT"
            : /Invalid quote|Invalid candle|Missing bars|Invalid bars|M5 mismatch/i.test(
                  reason,
                )
              ? "QUOTE_INVALID"
              : (code?.toUpperCase() ?? kind.toUpperCase()),
  };
}

// inspect() reports simultaneous failures separated by a fixed delimiter.
// Keep only recognised codes. No exception text crosses the audit boundary.
export function causes(error: unknown, clock?: string) {
  const text = error instanceof Error ? error.message : "";
  const result = text
    .replace("Waktu MT5 · ", "")
    .split(" · ")
    .map((part) => {
      if (
        /Waktu MT5/.test(part) &&
        clock &&
        [
          "FUTURE",
          "STALE",
          "NO_CLOCK",
          "CLOCK_DRIFT",
          "TICK_MISMATCH",
        ].includes(clock)
      )
        return classify(clock);
      if (/Harga kedaluwarsa/.test(part) && clock === "FUTURE")
        return classify("FUTURE");
      return classify(part);
    });
  return result;
}
