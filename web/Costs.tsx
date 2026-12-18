import React, { useEffect, useState, useRef } from "react";
import type { Settings } from "../src/costs.js";
import type { CostView } from "../src/cost-store.js";
import { localTime } from "./utils.js";

const words: Record<string, string> = {
  contract: "Demo contract|Kontrak demo",
  identity: "Contract identity|Identitas kontrak",
  expired: "Contract older than 24 hours|Kontrak lebih dari 24 jam",
  grid: "Price or volume grid|Kisi harga atau volume",
  precision: "Price precision|Presisi harga",
  spread: "Spread",
  commission: "Commission & fees|Komisi & biaya",
  slippage: "Slippage",
  latency: "Additional latency impact|Dampak latensi tambahan",
  swapLong: "Swap BUY",
  swapShort: "Swap SELL",
  lot: "Simulation volume|Volume simulasi",
  capitalUSD: "Hypothetical capital|Modal hipotetis",
  riskPct: "Risk per simulation|Risiko per simulasi",
  stop: "Stop distance|Jarak stop",
  interval: "Sampling interval|Interval sampel",
  retention: "Retention|Retensi",
  window: "Observation window|Jendela observasi",
  conservative: "Conservative|Konservatif",
  stress: "Stress test|Uji tekanan",
  rollover: "Rollover hour|Jam rollover",
  triple: "Triple day (1 Mon – 5 Fri)|Hari tiga kali (1 Sen – 5 Jum)",
  margin: "Insufficient margin|Margin tidak cukup",
  minimumRisk:
    "Minimum lot exceeds risk budget|Lot minimum melebihi batas risiko",
  invalid: "Invalid configuration|Konfigurasi tidak valid",
  broker: "Broker",
  classification: "Account|Akun",
  currency: "Currency|Mata uang",
  symbol: "Symbol|Simbol",
  description: "Description|Deskripsi",
  digits: "Digits|Digit",
  point: "Point|Poin",
  pip: "Pip",
  trade_tick_size: "Tick size|Ukuran tick",
  trade_tick_value: "Tick · USD/lot",
  trade_tick_value_profit: "Profit tick · USD/lot|Tick laba · USD/lot",
  trade_tick_value_loss: "Loss tick · USD/lot|Tick rugi · USD/lot",
  trade_contract_size: "Units/lot|Unit/lot",
  volume_min: "Min lot",
  volume_max: "Max lot",
  volume_step: "Lot step|Langkah lot",
  bid: "Bid",
  ask: "Ask",
  spreadPips: "Spread · pip",
  spread_float: "Floating spread|Spread dinamis",
  trade_stops_level: "Stops · pt",
  trade_freeze_level: "Freeze · pt",
  marginBuy: "Margin BUY · USD/lot",
  marginSell: "Margin SELL · USD/lot",
  trade_exemode: "Execution mode|Mode eksekusi",
  filling_mode: "Fill flags|Kode pengisian",
  order_mode: "Order flags|Kode order",
  trade_mode: "Trade mode|Mode transaksi",
  trade_calc_mode: "Calculation mode|Mode perhitungan",
  expiration_mode: "Expiration flags|Kode kedaluwarsa",
  order_gtc_mode: "GTC mode|Mode GTC",
  volume_limit: "Volume limit|Batas volume",
  swap_mode: "Swap mode|Mode swap",
  swap_long: "Swap BUY · MT5",
  swap_short: "Swap SELL · MT5",
  swap_rollover3days: "Triple day · MT5|Hari tiga kali · MT5",
  terminalMs: "MT5 IPC · ms",
  workerMs: "Python total · ms",
  network: "Network · ms|Jaringan · ms",
  execution: "Execution · ms|Eksekusi · ms",
  current: "Current|Saat ini",
  min: "Min",
  max: "Max",
  mean: "Average|Rata-rata",
  median: "Median",
  p75: "P75",
  p90: "P90",
  p95: "P95",
  sd: "Std. deviation|Simpangan baku",
  coverage: "Coverage %|Cakupan %",
  age: "Age · s|Umur · dtk",
  n: "Samples|Sampel",
  owner: "Owner configured|Pengaturan pemilik",
  configured: "Configured priority|Prioritas konfigurasi",
  typical: "Observed typical|Observasi tipikal",
  gross: "Gross diagnostic · excludes costs|Diagnostik bruto · tanpa biaya",
  BROKER_REPORTED: "Broker reported|Laporan broker",
  OBSERVED: "Observed|Teramati",
  OWNER_ASSUMPTION: "Owner assumption|Asumsi pemilik",
  HISTORY_DERIVED: "Demo history|Riwayat demo",
  STALE: "Expired|Kedaluwarsa",
  INVALID: "Invalid|Tidak valid",
  UNAVAILABLE: "Unavailable|Tidak tersedia",
  dashboard: "Dashboard|Dasbor",
  legacy: "Imported costs.json|Impor costs.json",
  empty: "No configuration|Belum diatur",
  save: "Configuration saved|Konfigurasi tersimpan",
  restore: "Previous version restored|Versi sebelumnya dipulihkan",
  validate: "Draft checked below|Draf diperiksa di bawah",
  history: "History analyzed|Riwayat dianalisis",
  discover: "Broker information refreshed|Informasi broker diperbarui",
  conflict:
    "Revision changed. Reset and reload before saving.|Versi berubah. Atur ulang dan muat sebelum menyimpan.",
  failed:
    "Check input ranges or the pinned demo connection. Retry when the observer is idle.|Periksa rentang masukan atau koneksi demo. Coba lagi saat pengamat senggang.",
  dirty:
    "Unsaved changes · validate to update the preview|Perubahan belum disimpan · validasi untuk memperbarui pratinjau",
};
export function name(k: string, en: boolean) {
  const [a, b] = (words[k] ?? k).split("|");
  return en ? a : (b ?? a);
}
import { LiveQuote } from "./Autonomy.js";
export function Costs({
  state,
  en,
  compact = false,
}: {
  en: boolean;
  state?: import("./types.js").AppState;
  compact?: boolean;
}) {
  const t = (a: string, b: string) => (en ? a : b),
    L = (k: string) => name(k, en),
    na = L("UNAVAILABLE");
  const [data, setData] = useState<CostView>(),
    [draft, setDraft] = useState<Settings>(),
    [status, setStatus] = useState(""),
    [busy, setBusy] = useState(false);
  const sequence = useRef(0);
  useEffect(() => {
    let active = true;
    async function refresh() {
      const id = sequence.current;
      try {
        const r = await fetch("/api/costs");
        if (!r.ok) throw Error();
        const next = await r.json();
        if (active && id === sequence.current) {
          setData(next);
          setStatus((v) => (v === "failed" ? "" : v));
        }
      } catch {
        if (active) setStatus("failed");
      }
    }
    if (!draft && !busy) void refresh();
    const timer = setInterval(() => {
      if (!draft && !busy && !document.hidden) void refresh();
    }, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [draft, busy]);
  if (!data)
    return (
      <p className={compact ? "" : "page"}>
        {status ? L(status) : t("Checking costs…", "Memeriksa biaya…")}
      </p>
    );
  const { saved, broker: b, history: h, selected: x } = data,
    c = draft ?? saved.settings;
  const num = (n: unknown) =>
    typeof n === "number"
      ? n.toLocaleString(en ? "en-US" : "id-ID", { maximumFractionDigits: 8 })
      : typeof n === "boolean"
        ? n
          ? t("Yes", "Ya")
          : t("No", "Tidak")
        : String(n ?? na);
  const at = (v: unknown) => (typeof v === "number" ? localTime(v) : na);
  const update = (changes: Settings) => {
    setDraft({ ...c, ...changes });
    setStatus("dirty");
  };
  async function run(action: string) {
    ++sequence.current;
    setBusy(true);
    try {
      const result = await fetch("/api/costs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          version: saved.version,
          settings: ["validate", "save"].includes(action) ? c : undefined,
        }),
      });
      if (!result.ok) {
        setStatus(result.status === 409 ? "conflict" : "failed");
        return;
      }
      const next = await result.json();
      if (
        draft &&
        ["history", "discover"].includes(action) &&
        next.saved.version !== saved.version
      ) {
        setStatus("conflict");
        return;
      }
      setData(next);
      if (action === "restore" || action === "save") setDraft(undefined);
      setStatus(action);
    } catch {
      setStatus("failed");
    } finally {
      setBusy(false);
    }
  }
  const button = (action: string, label: string, off = false) => (
    <button
      type="button"
      disabled={busy || off}
      onClick={() => void run(action)}
    >
      {label}
    </button>
  );
  const input = (k: keyof Settings, unit: string) => (
    <label key={k}>
      {L(k)} · {unit}
      <input
        type="number"
        step="any"
        value={String(c[k] ?? "")}
        placeholder={na}
        onChange={(e) =>
          update({
            [k]: e.target.value === "" ? undefined : e.target.valueAsNumber,
          })
        }
      />
    </label>
  );
  const group = (keys: string[], obj: Record<string, unknown> = b) => (
    <div className="cost-grid">
      {keys.map((k) => (
        <div key={k}>
          <small>{L(k)}</small>
          <strong>{num(obj[k])}</strong>
        </div>
      ))}
    </div>
  );
  const list = (blocks: string[]) =>
    blocks.length
      ? t("Blocked · ", "Terhalang · ") + blocks.map(L).join(", ")
      : t("Ready", "Siap");
  const checks = [
    "contract",
    ...data.required,
    ...(c.auto
      ? [
          "capitalUSD",
          "stop",
          "marginBuy",
          "marginSell",
          "trade_tick_value_loss",
        ]
      : []),
    ...(c.overnight === "rollover" ? ["rollover", "triple"] : []),
  ];
  const n = checks.length,
    missing = checks.filter((k) =>
      k === "contract" ? data.contract.length : x.blocks.includes(k),
    ).length;
  const ready = (
    <section className="panel cost-panel">
      <div className="panel-head">
        <h2>{t("Broker Cost Readiness", "Kesiapan Biaya Broker")}</h2>
        <b>
          {n - missing}/{n} {t("valid", "valid")} · {missing}{" "}
          {t("missing or invalid", "kurang atau tidak valid")}
        </b>
      </div>
      <div className="cost-grid">
        {["contract", ...data.required].map((k) => (
          <div key={k}>
            <small>{L(k)}</small>
            <strong>
              {k === "contract"
                ? data.contract.length
                  ? L(
                      data.contract.includes("expired")
                        ? "STALE"
                        : b.at
                          ? "INVALID"
                          : "UNAVAILABLE",
                    )
                  : L("BROKER_REPORTED")
                : L(
                    data.fields.find((f) => f.key === k)?.quality ??
                      "UNAVAILABLE",
                  )}
            </strong>
          </div>
        ))}
      </div>
      <p>
        Benchmark B · {list(x.blocks)}
        <br />
        {t("Sequential simulation", "Simulasi berurutan")} ·{" "}
        {list(data.sequential)}
      </p>
      <small>
        {x.blocks.length
          ? t(
              "Complete the missing inputs and validate.",
              "Lengkapi masukan lalu validasi.",
            )
          : t(
              "Cost checks only. Compare the latest observed candidate on its frozen dataset.",
              "Hanya pemeriksaan biaya. Bandingkan kandidat observasi pada dataset tersimpan.",
            )}
      </small>{" "}
      {compact && (
        <a href="#/settings/costs">
          {t("Broker & Transaction Costs", "Broker & Biaya Transaksi")} →
        </a>
      )}
    </section>
  );
  if (compact) return ready;
  const fields =
    data.statsByWindow.find((row) => row.hours === c.window) ??
    data.statsByWindow[1];
  const mode = c.overnight === "rollover";
  return (
    <div className="page costs">
      <div className="page-head">
        <div>
          <h1>{t("Broker & Transaction Costs", "Broker & Biaya Transaksi")}</h1>
          <p>
            {t(
              "Demo evidence · research only · no orders",
              "Bukti demo · hanya riset · tanpa order",
            )}
          </p>
        </div>
        <b>
          {L(saved.state)} · v{saved.version}
        </b>
      </div>
      {status && <p role="status">{L(status)}</p>}
      <div className="cost-actions">
        <button
          onClick={() =>
            document
              .getElementById("cost-edit")
              ?.scrollIntoView({ block: "center" })
          }
        >
          {t("Edit assumptions", "Ubah asumsi")} ↓
        </button>
        <button
          onClick={() =>
            document
              .getElementById("cost-check")
              ?.scrollIntoView({ block: "center" })
          }
        >
          {t("Review & save", "Tinjau & simpan")} ↓
        </button>
      </div>
      <section className="panel">
        <h2>A · {t("Broker information", "Informasi broker")}</h2>
        <p>
          {b.at ? L("BROKER_REPORTED") : na} · {at(b.at)} ·{" "}
          {data.contract.length
            ? list(data.contract)
            : t("Valid for 24 hours", "Berlaku 24 jam")}
        </p>
        {group([
          "broker",
          "classification",
          "currency",
          "symbol",
          "description",
        ])}
        <div className="cost-actions">
          {button(
            "discover",
            t("Discover Broker Settings", "Temukan Pengaturan Broker"),
          )}
          {button(
            "discover",
            t("Refresh Broker Information", "Perbarui Informasi Broker"),
          )}
        </div>
      </section>
      <section className="panel">
        <h2>B · {t("Contract specifications", "Spesifikasi kontrak")}</h2>
        {group(
          "digits point pip trade_tick_size trade_tick_value trade_tick_value_profit trade_tick_value_loss trade_contract_size volume_min volume_max volume_step spread_float trade_stops_level trade_freeze_level marginBuy marginSell".split(
            " ",
          ),
        )}
        <details>
          <summary>{t("MT5 execution codes", "Kode eksekusi MT5")}</summary>
          {group([
            "trade_exemode",
            "filling_mode",
            "order_mode",
            "trade_mode",
            "trade_calc_mode",
            "expiration_mode",
            "order_gtc_mode",
            "volume_limit",
          ])}
        </details>
      </section>
      <section className="panel">
        {state && <LiveQuote state={state} en={en} />}
        <h2>C · {t("Spread monitoring", "Pemantauan spread")}</h2>
        <p>
          {t(
            "Spot quotes in pips. Coverage counts sampled intervals, including market closures. These quotes cannot reconstruct past spreads.",
            "Kuotasi sesaat dalam pip. Cakupan menghitung interval sampel termasuk saat pasar tutup. Spread historis tidak dapat direkonstruksi.",
          )}
        </p>
        <div className="cost-grid">
          <label>
            {L("window")}
            <select
              value={c.window}
              onChange={(e) => update({ window: Number(e.target.value) })}
            >
              {data.statsByWindow.map((v) => (
                <option value={v.hours} key={v.hours}>
                  {v.hours < 48
                    ? v.hours + t(" hours", " jam")
                    : v.hours / 24 + t(" days", " hari")}
                </option>
              ))}
            </select>
          </label>
          {input("interval", "30–3600 s")}
          {input("retention", t("1–365 days", "1–365 hari"))}
        </div>
        {group(
          "min max mean median p75 p90 p95 sd n coverage age".split(" "),
          fields,
        )}
        <p>
          {at(fields.last)} ·{" "}
          {fields.age !== undefined && fields.age > (c.interval ?? 60) * 2
            ? L("STALE")
            : fields.n >= 20
              ? L("OBSERVED")
              : t("Insufficient samples", "Sampel kurang")}{" "}
          ·{" "}
          {t(
            "Automatic median requires 20 samples and a recent quote within two sampling intervals.",
            "Median otomatis perlu 20 sampel dan kuotasi dalam dua interval.",
          )}
        </p>
        <details>
          <summary>
            {t(
              "Verified broker hours · median",
              "Jam broker terverifikasi · median",
            )}
          </summary>
          {data.sessions.length
            ? data.sessions.map((v) => (
                <p key={v.session}>
                  {v.session}:00 · {num(v.median)} pip · n={v.n}
                </p>
              ))
            : na}
        </details>
        <label>
          {t("Source priority", "Prioritas sumber")}
          <select
            value={c.prefer}
            onChange={(e) =>
              update({ prefer: e.target.value as Settings["prefer"] })
            }
          >
            <option value="owner">{L("OWNER_ASSUMPTION")}</option>
            <option value="evidence">
              {t("Evidence first, then owner", "Bukti dahulu, lalu pemilik")}
            </option>
          </select>
        </label>
        <div className="cost-actions">
          <button onClick={() => update({ prefer: "evidence" })}>
            {t("Use Observed Values", "Gunakan Nilai Observasi")}
          </button>
          <button onClick={() => update({ prefer: "owner" })}>
            {t("Configure Assumptions", "Atur Asumsi")}
          </button>
        </div>
        <p>
          {t(
            "Editable fields are owner assumptions. Priority keeps them as fallbacks. Enter round-trip costs in pips, including explicit zero only when justified.",
            "Isian adalah asumsi pemilik. Prioritas bukti mempertahankannya sebagai cadangan. Masukkan biaya pulang pergi dalam pip dan isi nol hanya jika beralasan.",
          )}
        </p>
        <div id="cost-edit">{input("spread", "pip")}</div>
      </section>
      <section className="panel">
        <h2>D · {L("commission")}</h2>
        <p>
          {t(
            "Demo only. Requires 3 complete positions and refresh within 7 days. Unallocated fees block estimation.",
            "Khusus demo. Perlu 3 posisi lengkap dan pembaruan dalam 7 hari. Biaya tanpa alokasi menghalangi estimasi.",
          )}
        </p>
        {button(
          "history",
          t("Analyze Trading History", "Analisis Riwayat Transaksi"),
        )}
        <p>
          {L("HISTORY_DERIVED")} · {at(h?.start)} → {at(h?.at)} ·{" "}
          {num(h?.count)} {t("completed", "selesai")} · {num(h?.lots)} lot
        </p>
        <p>
          {num(h?.commissionUSD)} USD/lot · {num(data.commission)} pip ·{" "}
          {h?.unallocated
            ? t("Unallocated fee", "Biaya tanpa alokasi")
            : h && !data.recent
              ? L("STALE")
              : data.evidence.commission === undefined
                ? t("Insufficient evidence", "Bukti kurang")
                : t("Sufficient demo sample", "Sampel demo cukup")}
        </p>
        {input("commission", "pip")}
      </section>
      <section className="panel">
        <h2>E · Slippage & {t("latency", "latensi")}</h2>
        <p>
          {num(h?.fills)} {t("matched fills", "eksekusi cocok")} ·{" "}
          {t(
            "Adverse / favorable per side",
            "Merugikan / menguntungkan per sisi",
          )}{" "}
          {num(h?.adverse)} / {num(h?.favorable)} pip ·{" "}
          {t("Round trip adverse", "Kerugian pulang pergi")}{" "}
          {num(data.slippage)} pip
        </p>
        {group(["terminalMs", "workerMs", "network", "execution"])}
        <p>
          {t(
            "Worker total includes MT5. Never convert milliseconds to pips. Only include additional price impact outside slippage.",
            "Total pekerja termasuk MT5. Jangan konversi milidetik ke pip. Isi hanya dampak harga tambahan di luar slippage.",
          )}
        </p>
        <div className="cost-grid">
          {input("slippage", "pip")}
          {input("latency", "pip")}
        </div>
      </section>
      <section className="panel">
        <h2>F · {t("Overnight swap", "Swap menginap")}</h2>
        {group(["swap_long", "swap_short", "swap_mode", "swap_rollover3days"])}
        <p>
          {t(
            "Debit positive, credit negative. Check the broker calendar before using a fixed UTC weekday schedule.",
            "Debit positif, kredit negatif. Periksa kalender broker sebelum memakai jadwal hari kerja UTC tetap.",
          )}
        </p>
        {(["long", "short"] as const).map((k) => (
          <p key={k}>
            {k === "long" ? "BUY" : "SELL"} · {num(data.swap[k]?.usd)} USD/lot ·{" "}
            {num(data.swap[k]?.pips)} pip
          </p>
        ))}
        {(!data.swap.long ||
          !data.swap.short ||
          data.swap.long.pips === undefined ||
          data.swap.short.pips === undefined) && (
          <p>
            {[0, 1, 4].includes(Number(b.swap_mode))
              ? t(
                  "Missing rates, point or tick conversion.",
                  "Tarif, poin atau konversi tick kurang.",
                )
              : t(
                  "Unsupported mode. Only disabled, points or deposit currency supported.",
                  "Mode tidak didukung. Hanya nonaktif, poin atau mata uang akun.",
                )}{" "}
            {t("Supply owner estimates.", "Isi estimasi pemilik.")}
          </p>
        )}
        <select
          aria-label="Swap"
          value={c.overnight}
          onChange={(e) =>
            update({ overnight: e.target.value as Settings["overnight"] })
          }
        >
          <option value="hourly">
            {t("Hourly approximation", "Perkiraan per jam")}
          </option>
          <option value="rollover">
            {t(
              "Weekday rollover · owner schedule",
              "Rollover hari kerja · jadwal pemilik",
            )}
          </option>
        </select>
        <div className="cost-grid">
          {mode && input("rollover", "UTC")}
          {mode && input("triple", "UTC")}
          {input("swapLong", mode ? "pip" : "pip/h")}
          {input("swapShort", mode ? "pip" : "pip/h")}
        </div>
      </section>
      <section className="panel">
        <h2>
          G · {t("Simulation capital & volume", "Modal & volume simulasi")}
        </h2>
        <p>
          {t(
            "Independent hypothetical USD budget. Uses the worse margin side with a 2× reserve and a six-hour fee allowance. Validate after editing.",
            "Anggaran USD hipotetis terpisah. Menggunakan margin terbesar dengan cadangan 2× dan biaya enam jam. Validasi setelah mengedit.",
          )}
        </p>
        <div className="cost-actions">
          {[50, 100, 200, 500, 1000].map((v) => (
            <button key={v} onClick={() => update({ capitalUSD: v })}>
              $ {num(v)}
            </button>
          ))}
        </div>
        <div className="cost-grid">
          {input("capitalUSD", "USD")}
          {input("riskPct", "% ≤ " + num(data.limit))}
          {input("stop", "pip")}
          {!c.auto && input("lot", "lot")}
        </div>
        <label>
          <input
            type="checkbox"
            checked={!!c.auto}
            onChange={(e) => update({ auto: e.target.checked })}
          />
          {t(
            "Calculate simulation volume automatically",
            "Hitung volume simulasi otomatis",
          )}
        </label>
        <p>
          {t(
            "Risk budget / minimum lot risk / margin reserve",
            "Batas risiko / risiko lot minimum / cadangan margin",
          )}{" "}
          · {num(x.size.budget)} / {num(x.size.minimumRisk)} /{" "}
          {num(x.size.margin)} USD · {num(x.size.lot)} lot
        </p>
      </section>
      <section className="panel">
        <h2>H · {t("Cost scenarios", "Skenario biaya")}</h2>
        <p>
          {t(
            "Typical needs measured spread, fees and slippage. Conservative and stress multiply debits, divide credits and round spread up to the tick. Gross excludes all costs and cannot approve a model.",
            "Tipikal memerlukan spread, komisi dan slippage terukur. Konservatif dan tekanan mengalikan debit, membagi kredit, membulatkan spread ke atas sesuai tick. Bruto tanpa biaya tidak dapat menyetujui model.",
          )}
        </p>
        <div className="cost-grid">
          <label>
            Benchmark B
            <select
              value={c.scenario}
              onChange={(e) =>
                update({ scenario: e.target.value as Settings["scenario"] })
              }
            >
              {data.scenarios.slice(0, -1).map((v) => (
                <option key={v.name} value={v.name}>
                  {L(v.name)}
                </option>
              ))}
            </select>
          </label>
          {input("conservative", "×")}
          {input("stress", "×")}
        </div>
        {data.scenarios.map((v) => (
          <p key={v.name}>
            {L(v.name)} · {list(v.blocks)}
          </p>
        ))}
      </section>
      <section className="panel">
        <h2 id="cost-check">
          I · {t("Configuration validation", "Validasi konfigurasi")}
        </h2>
        <p>
          {t("Last save", "Terakhir disimpan")} · {at(saved.at)} ·{" "}
          {t("Previous", "Sebelumnya")} · {at(saved.previous)}
        </p>
        <div className="cost-grid">
          {data.fields.map((f) => (
            <div key={f.key}>
              <small>{L(f.key)}</small>
              <strong>
                {num(f.value)} {f.unit}
              </strong>
              {L(f.quality)}
              {f.source !== f.quality && f.source !== "UNAVAILABLE" && (
                <small>{L(f.source)}</small>
              )}
              {f.count !== undefined && <small>n={num(f.count)}</small>}
              {f.at && <small>{at(f.at)}</small>}
              {f.expires && (
                <small>
                  {t("Expires", "Kedaluwarsa")} · {at(f.expires)}
                </small>
              )}
              {f.source === "OWNER_ASSUMPTION" && (
                <small>
                  {t(
                    "No expiry · research only",
                    "Tanpa kedaluwarsa · hanya riset",
                  )}
                </small>
              )}
            </div>
          ))}
        </div>
        <div className="cost-actions">
          {button(
            "validate",
            t("Validate Configuration", "Validasi Konfigurasi"),
          )}
          {button("save", t("Save Configuration", "Simpan Konfigurasi"))}
          {button(
            "restore",
            t(
              "Restore Previous Configuration",
              "Pulihkan Konfigurasi Sebelumnya",
            ),
            !saved.previous,
          )}
          <button
            disabled={busy}
            onClick={() => {
              setDraft(undefined);
              setStatus("");
            }}
          >
            {t("Reset Unsaved Changes", "Atur Ulang Perubahan")}
          </button>
        </div>
        {status && <p aria-live="polite">{L(status)}</p>}
      </section>
      {ready}
    </div>
  );
}
