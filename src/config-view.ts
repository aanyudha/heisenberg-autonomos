import { cfg, risk, ml } from "./config.js";
import { template } from "./template.js";
import { targets } from "./history.js";

type Row = {
  group: string;
  label: string;
  value: string;
  description: string;
  impact: string;
  defaultValue?: string;
  restartRequired: boolean;
  editing: "read-only";
};

/** Safe read-only configuration view. Secrets are never included. */
export function configView(en = false) {
  const masked = process.env.MT5_ACCOUNT_LOGIN ? "••••" : null;
  const rows: Row[] = [
    {
      group: "system",
      label: en ? "Trading mode" : "Mode trading",
      value: cfg.mode,
      description: en
        ? "Current service mode."
        : "Mode operasi aplikasi saat ini.",
      impact: en
        ? "Observer has no order authority. Demo requires manual authorization."
        : "Observer hanya mengamati. Demo memerlukan persetujuan manual.",
      defaultValue: "observer",
      restartRequired: true,
      editing: "read-only",
    },
    {
      group: "system",
      label: en ? "Primary symbol" : "Simbol utama",
      value: cfg.symbol,
      description: en
        ? "Instrument under review."
        : "Instrumen yang diamati dan dianalisis.",
      impact: en
        ? "Used for analysis and history."
        : "Semua analisis dan histori memakai simbol ini.",
      defaultValue: "EURUSD",
      restartRequired: true,
      editing: "read-only",
    },
    {
      group: "system",
      label: en ? "Server address" : "Alamat server",
      value: "127.0.0.1:" + cfg.port,
      description: en
        ? "Local listener."
        : "Server hanya mendengarkan di komputer lokal.",
      impact: en
        ? "Only accessible on this computer."
        : "Tidak terbuka ke jaringan publik.",
      defaultValue: "127.0.0.1:3000",
      restartRequired: true,
      editing: "read-only",
    },
    {
      group: "system",
      label: en ? "Low resource mode" : "Mode sumber daya rendah",
      value: cfg.low ? "Aktif" : "Nonaktif",
      description: en
        ? "Reduces CPU use."
        : "Mengurangi frekuensi polling untuk VPS kecil.",
      impact: en
        ? "Updates may arrive less frequently."
        : "Polling lebih jarang saat aktif.",
      defaultValue: "true",
      restartRequired: true,
      editing: "read-only",
    },
    {
      group: "system",
      label: en ? "AI enabled" : "AI global",
      value: cfg.ai ? "Aktif" : "Nonaktif",
      description: en
        ? "Controls local and external inference."
        : "Saklar utama seluruh AI dan Mermaid.",
      impact: en
        ? "Deterministic analysis remains available when disabled."
        : "Jika nonaktif, analisis deterministik tetap berjalan.",
      defaultValue: "true",
      restartRequired: true,
      editing: "read-only",
    },
    {
      group: "system",
      label: en ? "AI provider" : "Penyedia AI",
      value: cfg.provider,
      description: en
        ? "Selected reasoning provider."
        : "Penyedia penalaran yang dipilih.",
      impact: en
        ? "Mermaid runs locally."
        : "Mermaid adalah mesin lokal utama.",
      defaultValue: "mermaid",
      restartRequired: true,
      editing: "read-only",
    },
    {
      group: "system",
      label: en ? "OpenAI" : "OpenAI",
      value: cfg.openai ? "Aktif" : "Nonaktif",
      description: en
        ? "Paid external inference."
        : "Panggilan API eksternal berbayar.",
      impact: en
        ? "Requires owner opt-in."
        : "Tetap nonaktif tanpa persetujuan pemilik.",
      defaultValue: "false",
      restartRequired: true,
      editing: "read-only",
    },
    {
      group: "system",
      label: en ? "AI chat" : "Percakapan AI",
      value: cfg.chat ? "Aktif" : "Nonaktif",
      description: en
        ? "Interactive conversation."
        : "Percakapan AI interaktif.",
      impact: en
        ? "Requires OpenAI and chat authorization."
        : "Tidak tersedia saat OpenAI nonaktif.",
      defaultValue: "false",
      restartRequired: true,
      editing: "read-only",
    },
    {
      group: "mt5",
      label: en ? "MetaTrader 5 integration" : "Integrasi MetaTrader 5",
      value: cfg.mt5 ? "Aktif" : "Nonaktif",
      description: en
        ? "Local terminal connection."
        : "Koneksi ke terminal MT5 lokal.",
      impact: en
        ? "When disabled, broker data is unavailable."
        : "Jika nonaktif, dashboard menunggu koneksi.",
      defaultValue: "false",
      restartRequired: true,
      editing: "read-only",
    },
    {
      group: "mt5",
      label: en ? "Pinned account" : "Akun terpasang",
      value: masked ?? "Belum dikonfigurasi",
      description: en
        ? "Masked demo login."
        : "Nomor login akun demo yang disematkan (disamarkan).",
      impact: en
        ? "Prevents use of another account."
        : "Melindungi dari akun yang salah.",
      restartRequired: true,
      editing: "read-only",
    },
    {
      group: "mt5",
      label: en ? "Broker server" : "Server broker",
      value: process.env.MT5_SERVER?.trim()
        ? en
          ? "Configured"
          : "Dikonfigurasi"
        : "Belum dikonfigurasi",
      description: en
        ? "Expected demo server."
        : "Server akun demo yang diharapkan.",
      impact: en
        ? "Used to verify identity."
        : "Identitas akun diverifikasi terhadap nilai ini.",
      restartRequired: true,
      editing: "read-only",
    },
    {
      group: "mt5",
      label: en ? "Desktop automation" : "Otomatisasi desktop",
      value: cfg.desktop ? "Aktif" : "Nonaktif",
      description: en
        ? "Capture and focus for MT5."
        : "Tangkapan layar dan fokus jendela MT5.",
      impact: en ? "Cannot place orders." : "Tidak memberi wewenang order.",
      defaultValue: "false",
      restartRequired: true,
      editing: "read-only",
    },
    {
      group: "risk",
      label: en ? "Risk per trade" : "Risiko per transaksi",
      value: risk.trade + " %",
      description: en
        ? "Planned loss limit per trade."
        : "Batas kerugian yang direncanakan per transaksi.",
      impact: en
        ? "Used for deterministic sizing."
        : "Dipakai mesin risiko deterministik.",
      defaultValue: "0.5",
      restartRequired: true,
      editing: "read-only",
    },
    {
      group: "risk",
      label: en ? "Maximum daily loss" : "Kerugian harian maksimum",
      value: risk.day + " %",
      description: en
        ? "Daily equity loss limit."
        : "Batas kerugian dalam satu hari.",
      impact: en
        ? "Blocks new entries at the limit."
        : "Entri baru diblokir saat batas tercapai.",
      defaultValue: "1",
      restartRequired: true,
      editing: "read-only",
    },
    {
      group: "risk",
      label: en ? "Maximum weekly loss" : "Kerugian mingguan maksimum",
      value: risk.week + " %",
      description: en
        ? "Weekly equity loss limit."
        : "Batas kerugian dalam satu minggu.",
      impact: en
        ? "Blocks new entries at the limit."
        : "Entri baru diblokir saat batas tercapai.",
      defaultValue: "3",
      restartRequired: true,
      editing: "read-only",
    },
    {
      group: "risk",
      label: en ? "Maximum drawdown" : "Drawdown maksimum",
      value: risk.draw + " %",
      description: en
        ? "Loss from peak equity."
        : "Batas penurunan dari puncak ekuitas.",
      impact: en
        ? "Blocks new entries at the limit."
        : "Entri baru diblokir saat batas tercapai.",
      defaultValue: "5",
      restartRequired: true,
      editing: "read-only",
    },
    {
      group: "risk",
      label: en ? "Maximum open positions" : "Posisi terbuka maksimum",
      value: String(risk.max),
      description: en
        ? "Position cap."
        : "Jumlah posisi terbuka yang diizinkan.",
      impact: en ? "Limits exposure." : "Mencegah eksposur berlebih.",
      defaultValue: "1",
      restartRequired: true,
      editing: "read-only",
    },
    {
      group: "risk",
      label: en ? "Maximum consecutive losses" : "Kerugian beruntun maksimum",
      value: String(risk.streak),
      description: en
        ? "Loss streak threshold."
        : "Jumlah kerugian berurutan sebelum jeda.",
      impact: en
        ? "Suspends entries at the threshold."
        : "Menghentikan entri setelah batas tercapai.",
      defaultValue: "3",
      restartRequired: true,
      editing: "read-only",
    },
    {
      group: "risk",
      label: en ? "Minimum reward to risk" : "Rasio reward/risk minimum",
      value: risk.rr + " : 1",
      description: en
        ? "Minimum ratio for proposals."
        : "Rasio minimum untuk usulan transaksi.",
      impact: en
        ? "Rejects proposals below the threshold."
        : "Usulan di bawah rasio ini ditolak.",
      defaultValue: "2",
      restartRequired: true,
      editing: "read-only",
    },
    {
      group: "strategy",
      label: en ? "Active strategy" : "Strategi aktif",
      value: "trend/2." + template.version,
      description: en
        ? "Deterministic strategy."
        : "Strategi deterministik yang berjalan.",
      impact: en
        ? "Read-only in this interface."
        : "Tidak berubah melalui antarmuka ini.",
      defaultValue: "trend",
      restartRequired: false,
      editing: "read-only",
    },
    {
      group: "strategy",
      label: en ? "Indicators" : "Indikator",
      value: `EMA ${template.fast} / EMA ${template.slow} / RSI ${template.rsi} / ATR ${template.atr}`,
      description: en
        ? "Analysis parameters."
        : "Parameter indikator yang dipakai analisis.",
      impact: en
        ? "Shared with the chart template."
        : "Nilai sama di grafik dan analisis.",
      defaultValue: "20 / 50 / 14 / 14",
      restartRequired: false,
      editing: "read-only",
    },
    {
      group: "mermaid",
      label: en ? "Mermaid enabled" : "Mermaid aktif",
      value: ml.enabled ? "Aktif" : "Nonaktif",
      description: en ? "Local learning engine." : "Mesin pembelajaran lokal.",
      impact: en
        ? "Deterministic analysis is independent."
        : "Tanpa ML, analisis deterministik tetap ada.",
      defaultValue: "true",
      restartRequired: true,
      editing: "read-only",
    },
    {
      group: "mermaid",
      label: en ? "Shadow mode" : "Mode bayangan",
      value: "Wajib aktif",
      description: en
        ? "Mermaid cannot submit orders."
        : "Mermaid tidak dapat mengirim order.",
      impact: en
        ? "Promotion requires manual approval."
        : "Selalu bayangan; promosi model manual.",
      defaultValue: "true",
      restartRequired: false,
      editing: "read-only",
    },
    {
      group: "mermaid",
      label: en ? "Automatic promotion" : "Promosi otomatis",
      value: "Nonaktif",
      description: en
        ? "Only the owner can approve promotion."
        : "Promosi model selalu memerlukan persetujuan pemilik.",
      impact: en
        ? "Candidates never activate automatically."
        : "Kandidat tidak pernah aktif otomatis.",
      defaultValue: "false",
      restartRequired: false,
      editing: "read-only",
    },
    {
      group: "mermaid",
      label: en ? "Automatic learning" : "Pembelajaran otomatis",
      value: ml.auto ? "Aktif" : "Nonaktif",
      description: en
        ? "History synchronization and validation."
        : "Sinkronisasi histori dan validasi otomatis.",
      impact: en
        ? "Requires valid observations."
        : "Hanya berjalan saat observasi valid.",
      defaultValue: "true",
      restartRequired: true,
      editing: "read-only",
    },
    {
      group: "mermaid",
      label: en ? "Automatic retraining" : "Pelatihan ulang otomatis",
      value: ml.retrain ? "Aktif" : "Nonaktif",
      description: en
        ? "Trains eligible challengers."
        : "Kandidat baru setelah syarat data terpenuhi.",
      impact: en
        ? "Leaves the active model unchanged."
        : "Model aktif tidak berubah otomatis.",
      defaultValue: "true",
      restartRequired: true,
      editing: "read-only",
    },
    {
      group: "mermaid",
      label: en ? "Mermaid low resource mode" : "Mode hemat Mermaid",
      value: ml.low ? "Aktif" : "Nonaktif",
      description: en
        ? "Minimum RAM check before starting jobs."
        : "Batas RAM minimum sebelum pekerjaan berjalan.",
      impact: en ? "Reduces memory pressure." : "Mencegah kehabisan memori.",
      defaultValue: "true",
      restartRequired: true,
      editing: "read-only",
    },
    {
      group: "mermaid",
      label: en ? "Mermaid storage" : "Penyimpanan data Mermaid",
      value: process.env.MERMAID_DATA_PATH ?? "./data/mermaid",
      description: en
        ? "Private dataset directory."
        : "Direktori privat data dan model.",
      impact: en
        ? "Excluded from Git."
        : "Diabaikan Git; izin lokal diperlukan.",
      restartRequired: false,
      editing: "read-only",
    },
    {
      group: "notifications",
      label: en ? "Notification center" : "Pusat notifikasi",
      value: "Aktif di dalam dasbor",
      description: en
        ? "Internal notices and warnings."
        : "Pemberitahuan internal dan peringatan.",
      impact: en ? "No external telemetry." : "Tidak ada telemetri eksternal.",
      restartRequired: false,
      editing: "read-only",
    },
    {
      group: "notifications",
      label: en ? "External notifications" : "Penyedia eksternal",
      value: "Nonaktif",
      description: en
        ? "No external delivery."
        : "Tidak ada pengiriman ke layanan luar.",
      impact: en
        ? "Notifications appear locally."
        : "Notifikasi hanya tampil di browser lokal.",
      defaultValue: "false",
      restartRequired: false,
      editing: "read-only",
    },
    {
      group: "desktop",
      label: en ? "Screen capture" : "Tangkapan layar",
      value: cfg.desktop ? "Diizinkan" : "Nonaktif",
      description: en
        ? "Approved MT5 window only."
        : "Hanya jendela MT5 yang disetujui.",
      impact: en ? "No order authority." : "Tidak dapat mengeksekusi order.",
      defaultValue: "false",
      restartRequired: true,
      editing: "read-only",
    },
    {
      group: "advanced",
      label: en ? "History targets" : "Target histori",
      value: Object.entries(targets)
        .map(([k, v]) => k + " " + v)
        .join(" · "),
      description: en
        ? "Requested candles per timeframe."
        : "Jumlah candle target per kerangka waktu.",
      impact: en
        ? "Used for acquisition and coverage."
        : "Dipakai pengunduhan dan status kesiapan.",
      restartRequired: true,
      editing: "read-only",
    },
    {
      group: "advanced",
      label: en ? "Credentials and secrets" : "Kredensial dan rahasia",
      value: "Tersembunyi",
      description: en
        ? "Passwords, keys, tokens and hashes are hidden."
        : "Kata sandi, token, kunci API dan hash tidak ditampilkan.",
      impact: en
        ? "Managed locally by the owner."
        : "Dikelola di berkas .env lokal oleh pemilik.",
      restartRequired: false,
      editing: "read-only",
    },
  ];
  return {
    generatedAt: Date.now(),
    note: en
      ? "Read-only configuration. Edit the local .env file and restart the service."
      : "Nilai konfigurasi bersifat baca-saja di dasbor. Ubah berkas .env lokal lalu mulai ulang server.",
    rows: en
      ? rows.map((row) => ({
          ...row,
          value:
            new Map([
              ["Aktif", "Enabled"],
              ["Nonaktif", "Disabled"],
              ["Diizinkan", "Allowed"],
              ["Wajib aktif", "Required"],
              ["Tersembunyi", "Hidden"],
              ["Aktif di dalam dasbor", "Dashboard only"],
              ["Belum dikonfigurasi", "Not configured"],
            ]).get(row.value) ?? row.value,
        }))
      : rows,
  };
}
