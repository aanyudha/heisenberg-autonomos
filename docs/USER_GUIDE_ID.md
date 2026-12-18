# Panduan dasbor pemilik

1. Masuk dari komputer lokal. Pada pemasangan baru gunakan kode dari data/setup.token. Jangan membagikan kode, kata sandi, berkas konfigurasi atau tangkapan layar akun.
2. Buka **Dashboard**. Periksa koneksi, kesegaran harga, mode Observer dan status risiko. Ikuti **Tindakan berikutnya** dan **Panduan awal**. Tanda — berarti bukti belum tersedia. Saldo paper hanya simulasi.
3. Gunakan tombol menu untuk menciutkan bilah samping. Di ponsel pilih menu bawah lalu pilih subhalaman. Tombol EN dan ID mengganti bahasa. **Sederhana** dan **Lanjutan** berganti tampilan tanpa mengubah izin.
4. Di **Trading → Grafik & Indikator**, pilih kerangka waktu. **Contoh sintetis** hanya untuk latihan. Buka **Analisis Pasar**, **Rencana Trading** dan **Posisi Aktif** untuk memeriksa bukti, validasi dan pemantauan. Grafik lama tidak membuktikan harga terkini.
5. Di **Mermaid Logic → Data & Indikator**, periksa sumber sebelum mengunduh atau memvalidasi data. Ikuti [panduan histori](MERMAID.md). Periksa jumlah sampel, kelas dan jendela bersama. Di **Pelatihan** buat kandidat. Baca hasil pengujian di **Perbandingan Model**. Promosi dan pemulihan di **Riwayat Model** memerlukan persetujuan pemilik. Prediksi bayangan tidak mengirim order.
6. Di **Memori**, cari catatan atau simpan preferensi. Nonaktifkan catatan yang tidak relevan. Penghapusan permanen memerlukan konfirmasi. Hindari data rahasia.
7. Di **Laporan**, pilih periode dan kanal. Bandingkan transaksi dengan **Jurnal Keputusan** dan **Aktivitas Sistem**. Hasil **Backtesting** terpisah dari transaksi. Simpan CSV secara privat.
8. Di **Pengaturan**, periksa koneksi, batas risiko dan **Sistem & Diagnostik**. Nilai layanan bersifat baca-saja. **Backup & Restore** membuat cadangan dan laporan lokal. Pemulihan memerlukan server berhenti dan cadangan tepercaya.

**Jeda** menahan entri baru. **Darurat** memerlukan konfirmasi. Setelah pemeriksaan, reset mengembalikan sistem ke jeda. Lanjutkan hanya dengan tindakan manual. Jangan menganggap posisi broker otomatis ditutup. Menandai notifikasi sebagai dibaca tidak mengatasi penyebab gangguan.

### Audit dan biaya observasi

Di Mermaid Logic → Data & Indikator pilih Observasi MT5. Setelah siklus demo terverifikasi pilih Validasi dataset. Lihat Mutu data H1 serta Kontrak broker dan biaya B. Isi berkas privat sesuai [petunjuk biaya](BROKER_COSTS.md), termasuk capitalUSD untuk simulasi berurutan. Pilih Perbandingan Model → Bandingkan untuk kandidat terbaru. Buka majority di bagian B. Periksa biaya, jumlah ambigu, data kurang dan penolakan risiko. Target kotor 2R bisa gagal memenuhi batas bersih. Jangan turunkan batas risiko. Tidak perlu mengunduh ulang atau mempromosikan kandidat.

### Pusat notifikasi dan keandalan

Buka ikon lonceng. Pilih Aktif, Belum dibaca, Pulih atau Semua. Tanda × menunjukkan jumlah kejadian dalam satu gangguan. Beberapa penyebab dapat aktif bersamaan. Buka modul mengarah ke halaman pemeriksaan. Tandai dibaca hanya mencatat bahwa pesan telah dilihat. Blokir risiko tetap berlaku dan penghentian darurat tetap memerlukan reset ke jeda.

Lihat Pengaturan → Sistem & Diagnostik untuk waktu keberhasilan, kegagalan dan pemulihan terakhir serta jumlah pemeriksaan gagal hari ini. Durasi gangguan diukur dari pemeriksaan gagal pertama hingga pemeriksaan berhasil. Waktu saat aplikasi mati tidak dianggap sebagai gangguan terukur. Gangguan WebSocket hanya menunjukkan sambungan dasbor lokal. Ubah bahasa dengan tombol EN atau ID tanpa memulai ulang. Catatan pemilik dan bukti teknis tidak diterjemahkan.

## M3.1 · Mengatur biaya dari dasbor

1. Buka Pengaturan → Broker & Biaya Transaksi. Periksa waktu, mata uang dan simbol. Gunakan Temukan Pengaturan Broker dengan terminal demo yang sudah dipasangkan. Tidak ada order.
2. Pilih jendela spread. Analisis Riwayat Transaksi bersifat opsional. Riwayat kosong berarti biaya belum diketahui. Bukti demo tidak memastikan tarif akun riil.
3. Pilih prioritas bukti atau asumsi. Isi biaya pulang pergi dalam pip. Latensi hanya untuk dampak harga tambahan di luar slippage. Swap positif berarti biaya, negatif berarti kredit. Gunakan jadwal UTC hanya bila diketahui.
4. Masukkan modal simulasi USD. Untuk lot otomatis, tetapkan risiko dan jarak stop. Jika minimum lot melampaui anggaran, simulasi terhalang. Saldo dan batas risiko akun tidak berubah.
5. Pilih skenario lalu Validasi Konfigurasi. Periksa sumber dan alasan penghalang. Simpan Konfigurasi, lalu gunakan Bandingkan pada kandidat observasi. Tidak perlu melatih ulang atau mengunduh data lagi.
6. Pulihkan Konfigurasi Sebelumnya membuat versi baru. Atur Ulang Perubahan membuang suntingan yang belum disimpan. Lihat [rincian biaya](BROKER_COSTS.md).

## Trading otomatis

Server selalu dimulai dalam Observer. Periksa pin demo USD, HAObserver, jam Windows, simbol dan dua tick baru. Buka Pengaturan → Broker & Biaya Transaksi, lengkapi asumsi yang belum tersedia, validasi lalu simpan. Periksa batas di Trading → Pantau Risiko. Gunakan proteksi tetap saat pertama mencoba. Pilih Mulai simulasi pada Dashboard. Tinjau Posisi Aktif dan Riwayat Eksekusi. Setelah penutupan, tinjau hasil lalu lanjutkan bila aman. WAIT berarti belum ada sinyal yang memenuhi syarat atau ada pembatasan. Mermaid hanya memberi prediksi bayangan.

Demo memerlukan [konfigurasi pemilik](DEMO_EXECUTION.md). Pilih Siapkan demo otomatis, periksa akun tersamarkan, risiko dan waktu kedaluwarsa, lalu Izinkan demo dan Mulai demo otomatis. Untuk uji terpisah gunakan Pratinjau uji BUY. Konfirmasi dapat mengirim satu order demo. Jangan mengulang jika hasil belum pasti. Jeda entri baru mempertahankan proteksi berizin. Hentikan demo otomatis mencabut izin perubahan. Darurat menghentikan pekerjaan lokal tanpa menutup posisi broker. Periksa MT5, reset ke jeda lalu lanjutkan secara manual. Izin demo harus diberikan kembali.
