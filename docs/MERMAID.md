# Mermaid · panduan pemilik

Mermaid adalah mesin numerik lokal Heisenberg Autonomos. Hasilnya hanya untuk pengamatan. Sinyal BUY dan SELL adalah hipotesis arah. Mesin ini tidak memiliki jalur order, akses akun, kunci API atau kendali risiko.

## Pemasangan

Gunakan Node 24 x64 dan Python 64-bit. Jalankan npm install, npm run setup, npm run build dan npm start dari akar proyek. Untuk menambahkan ML saja ke instalasi yang sudah ada gunakan npm run mermaid:setup. Lingkungan .venv-mermaid terpisah dari .venv MT5. Jika distribusi Python tidak memiliki wheel yang sesuai, pilih interpreter kompatibel melalui MERMAID_PYTHON sebelum membuat lingkungan. Tidak ada pemasangan sewaktu server dimulai. Tanpa dependensi ML, laporan deterministik tetap tersedia.

Pengaturan bawaan ada di .env.example. Profil lokal memakai AI_ENABLED=true, AI_PROVIDER=mermaid dan MERMAID_ENABLED=true. AI_ENABLED=false mematikan seluruh ML dan AI eksternal. AI_PROVIDER=deterministic memilih analisis kuantitatif saja. OpenAI dan percakapan memerlukan persetujuan terpisah di OPERATIONS.md. Status provider menunjukkan konfigurasi dan kesiapan lokal, tanpa uji koneksi berbayar.

Gunakan satu nilai per kunci. Variabel proses mendahului .env. Periksa sumber pengaturan yang bertentangan sebelum memulai ulang. Jalur data harus di bawah ./data/mermaid. Satu pekerja, mode bayangan dan promosi manual bersifat wajib. Jangan simpan kredensial dalam dataset. Data di direktori lokal diabaikan oleh Git tetapi tetap memerlukan izin Windows yang ketat.

## Dari dasbor

1. Masuk pada alamat lokal. Buka Beranda → Mermaid → Ringkasan → Periksa kesiapan. Sistem → Diagnostik menunjukkan versi pustaka, memori, pekerja, sumber dan status model.
2. Di Data & Indikator pilih sumber dan tekan Validasi data. Status UNTRAINED berarti belum ada model. INSUFFICIENT_DATA berarti data belum memenuhi syarat. Sumber sintetis harus dipilih sendiri. Perpindahan tab atau penyegaran halaman tidak melatih model.
3. Buka Pelatihan → Latih kandidat. Tunggu pekerjaan selesai. Batalkan menghentikan pekerja. Jeda pelatihan otomatis menghentikan siklus otomatis baru. Lanjutkan membuka kembali siklus. Data yang tidak berubah tidak dilatih ulang.
4. Buka Perbandingan → Bandingkan. Tinjau jendela pelatihan, hasil tertahan dan pengaruh fitur. CANDIDATE_ONLY belum memiliki persetujuan. Di Riwayat Model pilih Promosikan bayangan dan konfirmasi. Pulihkan memilih kembali versi sebelumnya dengan konfirmasi. Semua versi tetap terbatas pada sumber asal.
5. Untuk simulasi, buka Prediksi & Evaluasi → Prediksi simulasi, lalu +1 H1. Hasil hanya diselesaikan ketika candle sasaran telah ditutup. +24 H1 memajukan jam simulasi tanpa mengarang prediksi di antara dua observasi. Evaluasi ulang hanya membandingkan bukti yang telah tersedia. Riwayat Model → Lihat bukti membuka laporan lama.
6. Analisis pasar menautkan penilaian observasi yang tersimpan. Bedakan tanggal pengamatan, arah tren dan suara model. Hasil lampau tidak mengizinkan transaksi.

## Sumber dan waktu

- Observasi MT5 menerima salinan angka dari siklus Section 53 yang sudah lolos pin akun, usia tick, grafik dan pemeriksaan waktu. Mermaid tidak membuka terminal. Hanya sumber ini dapat mencatat prediksi pasar terkini. Syaratnya model disetujui, usia tick 0–10 detik, H1 baru ditutup kurang dari 90 detik dan data lengkap. Model lebih dari 30 hari sejak batas data terakhir diblokir untuk prediksi observasi.
- Arsip MT5 membaca laporan privat data/reports/mt5-observer/observation.json. Jam sumber dan proyeksi diperiksa. Riwayat memakai offset sesi sehingga UTC historis melintasi perubahan musim belum terjamin. Ekspor lama tanpa bukti jam tidak memenuhi syarat.
- Impor membaca hanya data/imports/mermaid.json. Berkas JSON lokal maksimal 12 MB berisi symbol EURUSD, basis bid, clock UTC, closed true dan frames. H1 wajib. Setiap kerangka berupa larik bar [waktu buka UTC milidetik, open, high, low, close]. Kerangka yang diterima adalah H1, M15, M5, M30, H4 dan D1. Waktu ketersediaan sama dengan waktu buka ditambah durasi. Data harus berurutan dan candle harus selesai. Maksimum 5000 H1 dan 60000 per kerangka lain. Berkas cacat ditolak seluruhnya. Pernyataan asal impor adalah tanggung jawab pemilik. Catatan manual tidak dibaca.
- Sintetis membuat jalur M5 deterministik dengan seed 54 dan mengagregasi candle. Seluruh metrik, versi, prediksi dan hasil disimpan terpisah per sumber.

