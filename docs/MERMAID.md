# Mermaid · panduan pemilik

Mermaid adalah mesin numerik lokal Heisenberg Autonomos. Hasilnya hanya untuk pengamatan. Sinyal BUY dan SELL adalah hipotesis arah. Mesin ini tidak memiliki jalur order, akses akun, kunci API atau kendali risiko. Sejak 2026-12-19 pemilik dapat memilih sumber sinyal demo B (tren + Mermaid sepakat) atau C (Mermaid menentukan arah) di Trading → Autonomous Trading. Pilihan itu terkunci sampai model yang dipromosikan manual lolos uji: label triple-barrier, profit factor mayoritas di atas 1 pada walk-forward dan holdout serta presisi di atas arah acak. Runtime membaca prediksi yang disetujui; semua batas risiko, biaya, pin akun dan revalidasi tetap berlaku.

## Pemasangan

Gunakan Node 24 x64 dan Python 64-bit. Jalankan npm install, npm run setup, npm run build dan npm start dari akar proyek. Untuk menambahkan ML saja ke instalasi yang sudah ada gunakan npm run mermaid:setup. Lingkungan .venv-mermaid terpisah dari .venv MT5. Jika distribusi Python tidak memiliki wheel yang sesuai, pilih interpreter kompatibel melalui MERMAID_PYTHON sebelum membuat lingkungan. Tidak ada pemasangan sewaktu server dimulai. Tanpa dependensi ML, laporan deterministik tetap tersedia.

Pengaturan bawaan ada di .env.example. Profil lokal memakai AI_ENABLED=true, AI_PROVIDER=mermaid dan MERMAID_ENABLED=true. AI_ENABLED=false mematikan seluruh ML dan AI eksternal. AI_PROVIDER=deterministic memilih analisis kuantitatif saja. OpenAI dan percakapan memerlukan persetujuan terpisah di OPERATIONS.md. Status provider menunjukkan konfigurasi dan kesiapan lokal, tanpa uji koneksi berbayar.

Gunakan satu nilai per kunci. Variabel proses mendahului .env. Periksa sumber pengaturan yang bertentangan sebelum memulai ulang. Jalur data harus di bawah ./data/mermaid. Satu pekerja, mode bayangan dan promosi manual bersifat wajib. Jangan simpan kredensial dalam dataset. Data di direktori lokal diabaikan oleh Git tetapi tetap memerlukan izin Windows yang ketat.

## Dari dasbor

1. Masuk pada alamat lokal. Buka Mermaid Logic → Ringkasan → Periksa kesiapan. Pengaturan → Sistem & Diagnostik menunjukkan versi pustaka, memori, pekerja, sumber dan status model.
2. Di Data & Indikator pilih sumber dan tekan Validasi data. Status UNTRAINED berarti belum ada model. INSUFFICIENT_DATA berarti data belum memenuhi syarat. Sumber sintetis harus dipilih sendiri. Perpindahan tab atau penyegaran halaman tidak melatih model.
3. Buka Pelatihan → Latih kandidat. Tunggu pekerjaan selesai. Batalkan menghentikan pekerja. Jeda pelatihan otomatis menghentikan siklus otomatis baru. Lanjutkan membuka kembali siklus. Data yang tidak berubah tidak dilatih ulang.
4. Buka Perbandingan Model → Bandingkan. Tinjau jendela pelatihan, hasil tertahan dan pengaruh fitur. CANDIDATE_ONLY belum memiliki persetujuan. Di Riwayat Model pilih Promosikan bayangan dan konfirmasi. Pulihkan memilih kembali versi sebelumnya dengan konfirmasi. Semua versi tetap terbatas pada sumber asal.
5. Untuk simulasi, buka Prediksi & Evaluasi → Prediksi simulasi, lalu +1 H1. Hasil hanya diselesaikan ketika candle sasaran telah ditutup. +24 H1 memajukan jam simulasi tanpa mengarang prediksi di antara dua observasi. Evaluasi ulang hanya membandingkan bukti yang telah tersedia. Riwayat Model → Lihat bukti membuka laporan lama.
6. Trading → Grafik & Indikator menautkan penilaian observasi yang tersimpan. Bedakan tanggal pengamatan, arah tren dan suara model. Hasil lampau tidak mengizinkan transaksi.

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

