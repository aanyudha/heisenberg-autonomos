// Static system messages only. Never pass notes, imports or free-form chat here.
export const messages: Record<string, [string, string]> = {
  MT5_DISABLED: [
    "MT5 belum terhubung. Entri dinonaktifkan.",
    "MT5 is disabled. Entries are blocked.",
  ],
  NOT_CONNECTED: [
    "Koneksi broker gagal. Entri diblokir.",
    "Broker connection unavailable. Entries are blocked.",
  ],
  TERMINAL_REQUIRED: [
    "Terminal MT5 tidak ditemukan atau lebih dari satu.",
    "Expected one running MT5 terminal.",
  ],
  IPC_TIMEOUT: [
    "Waktu koneksi SDK MT5 habis.",
    "MT5 SDK connection timed out.",
  ],
  WORKER_INTERRUPTED: [
    "Pekerja Python terputus.",
    "Python worker interrupted.",
  ],
  WORKER_TIMEOUT: ["Waktu respons Python habis.", "Python worker timed out."],
  IPC_FAILURE: [
    "Komunikasi SDK atau IPC gagal.",
    "SDK or IPC communication failed.",
  ],
  NO_NEW_TICK: ["Belum ada tick pasar baru.", "No new market tick."],
  HEARTBEAT_EXPIRED: [
    "Bukti waktu HAObserver kedaluwarsa.",
    "HAObserver heartbeat expired.",
  ],
  SESSION_INACTIVE: [
    "Sesi perdagangan tidak tersedia.",
    "Trading session unavailable.",
  ],
  OFFSET_CHANGED: [
    "Offset waktu broker berubah.",
    "Broker clock offset changed.",
  ],
  POLL_DELAY: ["Pengamatan aplikasi terlambat.", "Application poll delayed."],
  OUT_OF_ORDER: [
    "Respons pasar lebih lama diabaikan.",
    "Older market response discarded.",
  ],
  BARS_UNAVAILABLE: ["Candle MT5 tidak tersedia.", "MT5 bars unavailable."],
  BAR_ALIGNMENT: [
    "Waktu grafik dan candle tidak sesuai.",
    "Chart and bar timestamps disagree.",
  ],
  NO_TICK: ["Tick belum tersedia.", "No tick available."],
  ACCOUNT_CHANGED: [
    "Identitas akun demo gagal diverifikasi. Entri diblokir.",
    "Demo account verification failed. Entries are blocked.",
  ],
  STALE: [
    "Data pasar kedaluwarsa. Entri diblokir.",
    "Market data is stale. Entries are blocked.",
  ],
  TIMESTAMP: [
    "Waktu pasar tidak valid. Entri diblokir.",
    "Market clock invalid. Entries are blocked.",
  ],
  NO_CLOCK: [
    "Respons HAObserver tidak tersedia.",
    "HAObserver heartbeat missing.",
  ],
  CLOCK_DRIFT: [
    "Jam laptop tidak cocok dengan jam MT5.",
    "Computer clock does not match the MT5 clock.",
  ],
  FUTURE: [
    "Waktu harga mendahului jam lokal.",
    "Quote timestamp is in the future.",
  ],
  TICK_MISMATCH: ["Waktu tick tidak sesuai.", "Tick timestamps disagree."],
  SESSION: [
    "Sesi pasar tidak tersedia. Entri diblokir.",
    "Market session closed. Entries are blocked.",
  ],
  CHART: [
    "Grafik tidak tersedia. Entri diblokir.",
    "Chart unavailable. Entries are blocked.",
  ],
  CHART_CONFLICT: ["Bukti grafik tidak sesuai.", "Chart evidence conflicts."],
  STORAGE: [
    "Penyimpanan lokal gagal. Entri diblokir.",
    "Local storage failure. Entries are blocked.",
  ],
  HISTORY: [
    "Histori tidak dapat dibaca.",
    "Historical data could not be read.",
  ],
  MERMAID: ["Data latih belum cukup.", "Insufficient training data."],
  BROKER: [
    "Bukti koneksi MT5 belum valid.",
    "MT5 connectivity could not be verified.",
  ],
  QUOTE_INVALID: [
    "Data harga tidak valid.",
    "Quote or candle evidence is invalid.",
  ],
  UNKNOWN: [
    "Pemeriksaan sistem gagal. Entri diblokir.",
    "System check failed. Entries are blocked.",
  ],
  STREAM: ["Aliran dasbor terputus.", "Dashboard stream interrupted."],
  RESTART: ["Layanan lokal dimulai ulang.", "Local backend restarted."],
  AI_OFF: [
    "AI tidak aktif. Pesan tersimpan secara lokal.",
    "AI disabled. Message stored locally.",
  ],
  AI_DOWN: [
    "AI tidak tersedia. Tidak ada eksekusi.",
    "AI unavailable. No execution.",
  ],
  PAPER_LOSS: [
    "Tinjau strategi. Lima transaksi kertas terakhir merugi secara agregat.",
    "Review the strategy. The last five paper trades lost money in aggregate.",
  ],
  CAPITAL: [
    "Modal simulasi tidak mencukupi. Tunggu atau tinjau ukuran kontrak.",
    "Insufficient simulation capital. Review contract size.",
  ],
  ML_DOWN: [
    "Mermaid tidak tersedia. Periksa diagnostik.",
    "Mermaid Logic unavailable. Check diagnostics.",
  ],
  PROTECTION: [
    "Darurat. SL atau TP tidak terpasang. Periksa posisi sekarang di MT5.",
    "Emergency. Missing SL or TP. Check MT5 immediately.",
  ],
  MISMATCH: [
    "Demo protection mismatch. Periksa posisi segera di MT5.",
    "Demo protection mismatch. Check MT5 immediately.",
  ],
  SIGNAL: [
    "Sinyal berubah. Otorisasi dibatalkan.",
    "Signal changed. Authorization cancelled.",
  ],
  FINAL: [
    "Pemeriksaan akhir gagal. Order tidak dikirim.",
    "Final check failed. No order sent.",
  ],
  SNAPSHOT: ["Data demo tidak valid.", "Invalid demo snapshot"],
  INTENT: [
    "Status demo belum pasti. Periksa histori broker.",
    "Demo intent unresolved. Inspect broker history.",
  ],
  CHANGED: ["Akun berubah.", "Account changed"],
  VERIFY_CLOSE: [
    "Verifikasi penutupan secara manual.",
    "Verify closing deal manually",
  ],
  EXPOSURE: ["Sudah ada eksposur broker.", "Existing broker exposure"],
  CANDIDATE: [
    "Kandidat dan laporan tersedia. Tinjau sebelum persetujuan manual.",
    "Candidate and report ready. Review before manual approval.",
  ],
  DRIFT: [
    "Tinjau perubahan fitur atau penurunan hasil model bayangan.",
    "Review shadow model feature drift or deterioration.",
  ],
  JOB_FAILED: ["Pekerjaan Mermaid Logic gagal.", "Mermaid Logic job failed."],
  ACCOUNT_STATUS: [
    "Status akun demo tidak valid.",
    "Invalid demo account status.",
  ],
  IDENTITY: [
    "Identitas akun belum terverifikasi.",
    "Account identity unverified.",
  ],
  CHART_UNAVAILABLE: ["Grafik MT5 belum tersedia.", "MT5 chart unavailable."],
  INVALID_RATES: ["Data candle tidak valid.", "Invalid historical candles."],
  HISTORY_UNAVAILABLE: ["Histori tidak tersedia.", "History unavailable."],
  INVALID_RANGE: ["Rentang histori tidak valid.", "Invalid history range."],
  INSUFFICIENT_DATA: [
    "Data pelatihan belum cukup.",
    "Insufficient training data.",
  ],
  UNVERIFIED_PROTECTION: [
    "Proteksi belum terverifikasi. Periksa MT5.",
    "Protection unverified. Check MT5.",
  ],
  UNCERTAIN: [
    "Hasil order belum pasti. Periksa posisi dan riwayat MT5.",
    "Order outcome uncertain. Check MT5 positions and deals.",
  ],
  DELAYED_HISTORY: [
    "Menunggu bukti transaksi MT5.",
    "Waiting for MT5 deal evidence.",
  ],
  EMERGENCY: ["Penghentian darurat aktif.", "Emergency stop active."],
  WORKER_FAILED: ["Pekerja lokal gagal.", "Local worker failed."],
  ENOSPC: ["Ruang penyimpanan habis.", "Storage full."],
  SQLITE_BUSY: ["Database lokal sibuk.", "Local database busy."],
  "OPENAI DISABLED BY OPENAI_ENABLED": [
    "OpenAI dinonaktifkan melalui OPENAI_ENABLED",
    "OpenAI disabled by OPENAI_ENABLED",
  ],
  "UNABLE TO UNLOCK THE LOCAL AI KEY. CHECK THE WINDOWS USER.": [
    "Kunci AI lokal tidak dapat dibuka. Periksa pengguna Windows.",
    "Unable to unlock the local AI key. Check the Windows user.",
  ],
  "CONFIGURE THE REASONING MODEL AND LOCAL AI KEY OR DISABLE AI.": [
    "Atur model dan kunci lokal atau matikan AI.",
    "Configure the reasoning model and local AI key or disable AI.",
  ],
  COST_REQUIRED: [
    "Periksa kontrak dan lengkapi asumsi biaya broker.",
    "Review the broker contract and supply missing cost assumptions.",
  ],
  COST_HISTORY: [
    "Riwayat komisi demo belum memadai.",
    "Insufficient demo commission history.",
  ],
  COST_READY: [
    "Biaya broker siap untuk simulasi.",
    "Broker costs are ready for simulation.",
  ],
  NO_DEMO_CONTRACT: [
    "Kontrak demo belum tersedia",
    "Demo contract unavailable",
  ],
  NO_COST_FILE: ["Berkas biaya belum tersedia", "Missing cost file"],
  COST_FILE_INVALID: ["Berkas biaya tidak valid", "Invalid cost file"],
  NO_SIX_CLOSED_BARS: [
    "Perlu enam candle tertutup berurutan",
    "Six consecutive closed bars required",
  ],
  DATASET_INTEGRITY: [
    "Integritas dataset gagal",
    "Dataset integrity check failed",
  ],
  PRICE_GRID: [
    "Harga tidak sesuai ukuran tick",
    "Prices do not match the tick grid",
  ],
  WORKSPACE_INCOMPATIBLE: [
    "Konfigurasi ruang kerja tidak cocok",
    "Workspace configuration incompatible",
  ],
  STALE_MODEL: ["Versi model kedaluwarsa", "Stale model version"],
  TRADING_PERMISSION: [
    "Izin Algo Trading MT5 nonaktif. Entri demo diblokir, observasi tetap berjalan.",
    "MT5 Algo Trading permission is off. Demo entries are blocked; observation continues.",
  ],
  CHART_VIEWPORT_UNVERIFIED: [
    "Nilai grafik cocok, tetapi HAObserver terpasang belum membuktikan bar terbaru terlihat. Kompilasi ulang HAObserver.",
    "Chart values match, but the deployed HAObserver cannot prove the latest bar is visible. Recompile HAObserver.",
  ],
  EVIDENCE_EXPIRED: [
    "Bukti terakhir sudah lama. Menunggu observasi baru.",
    "Last evidence is old. Waiting for a new observation.",
  ],
  MANUAL_APPROVAL_REQUIRED: [
    "Belum ada model yang disetujui. Promosikan kandidat secara manual.",
    "No approved model. Promote a reviewed candidate manually.",
  ],
  CANDIDATE_RESEARCH_ONLY: [
    "Prediksi bayangan dari kandidat, hanya riset.",
    "Shadow predictions from the candidate, research only.",
  ],
  MARKET_EVIDENCE_NOT_CURRENT: [
    "Bukti pasar terkini belum tersedia.",
    "Current market evidence is unavailable.",
  ],
  "OUT OF ORDER": ["Urutan harga tidak valid", "Out-of-order quote"],
  "PYTHON TIMEOUT": ["Waktu respons Python habis.", "Python worker timed out."],
  "INVALID QUOTE": ["Harga tidak valid", "Invalid quote"],
  "STALE FEED": ["Harga kedaluwarsa", "Stale feed"],
  INVALID_BARS: ["Candle tidak valid", "Invalid candles"],
  MISSING_BARS: ["Candle belum tersedia", "Missing candles"],
  MEMORY_LOAD: ["Memori gagal dimuat.", "Unable to load memory."],
  REQUEST_FAILED: [
    "Permintaan gagal. Periksa konfigurasi dan status.",
    "Request failed. Check configuration and status.",
  ],
  SIGN_OUT: ["Gagal keluar. Coba lagi.", "Sign out failed. Retry."],
  SIGN_IN: ["Periksa kata sandi dan kode.", "Check password and code."],
  OBSERVED_UNAVAILABLE: [
    "Sumber observasi belum tersedia.",
    "Observed source unavailable.",
  ],
  STATE_DELAY: [
    "Pembaruan tertunda. Periksa koneksi lokal.",
    "Update delayed. Check local connectivity.",
  ],
  SYSTEM: [
    "Pemberitahuan sistem. Lihat jurnal teknis.",
    "System notice. See technical journal.",
  ],
};
export function legacy(message: string) {
  if (message === "MT5 belum terhubung. Entri dinonaktifkan.")
    return { code: "MT5_DISABLED" };
  const match = Object.keys(messages).find((k) =>
    messages[k].includes(message),
  );
  if (match) return { code: match };
  if (message.startsWith("Konflik grafik ")) return { code: "CHART_CONFLICT" };
  const [module, reason, detail] = message.split(" · ");
  if (module === "Histori") return { code: "HISTORY", reason };
  if (module === "Mermaid") {
    if (reason === "INSUFFICIENT_DATA") return { code: "MERMAID" };
    if (detail?.startsWith("Kandidat"))
      return { code: "CANDIDATE", source: reason };
    if (detail?.startsWith("perubahan"))
      return { code: "DRIFT", source: reason };
    return { code: "JOB_FAILED", reason, source: detail };
  }
  return { code: "SYSTEM" };
}
export function label(code: string, en: boolean, fallback = "SYSTEM"): string {
  const frame = code.match(
    /^(CHART_CONFLICT|INVALID_BARS|MISSING_BARS)_(H1|H4|D1|M5|M15|M30|AI)$/,
  );
  if (frame) return label(frame[1], en) + " · " + frame[2];
  return (messages[code.toUpperCase()] ??
    messages[fallback.toUpperCase()] ??
    messages.SYSTEM)[en ? 1 : 0];
}