Setiap keputusan H1 hanya menggunakan candle tersedia terakhir per kerangka. Data lama tidak diteruskan melampaui batas pembaruan berikutnya. Celah H1 menghapus pasangan target yang terputus. Celah 40 jam atau lebih ditampilkan sebagai celah panjang tanpa menebak penyebabnya. Butuh 600 H1, pemanasan 200 H1, minimal 60 bar per kerangka lain, 350 target layak dan sedikitnya dua kelas. Model memakai fitur harga, bentuk candle, momentum, sesi UTC dan spread bila ada. Latih ulang penuh setelah 24 label tambahan dan 24 jam, memakai jam simulasi untuk data sintetis. Pelatihan dibatasi satu pekerjaan tanpa antrean. Jeda sumber daya berlaku pada RAM bebas di bawah 1536 MiB dalam mode hemat atau 1024 MiB dalam mode biasa.

## Interpretasi

Benchmark A memakai perubahan bid buka ke tutup H1 berikutnya. Asumsi tanpa kontrak adalah 1,5 pip pulang pergi. Satu pip EURUSD adalah 0,0001. Suara dua dari tiga model menentukan arah, selain itu WAIT. Perbandingan Section 53 mereproduksi gerbang arah H1 dan M15 bila keduanya tersedia. Ukuran posisi dan eksekusi Section 53 tetap terpisah.

Benchmark B memerlukan objek spec lengkap dalam impor atau spesifikasi simulasi. Gunakan spread, commission, latency dan slippage dalam pip pulang pergi, swap dalam pip per jam, tick dalam harga, tickValue dalam USD per tick per lot dan lot, minimum, maximum, step dalam lot. Latensi dimodelkan sebagai biaya. Bid dan ask memakai spread tetap. Posisi hipotesis dibekukan pada pembukaan dengan SL 1,5 ATR dibulatkan ke tick dan TP 2R. Jika satu bar menyentuh keduanya, stop diproses dahulu. Gap melewati stop memakai harga lebih buruk. Batas enam bar berurutan. Bandingkan HOLD, keluar pada penutupan merugi pertama, impas setelah 1R dan trailing 1R. Alternatif dihitung terpisah. Tidak ada riwayat tick atau klaim fill.

Empat jendela berkembang dan 20% akhir yang dibekukan memakai purge hingga akhir label terpanjang. Tidak ada tuning pada holdout. Setiap pelatihan membuat eksperimen baru. Untuk perbandingan antarversi utamakan jendela forward bersama setelah kedua batas data. Precision dan recall mengukur arah benar, PF membagi laba kotor dengan rugi kotor, DD mengukur penurunan kumulatif pip tertutup dari puncak. SE adalah galat standar deskriptif per peluang tanpa koreksi autokorelasi. Tanda — berarti tidak tersedia. Angka tersebut bukan ekuitas, probabilitas atau jaminan hasil. Pengaruh fitur dihitung dari penurunan impuritas Random Forest.

Perubahan lebih dari tiga simpangan baku pada lebih dari seperlima fitur atau hasil negatif dari 20 prediksi arah terakhir memicu peringatan untuk ditinjau. Model tidak dipromosikan otomatis.

## Pemeliharaan

Jalankan npm run mermaid:doctor, npm run mermaid:test atau npm run test. Untuk pemeliharaan saat server berhenti gunakan npm run mermaid:train -- synthetic dan npm run mermaid:compare -- synthetic. Argumen lain adalah observed, archive dan import. Tanpa argumen, sumber saat ini digunakan. Jangan menjalankan dua penulis pada basis data yang sama.

Periksa PERMISSION dan ruang penyimpanan lokal, RUN_MERMAID_SETUP untuk lingkungan yang hilang, INVALID_TIME_OR_OHLC untuk data cacat, LOW_MEMORY untuk RAM, serta MODEL_INTEGRITY untuk artefak rusak. Pulihkan cadangan tepercaya atau gunakan versi lain yang diverifikasi. Jangan membuka model eksternal. Cadangkan direktori Mermaid bersama SQLite. Mengatur MERMAID_ENABLED=false menonaktifkan layanan tanpa menghapus data. Tabel mermaid_jobs, mermaid_predictions, mermaid_models dan kunci ml: bersifat tambahan. Pemulihan versi sebelumnya dapat menggunakan cadangan sebelum migrasi setelah server dihentikan.