## Section 55 · Histori EURUSD

1. Gunakan terminal demo yang sudah masuk, pin login dan server lokal yang sesuai, HAObserver dan jam Windows yang benar. Pertahankan TRADING_MODE=observer, MT5_ENABLED=true, MT5_CHARTS=true, AI_PROVIDER=mermaid, MERMAID_SHADOW_MODE=true dan OPENAI_ENABLED=false. Pastikan diagnostik dan waktu tick valid saat pasar aktif. Jangan bagikan .env.
2. Pilih **Mermaid Logic → Data & Indikator → Observasi MT5**. **Periksa ketersediaan histori** membaca sampel sekitar sepekan tanpa menyimpan bar. Hasil ini tidak membuktikan kedalaman maksimum broker. **Unduh data historis** dengan tanggal kosong mengejar target. Isi kedua tanggal UTC untuk mengunduh rentang hingga lima tahun termasuk hari terakhir hingga saat ini. Hanya candle tertutup yang masuk.
3. **Sinkronisasi sekarang** mengambil bar baru. **Lengkapi data yang kurang** membaca ulang rentang tersimpan dan mencoba menambah cakupan bila kurang. Akhir pekan, hari libur dan batas broker dapat menyisakan celah. Periksa Max bars in chart bila cakupan berhenti. **Jeda** menyimpan posisi. Setelah restart pilih **Lanjutkan**. **Batalkan** mempertahankan bar dan menangguhkan penjadwalan sampai perintah baru.
4. **Validasi dataset** menilai gabungan observasi dan histori. Pemanasan memerlukan 200 H1 dan 60 bar pada setiap frame lain. Cakupan bersama adalah rentang potensial. Sampel hilang antarframe bisa bertumpang tindih. Total ditolak memisahkan pemanasan, target H1 berikut yang hilang dan frame belum siap atau H1 datar. Candle terakhir belum punya target. Mutu adalah persentase keputusan layak. Kekurangan yang ditampilkan adalah batas bawah.
5. Minimal 600 H1, 350 keputusan layak, enam frame lengkap pada setiap keputusan dan dua kelas. Setiap lipatan latih juga memerlukan dua kelas. Pilih **Latih kandidat** bila belum dilatih otomatis, lalu **Perbandingan → Bandingkan**. Laporan memakai empat lipatan kronologis dan holdout akhir 20% terpisah. Persetujuan model bayangan tetap manual. Histori tidak mengizinkan transaksi.
6. Dengan MERMAID_AUTO_LEARNING=true, observasi terverifikasi memicu sinkronisasi pertama dan berikutnya setelah satu jam. Kegagalan dicoba kembali setelah lima menit ketika observasi valid. MERMAID_AUTO_RETRAIN=true mengizinkan kandidat awal dan pelatihan ulang setelah jeda 24 jam serta 24 label baru. Pengaturan target MERMAID_HISTORY_D1, H4, H1, M30, M15 dan M5 memakai awalan yang sama seperti di .env.example. Nilai awal berturut-turut 500, 1250, 4000, 8000, 16000, 48000. Batas jendela histori untuk riset 500, 1250, 4900, 8000, 16000, 59000. Data lama tetap di disk.

Waktu mentah dipertahankan. Proyeksi sesi memakai pengukuran terkini dan tidak memastikan DST historis. NO_CLOCK atau CLOCK_DRIFT memerlukan pemeriksaan jam dan HAObserver. ACCOUNT_CHANGED memerlukan pemeriksaan pin. Jika offset berubah saat unduhan, mulai sinkronisasi baru. Entri riwayat tetap terlihat setelah gangguan pulih.

## Audit 56 M1

Inventaris menghitung seluruh bar tersimpan. history_rows membaca H1 terbaru dengan LIMIT 4900. merge_history mengutamakan observasi langsung pada waktu asli yang sama dan membatasi gabungan. Jadi inventaris 5724 dapat menghasilkan 4900 masukan tanpa kehilangan 724 bar di disk. Ini penjelasan jalur kode untuk contoh pemilik, bukan pengukuran ulang. Duplikat bertentangan dalam jendela diblokir. Proyeksi raw dikurangi offset sesi, bar histori yang bertabrakan pada sambungan waktu disisihkan. Offset musiman dan penyebab celah termasuk liburan belum terbukti. Jam kosong dihitung dari selisih waktu buka, bukan jumlah jam pasar wajib.

