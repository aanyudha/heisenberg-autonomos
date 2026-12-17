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
