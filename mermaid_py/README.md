# Large Language Mermaid (mermaid_py) · transformer 4 layer untuk EURUSD

Large Language Mermaid (LLM) adalah "otak" neural network Mermaid yang berdiri sendiri di folder ini. Ia **tidak** menyentuh aplikasi TypeScript, batas risiko, pin akun, MT5, kredensial, atau jalur order. Semua sinyalnya berlabel `mode: "shadow"` dan `authority: "none"`.

## Arsitektur (sama dengan gambar Mermaid)

| Langkah | Rumus | Berkas |
|---|---|---|
| 1. Input: 64 candle H1 terakhir, 21 fitur per candle (return, badan/sumbu candle, ATR, RSI, jarak EMA20/50, jam & sesi, tren D1, volatilitas & momentum M5) | x_t | `features.py` |
| 2. Embedding linear + posisi waktu | h_t = W_e x_t + b_e + pos_t | `nn_numpy.py` |
| 3. 4 × layer transformer: attention | softmax(QKᵀ/√d) V | `nn_numpy.py` |
| … lalu feed-forward (neuron "garis bengkok") | ReLU(h W₁ + b₁) W₂ + b₂ | `nn_numpy.py` |
| 4. Output 3 kelas | p = softmax(W_o h_T + b_o) → SKIP / BUY / SELL | `nn_numpy.py` |
| 5. Latihan cross-entropy + backpropagation + AdamW | L = −1/N Σ log p(yᵢ \| x≤t) | `train.py` |

Ukuran bawaan: d_model 48, 4 kepala attention, feed-forward 96, **4 layer, 80.211 parameter** (m dan b).

**Backpropagation** ditulis dua kali:
- `nn_numpy.backward()` menghitung gradien setiap bobot secara manual dengan aturan rantai (bisa dibaca baris per baris, seperti di video).
- `nn_torch.py` memakai arsitektur dan nama bobot yang sama, gradiennya dari `loss.backward()` PyTorch.
- Tes `test_backprop.py` membuktikan gradien manual sama dengan turunan numerik, dan (bila PyTorch terpasang) sama dengan autograd PyTorch.

Model hasil latihan disimpan sebagai `.npz` biasa, jadi API shadow cukup memakai NumPy.

## Label dan evaluasi

- **Label triple-barrier**, sama dengan Mermaid Section 60: entry di open H1 berikutnya, SL 1,5 × ATR, TP 2R, batas 6 candle, SL diproses dulu bila satu candle menyentuh keduanya. BUY bila trade BUY untung bersih, SELL bila trade SELL untung bersih, selain itu SKIP. Biaya label tetap 1,5 pip agar label tidak berubah saat biaya diubah.
- **Biaya evaluasi** dibaca read-only dari Pengaturan → Biaya (tabel `cost_config` di `data/forex.db`): spread, komisi, slippage, latency, dan swap per jam.
- **Walk-forward**: 4 lipatan berkembang pada 80% data awal, lalu **holdout** 20% terakhir yang diuji sekali. Label latih yang trade-nya belum selesai sebelum periode uji dibuang (purge). Standardisasi fitur dihitung dari data latih saja.
- **Pembanding adil**: model boosting (HistGradientBoosting) dan arah acak dinilai pada lipatan, biaya, dan aturan aksi yang sama.
- **Gerbang**: sinyal hanya `actionable` bila PF bersih > 1 pada mayoritas lipatan dan holdout, cukup trade (≥ 100 walk-forward, ≥ 30 holdout), dan presisi di atas arah acak. Ambang peluang 0,45 tetap, tidak dituning pada data uji.

## Cara pakai (PowerShell, dari `E:\heisenberg-autonomos`)

```powershell
.venv-mermaid\Scripts\python.exe -m mermaid_py doctor
```

```powershell
.venv-mermaid\Scripts\python.exe -m mermaid_py train --source history
```

```powershell
.venv-mermaid\Scripts\python.exe -m mermaid_py signal --source history
```

```powershell
.venv-mermaid\Scripts\python.exe -m mermaid_py serve --source history --port 8765
```

- `--source history` membaca `data/mermaid/history.db` (read-only, waktu broker dinormalisasi ke UTC sekali). `synthetic` memakai data buatan tanpa jaringan. `import --path berkas.json` memakai format impor Mermaid.
- `--backend torch` memakai PyTorch bila terpasang (`pip install torch` di `.venv-mermaid`), selain itu NumPy.
- Model, laporan, dan log tersimpan di `data/mermaid_py/` (diabaikan Git).

## API shadow untuk aplikasi TS