Urutan naik, OHLC, batas waktu tutup dan kesegaran tiap frame diperiksa. EMA 20/50 rekursif, RSI 14 dengan penghalusan Wilder dan ATR rata-rata 14 true range menggunakan awalan saja. Pada penutupan H1, join memilih penutupan terakhir yang sudah tersedia. Bar terakhir menunggu hasil. Bar lainnya layak atau ditolak karena pemanasan, target terputus, frame atau rentang datar. Target A baru tersedia saat H1 berikutnya tutup. Awal pengembangan untuk latihan saja, empat lipatan menguji sisanya. Purge membuang label dengan akhir pada atau setelah keputusan uji pertama. Holdout lama sudah ditinjau sehingga hanya bukti riset.

## Benchmark B observasi · M2–M3

Untuk observasi gunakan [kontrak dan biaya](BROKER_COSTS.md) dan [aturan simulasi](STRATEGY_VALIDATION.md). Ketentuan spec lama tetap berlaku untuk impor dan sintetis. Tunggu observasi demo terverifikasi. Buka Data & Indikator, validasi dan periksa waktu kontrak. Lengkapi Pengaturan → Broker & Biaya Transaksi. Berkas costs.json versi 1 tetap dapat dibaca sebelum penyimpanan pertama. Bandingkan menghitung ulang B untuk kandidat terbaru dengan data aslinya. Skenario biaya baru membuat identitas evaluasi baru tanpa mengubah hasil A. Periksa peluang independen dan penolakan risiko secara terpisah. Hasil pengamatan lama sudah pernah ditinjau.

## M3.1 · Kesiapan Biaya Broker

Ringkasan, Data & Indikator, serta Perbandingan Model menampilkan kesiapan data biaya dan tautan pengaturan. Periksa penghalang Benchmark B dan simulasi berurutan secara terpisah. Bandingkan memakai model dan data observasi tersimpan. Lihat Skenario biaya untuk bruto, biaya, neto, titik impas dan penurunan. Diagnostik bruto tidak dipakai untuk menerima model. Benchmark A dan proses pelatihan tetap sama.

## Section 60 · Kompatibilitas dan prediksi riset

- TRADING_MODE adalah pengaturan operasional dan tidak membatalkan model. Kompatibilitas memeriksa sidik jari workspace.json, parameter strategi, berkas model (lokasi, SHA-256, schema, sumber, versi Python dan pustaka) dan menampilkan nilai diharapkan dan aktual di Mermaid Logic. Warna dan label peran juga termasuk sidik jari; mengubahnya memerlukan kandidat baru.
- Tanpa model yang disetujui, kandidat yang sudah dibandingkan dan kompatibel menghasilkan prediksi bayangan berlabel "Candidate research only". Jumlah prediksi dan hasil riset terpisah dari model yang disetujui. Promosi tetap manual.
- Frame D1 dan H4 tidak lagi ditolak karena jeda akhir pekan atau libur. Bar dianggap hilang hanya bila pasar diperdagangkan (ada H1) dalam jendela yang seharusnya sudah tutup. M30, M15 dan M5 tetap memakai aturan sebelumnya. Penolakan karena kedalaman histori frame kecil tetap berlaku.

## Section 60 · Label triple-barrier