Server hanya mendengar di `127.0.0.1` dan hanya menerima GET.

- `GET /health` → status, sumber, model aktif dan apakah lolos gerbang.
- `GET /signal` → contoh:
  ```json
  {"mode":"shadow","authority":"none","model":"…","decisionTime":1797620400000,
   "probabilities":{"SKIP":0.41,"BUY":0.33,"SELL":0.26},"action":"SKIP",
   "eligible":false,"actionable":false,"gateReasons":["…"]}
  ```
- `GET /model` → manifest: biaya, hasil tiap lipatan, gerbang transformer dan boosting.

Aplikasi TS cukup `fetch("http://127.0.0.1:8765/signal")` dan menampilkan hasilnya. Integrasi itu belum dibuat supaya aplikasi demo Senin tidak berubah.

## Tes

```powershell
.venv-mermaid\Scripts\python.exe -m unittest discover -s mermaid_py/tests -t .
```

Semua tes memakai data sintetis di folder sementara, dan koneksi jaringan selain loopback diblokir. Salah satu tes melatih model pada random walk murni dan memastikan gerbang menolaknya, sebagai cek kebocoran data.

## Menu monitoring di dasbor

Buka **Mermaid Logic → Large Language Mermaid** (`#/mermaid/llm`). Halaman ini hanya menampilkan: model aktif, arsitektur dan jumlah parameter, data latih, biaya evaluasi, kurva cross-entropy loss, tabel walk-forward/holdout dibanding boosting dan arah acak, alasan gerbang, serta sinyal shadow terbaru bila `serve` berjalan. Server aplikasi membaca manifest di `data/mermaid_py/models` dan memanggil `http://127.0.0.1:8765` (ubah dengan `LLM_PORT`) lewat `GET /api/llm/status`. Bila Python tidak berjalan, halaman menampilkan "API shadow tidak berjalan" dan aplikasi tetap normal. Tidak ada tombol yang mengubah trading, risiko, atau akun.

## Belajar otomatis (sejak 2026-12-21)

`serve` kini juga menjalankan siklus belajar di latar belakang, setiap menit:
1. **Prediksi shadow**: setiap candle H1 baru yang tutup **setelah** batas data latih model ditebak dan dicatat di `data/mermaid_py/predictions.json`.
2. **Penilaian**: begitu trade 6 candle-nya selesai, tebakan dinilai dengan triple-barrier dan biaya yang sama (label nyata, pip, benar/salah).
3. **Latihan ulang otomatis**: bila model berumur ≥ 24 jam **dan** ada ≥ 24 candle H1 baru. Model lama tetap melayani sinyal selama latihan. Dengan PyTorch, latihan memakai separuh core CPU.
4. Status terkini (menunggu / memprediksi / berlatih + persen / error) ditulis ke `data/mermaid_py/status.json`.

Opsi: `--retrain-hours 24`, `--min-new-bars 24`, `--no-train` (hanya prediksi dan penilaian). Data histori H1 kini dibaca sampai 20.000 candle, jadi data latih ikut bertambah tiap minggu.

Menu Large Language Mermaid menampilkan: **Mermaid sedang apa sekarang**, **Kapan Mermaid siap** (6 syarat gerbang beserta jaraknya, plus perkiraan paling cepat untuk syarat jumlah trade; syarat PF tidak diramal), **Tebakan shadow vs hasil nyata**, dan **Progres belajar per versi**.

### Candle terbaru

`--source history` membaca `data/mermaid/history.db` lalu menyambungnya dengan `data/mermaid/observed.json`, yang diperbarui aplikasi setiap H1 tutup selama MT5 terverifikasi. Keduanya read-only dan dicocokkan lewat waktu mentah broker. Harga yang bertentangan (`CONFLICTING_CANDLE`) atau lubang tanpa candle bersama (`OBSERVED_GAP`) ditolak dan tampil sebagai error di monitor.

## Pelajaran dari backtest strategi A

Backtest di **Laporan → Backtesting** menulis setiap sinyal strategi A beserta hasilnya setelah biaya ke `data/backtests/signals.json`. `meta.py` belajar sinyal mana yang layak diambil: 4 layer yang sama, pembagian waktu dan gerbang yang sama, dibandingkan dengan mengambil semua sinyal. Modelnya disimpan terpisah di `data/mermaid_py/meta`. `serve` menilai dulu sinyal yang lebih baru dari model, lalu berlatih ulang paling cepat setiap 24 jam bila ada sinyal baru. Hanya shadow, tanpa jalur order. Latihan manual: `python -m mermaid_py meta --source history`.