- Label dan skor A sekarang adalah hasil trade simulasi itu sendiri: entry di open H1 berikutnya, SL 1,5 ATR, TP 2R, maksimal 6 H1, stop dulu bila bar ambigu. Label 1 bila BUY berakhir dengan pip bersih positif, -1 bila SELL, selain itu 0. Presisi = porsi sinyal yang trade-nya untung bersih.
- Label observed memakai kontrak default tetap (spread 0,5, komisi 0,7, slippage 0,1, latency 0,2 pip) agar revisi biaya pemilik tidak mengubah label atau lineage. Biaya terukur dipakai di evaluasi B (Bandingkan).
- Purging memakai horizon 6 H1. Keputusan yang trade 6 H1-nya belum selesai atau melewati jeda sesi dicatat sebagai alasan `path`, bukan sampel.
- Laporan memuat presisi dan PF arah acak pada bar yang sama, PF kotor (tanpa biaya), SE per sinyal, serta rincian arah, sesi dan cara keluar. Rincian hanya diagnosis; filter sesi atau arah tidak boleh diturunkan dari data uji yang sama.
- PARAM berubah (horizon 6, label), sehingga kandidat lama berlabel 1 H1 ditolak sebagai `MODEL_INCOMPATIBLE`. Berkas dan laporannya tetap disimpan. Prediksi bayangan triple-barrier baru dinilai setelah trade 6 H1-nya selesai.

## Gaya Mermaid untuk posisi terbuka · 31 Des 2026

Bila sumber C dipilih, menu Position protection diganti **Gaya Mermaid**: *mengamankan untung kecil lebih cepat* (mermaidSafe) atau *menahan demi untung besar walaupun lebih sering kena SL* (mermaidBig). Setiap candle H1 selesai, pengelola posisi (mermaid_py/manage.py, MLP 64-32 dengan backpropagation, ensemble 3) memperkirakan hasil akhir bila **tahan**, **rapatkan SL** ke close − 1 ATR, atau **tutup**, dari peluang Mermaid, untung berjalan, MFE/MAE, jarak ke SL/TP, ATR, fitur pasar dan lama posisi. Gaya aman menghargai untung di atas 0,5R hanya seperempat; gaya besar memakai R apa adanya.

Pengelola dilatih ulang otomatis setiap model sinyal dilatih, dari peluang luar sampel lipatannya, dan diuji dengan aturan demo yang sebenarnya: tahan sampai SL/TP (tanpa batas 6 candle), satu posisi, biaya dan swap pemilik. Gaya lolos bila pada setiap ulangan total pip bersih mengalahkan Fixed dan semua mode lain, PF total > 1, dan lebih baik dari Fixed di minimal 3 dari 4 periode (wf2, wf3, wf4, holdout). Gaya yang belum lolos tampil terkunci dengan alasannya dan posisi tetap memakai Fixed SL/TP. Hasil latihan ulang yang lolos lebih sedikit gaya tidak menggantikan pengelola aktif.

Sarannya dibaca aplikasi lewat GET /manage (tanpa wewenang order). Aplikasi membulatkan SL ke tick, hanya menerima SL yang lebih rapat dan tetap di luar stop level broker, lalu memakai jalur protect/exit bridge yang sudah ada dengan seluruh pemeriksaan akun dan posisi. Gaya hanya bisa diganti tanpa posisi terbuka. Model disimpan di data/mermaid_py/manage-v1 (ignored).

## Otak GRU · 1 Jan 2027

Sejak 1 Jan 2027 latihan Mermaid (termasuk latihan ulang otomatis) memakai jaringan berulang GRU: 64 neuron yang membaca 64 candle H1 satu per satu dan membawa memori ke candle berikutnya, lalu LayerNorm dan lapisan keluaran BUY/SELL/SKIP. Cermin, ensemble 5, walk-forward, gerbang, ambang 45% dan penjaga promosi tidak berubah. Latihan memakai PyTorch (kernel GRU gabungan); serve membaca model dengan NumPy. Tanpa PyTorch latihan tetap memakai transformer 4 layer. Manifest lama tanpa kolom arch dibaca sebagai transformer, dan meta-model sumber C tetap transformer.

Alasannya: di data beku 31 Des 2026 GRU lolos gerbang di 3 dari 3 titik awal, transformer hanya 1 dari 3. Hakim (penggabung kedua otak dengan kondisi pasar, berita rilis pertama ALFRED dan rekam jejak) dan penjaga autoencoder juga diuji, tetapi tidak lebih baik secara konsisten, jadi tidak dipasang. Model GRU yang tidak lolos gerbang tidak menggantikan model aktif, dan pengelola posisi hanya dilatih ulang bila model sinyal barunya dipasang.
