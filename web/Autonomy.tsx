import { FeedHealth } from "./FeedHealth.js";
import { StatusPanel } from "./StatusPanel.js";
import { SystemSummary } from "./SystemSummary.js";
import React, { useEffect, useState } from "react";
import type { AppState } from "./types.js";
import {
  number,
  price,
  money,
  localTime,
  clockTime,
  managerReasonEn,
} from "./utils.js";
import { pipSize } from "./status.js";
import { instrumentNames } from "../src/instrument.js";
const labels: Record<string, string> = {
  verified: "Clock verified|Jam terverifikasi",
  refreshing: "Refreshing market clock|Memperbarui jam pasar",
  observer: "Waiting for HAObserver|Menunggu HAObserver",
  poll: "Waiting for next MT5 poll|Menunggu polling MT5 berikutnya",
  recovering: "Clock recovery in progress|Pemulihan jam berlangsung",
  unavailable: "Market clock unavailable|Jam pasar tidak tersedia",
  recovered: "Clock recovered|Jam pulih",
  IDLE: "Idle|Siaga",
  OBSERVING: "Observing market|Memantau pasar",
  ANALYZING: "Analyzing six timeframes|Menganalisis enam kerangka waktu",
  WAITING: "Waiting for next closed H1|Menunggu H1 berikutnya ditutup",
  SIGNAL_DETECTED: "Signal detected|Sinyal terdeteksi",
  VALIDATING_RISK: "Checking risk|Memeriksa risiko",
  ENTRY_BLOCKED: "Entry blocked|Entri diblokir",
  ENTRY_PENDING: "Preparing entry|Menyiapkan entri",
  ENTRY_SUBMITTED: "Entry submitted|Entri dikirim",
  ENTRY_UNCERTAIN: "Check MT5 before proceeding|Periksa MT5 sebelum lanjut",
  POSITION_OPEN: "Position open|Posisi terbuka",
  MONITORING_POSITION: "Monitoring position|Memantau posisi",
  EXIT_PENDING: "Exit pending|Menunggu penutupan",
  POSITION_CLOSED: "Position closed|Posisi ditutup",
  RECONCILING: "Checking deal history|Memeriksa riwayat transaksi",
  EVALUATING: "Evaluating result|Mengevaluasi hasil",
  COOLDOWN: "Review outcome before resuming|Tinjau hasil sebelum melanjutkan",
  RECOVERING: "Awaiting verified market|Menunggu pasar terverifikasi",
  PAUSED: "Entries paused|Entri dijeda",
  EMERGENCY_STOPPED: "Emergency stop active|Penghentian darurat aktif",
  ERROR: "Check incidents|Periksa insiden",
  fixed: "Fixed SL / TP|SL / TP tetap",
  breakEven: "Break-even at 1R|Impas saat 1R",
  trailing: "Trailing at 1.5R|Trailing pada 1,5R",
  time: "Timed exit · paper 24h / demo 3m|Keluar otomatis · simulasi 24 jam / demo 3 menit",
  invalidation: "Exit on trend reversal|Keluar saat tren berbalik",
  mermaidSafe:
    "Secure small profits sooner|Mengamankan untung kecil lebih cepat",
  mermaidBig:
    "Hold for bigger profits, even if SL is hit more often|Menahan demi untung besar walaupun lebih sering kena SL",
  costs: "Complete broker costs|Lengkapi biaya broker",
  spread: "Wait for a narrower spread|Tunggu spread turun",
  capital: "Minimum lot exceeds budget|Lot minimum melebihi anggaran",
  margin: "Insufficient free margin|Margin bebas kurang",
  reward: "Net reward too low|Imbalan bersih kurang",
  structure: "Insufficient price range|Rentang harga kurang",
  duplicate: "Already evaluated|Sudah dievaluasi",
  visual: "Check chart agreement|Periksa kesesuaian grafik",
  exposure: "Review existing exposure|Periksa posisi dan order",
  limit: "Risk limit reached|Batas risiko tercapai",
  cooldown: "Loss restriction active|Pembatasan kerugian aktif",
  stop: "Invalid protective distance|Jarak proteksi tidak valid",
  invalid: "Invalid plan or tick grid|Rencana atau ukuran tick tidak valid",
  session: "Wait for market session|Tunggu sesi pasar",
  stale: "Wait for fresh tick|Tunggu tick baru",
  WAIT: "Waiting for alignment|Menunggu konfirmasi",
  HOLD: "Hold position|Pertahankan posisi",
  target: "Take Profit",
  TP: "Take Profit",
  SL: "Stop Loss",
  owner: "Owner exit|Penutupan pemilik",
  manual: "Manual exit|Penutupan manual",
  external: "External action|Tindakan eksternal",
  stopOut: "Broker stop-out",
  application: "Application exit|Penutupan aplikasi",
  mobile: "Mobile",
  web: "Web",
  reversal: "Reversal|Pembalikan",
  trend: "A · Trend strategy only|A · Strategi tren saja",
  filter: "B · Trend + Mermaid agree|B · Tren + Mermaid harus sepakat",
  mermaid: "C · Mermaid decides|C · Mermaid yang menentukan",
  mermaidLocked:
    "Mermaid locked: no approved model passed the test|Mermaid terkunci: belum ada model disetujui yang lolos uji",
  mermaidPending:
    "Waiting for Mermaid prediction of this H1|Menunggu prediksi Mermaid untuk H1 ini",
  mermaidDisagree:
    "Mermaid disagrees with the trend|Mermaid tidak sepakat dengan tren",
  mermaidWait: "Mermaid says wait|Mermaid memilih menunggu",
};
// The instrument for the next start. Changing it never touches an open trade:
// the server refuses while anything is open or armed.
function PairPicker({
  state: s,
  en,
  act,
  held,
}: {
  state: AppState;
  en: boolean;
  act: (action: string, value?: string) => Promise<void>;
  held: boolean;
}) {
  const t = (a: string, b: string) => (en ? a : b);
  const next = s.nextSymbol ?? s.symbol;
  const busy = held || s.armed || !!s.demo?.positions || !!s.demo?.pending;
  return (
    <div className="signal-source pair-picker">
      <label>
        {t("Instrument", "Pair")}{" "}
        <select
          value={next}
          disabled={busy || s.autonomy.unresolved}
          onChange={(e) => {
            const value = e.target.value;
            if (
              confirm(
                t(
                  `Trade ${value} after the next app restart? Risk limits stay the same: 0.5% per trade, daily, weekly and drawdown limits, one position. An entry whose minimum lot would risk more than 0.5% is refused.`,
                  `Trading ${value} setelah aplikasi direstart? Batas risiko tetap sama: 0,5% per trade, batas harian, mingguan, drawdown, dan satu posisi. Entri yang lot minimumnya berisiko lebih dari 0,5% ditolak.`,
                ),
              )
            )
              void act("instrument", value);
          }}
        >
          {instrumentNames.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </select>
      </label>
      <p>
        {t("Now trading ", "Sekarang trading ")}
        <b>{s.symbol}</b>.{" "}
        {next !== s.symbol
          ? t(
              `${next} starts after you restart the app.`,
              `${next} mulai berlaku setelah aplikasi direstart.`,
            )
          : busy
            ? t(
                "Stop the demo and close positions before changing.",
                "Hentikan demo dan tutup posisi sebelum mengganti.",
              )
            : t(
                "Mermaid B and C are trained on EURUSD only.",
                "Mermaid B dan C baru dilatih untuk EURUSD.",
              )}
      </p>
    </div>
  );
}
// Source C: Position protection is replaced by the Mermaid style. Mermaid
// weighs each closed H1 and holds, tightens SL or closes. A style stays locked
// until it passes its test; until then positions keep Fixed SL/TP.
function MermaidStyle({
  state: s,
  en,
  act,
  held,
}: {
  state: AppState;
  en: boolean;
  act: (action: string, value?: string) => Promise<void>;
  held: boolean;
}) {
  const t = (a: string, b: string) => (en ? a : b);
  const a = s.autonomy;
  const g = a.manager;
  const styles = ["mermaidSafe", "mermaidBig"] as const;
  const current = styles.includes(a.policy as (typeof styles)[number])
    ? a.policy
    : "fixed";
  const reason = (r: string) =>
    r === "NO_MANAGER"
      ? t("not trained yet", "belum dilatih")
      : r === "LLM_SYMBOL"
        ? t("EURUSD only", "hanya EURUSD")
        : r === "MANAGER_GATE"
          ? t("has not passed its test", "belum lolos uji")
          : t(managerReasonEn(r), r);
  return (
    <div className="signal-source">
      <label>
        {t("Mermaid style", "Gaya Mermaid")}{" "}
        <select
          value={current}
          disabled={held || a.unresolved}
          onChange={(e) => {
            if (
              confirm(
                t(
                  "Use this Mermaid style for future entries? SL at the broker is never loosened.",
                  "Pakai gaya Mermaid ini untuk entri berikutnya? SL di broker tidak pernah dilonggarkan.",
                ),
              )
            )
              void act("management", e.target.value);
          }}
        >
          <option value="fixed">
            {t(
              "Fixed SL / TP until a style passes",
              "SL / TP tetap sampai ada gaya yang lolos",
            )}
          </option>
          {styles.map((x) => (
            <option key={x} value={x} disabled={!g[x].eligible}>
              {label(x, en)}
              {g[x].eligible ? "" : " 🔒"}
            </option>
          ))}
        </select>
      </label>
      <p>
        {t(
          "Each closed H1 Mermaid weighs the chance of reaching TP against turning back to SL, the running profit, the distance to SL/TP, volatility, trend and time open, then holds, tightens SL or closes.",
          "Setiap candle H1 selesai, Mermaid menimbang peluang sampai TP dibanding berbalik ke SL, untung berjalan, jarak ke SL/TP, volatilitas, tren dan lama posisi, lalu memilih tahan, rapatkan SL atau tutup.",
        )}
      </p>
      <ul className="small">
        {styles.map((x) => (
          <li key={x}>
            <b>{label(x, en)}</b>
            {": "}
            {g[x].eligible
              ? t("passed its test", "lolos uji")
              : t("locked, ", "terkunci, ") +
                g[x].reasons.slice(0, 2).map(reason).join("; ")}
          </li>
        ))}
      </ul>
      {current === "fixed" && (
        <p className="muted small">
          {t(
            "Positions use Fixed SL / TP now.",
            "Posisi sekarang memakai SL / TP tetap.",
          )}
        </p>
      )}
    </div>
  );
}
function SignalSource({
  state: s,
  en,
  act,
  held,
}: {
  state: AppState;
  en: boolean;
  act: (action: string, value?: string) => Promise<void>;
  held: boolean;
}) {
  const t = (a: string, b: string) => (en ? a : b);
  const g = s.autonomy.signal;
  const m = g.model;
  const pf = (x: number | null | undefined) =>
    x === null || x === undefined ? "—" : x.toFixed(2);
  return (
    <div className="signal-source">
      <label>
        {t("Signal source", "Sumber sinyal")}{" "}
        <select
          value={g.source}
          disabled={held || s.autonomy.unresolved}
          onChange={(e) => {
            const value = e.target.value;
            if (
              confirm(
                t(
                  "Use this signal source for future entries? Risk limits, costs and protection stay the same.",
                  "Pakai sumber sinyal ini untuk entri berikutnya? Batas risiko, biaya dan proteksi tetap sama.",
                ),
              )
            )
              void act("signal-source", value);
          }}
        >
          {(["trend", "filter", "mermaid"] as const).map((x) => (
            <option key={x} value={x} disabled={x !== "trend" && !m.eligible}>
              {label(x, en)}
              {x !== "trend" && !m.eligible ? " 🔒" : ""}
            </option>
          ))}
        </select>
      </label>
      <p>
        {t(
          "Mermaid keeps learning in shadow whichever source you pick.",
          "Mermaid tetap belajar di shadow apa pun pilihan Anda.",
        )}{" "}
        {m.engine === "llm" &&
          t(
            "B and C use Large Language Mermaid (version ",
            "B dan C memakai Large Language Mermaid (versi ",
          ) +
            String(m.version).slice(0, 12) +
            "). "}
        {m.passed
          ? t("Model ", "Model ") +
            String(m.version ?? m.model).slice(0, 12) +
            t(" passed the test.", " lolos uji.")
          : m.overridden
            ? t(
                "It has not passed the test; you unlocked it yourself.",
                "Model belum lolos uji; Anda yang membukanya sendiri.",
              )
            : t(
                "B and C unlock when a manually promoted Mermaid model has profit factor above ",
                "B dan C terbuka setelah model Mermaid yang Anda promosikan punya profit factor di atas ",
              ) +
              m.gate.profitFactor +
              t(
                " in walk-forward and holdout and beats a random side.",
                " pada walk-forward dan holdout serta lebih baik dari arah acak.",
              )}{" "}
        PF WF {pf(m.walkForward?.profitFactor)} · holdout{" "}
        {pf(m.holdout?.profitFactor)}
        {m.model
          ? ""
          : " · " + t("no approved model", "belum ada model disetujui")}
        {" · "}
        <a href="#/mermaid">Mermaid Logic →</a>
      </p>
      {m.overridden && (
        <p className="banner banner-warning">
          {t(
            "Unlocked manually by the owner for model ",
            "Dibuka manual oleh pemilik untuk model ",
          )}
          {String(m.version ?? m.model).slice(0, 12)}
          {m.override?.at
            ? " · " +
              new Date(m.override.at).toISOString().slice(0, 16) +
              " UTC"
            : ""}
          {t(
            ". This model has NOT passed the test. Risk limits, SL/TP and account pinning are unchanged.",
            ". Model ini BELUM lolos uji. Batas risiko, SL/TP dan pin akun tetap sama.",
          )}{" "}
          <button
            disabled={held || s.autonomy.unresolved}
            onClick={() => {
              if (
                confirm(
                  t(
                    "Lock B and C again and return to A · Trend strategy only?",
                    "Kunci lagi B dan C dan kembali ke A · Strategi tren saja?",
                  ),
                )
              )
                void act("signal-override", "off");
            }}
          >
            {t("Lock again", "Kunci lagi")}
          </button>
        </p>
      )}
      {!m.eligible && m.overridable && (
        <button
          className="danger"
          disabled={held || s.autonomy.unresolved}
          onClick={() => {
            const warning = t(
              `Owner override: unlock B and C with model ${String(m.version ?? m.model).slice(0, 12)}?\n\nThis model has NOT passed the test:\n- walk-forward PF ${pf(m.walkForward?.profitFactor)} (${m.walkForward?.trades ?? "—"} trades)\n- holdout PF ${pf(m.holdout?.profitFactor)} (${m.holdout?.trades ?? "—"} trades)\n- ${m.reasons.join(", ")}\n\nPast results suggest it may lose money. Demo only; risk limits, SL/TP and account pinning stay the same.`,
              `Override pemilik: buka B dan C dengan model ${String(m.version ?? m.model).slice(0, 12)}?\n\nModel ini BELUM lolos uji:\n- PF walk-forward ${pf(m.walkForward?.profitFactor)} (${m.walkForward?.trades ?? "—"} trade)\n- PF holdout ${pf(m.holdout?.profitFactor)} (${m.holdout?.trades ?? "—"} trade)\n- ${m.reasons.join(", ")}\n\nHasil masa lalu menunjukkan model ini bisa merugi. Hanya demo; batas risiko, SL/TP dan pin akun tetap sama.`,
            );
            if (!confirm(warning)) return;
            const word = t("UNLOCK", "BUKA");
            const typed = prompt(
              t(
                `Type ${word} to confirm the override.`,
                `Ketik ${word} untuk mengonfirmasi override.`,
              ),
            );
            if (typed?.trim().toUpperCase() === word)
              void act("signal-override", "on:" + m.model);
          }}
        >
          {t(
            "Unlock B/C anyway (owner override)",
            "Buka kunci B/C (override pemilik)",
          )}
        </button>
      )}
      {!m.eligible && !m.overridable && m.reasons.length > 0 && (
        <p className="muted small">
          {t(
            "Owner override needs a manually promoted, intact Mermaid model (Mermaid Logic → Model History). Blocked by: ",
            "Override pemilik butuh model Mermaid yang sudah Anda promosikan dan utuh (Mermaid Logic → Riwayat Model). Terhalang: ",
          )}
          {m.reasons.join(", ")}
        </p>
      )}
    </div>
  );
}
const label = (key: string, en: boolean) => {
  const [a, b] = (labels[key] ?? "—").split("|");
  return en ? a : (b ?? a);
};
type Props = { state: AppState; en: boolean };
export function LiveQuote({ state: s, en }: Props) {
  const [now, set] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => set(Date.now()), 500);
    return () => clearInterval(id);
  }, []);
  const q = s.market,
    age = q ? (Math.max(now, Date.now()) - q.at) / 1000 : null;
  const live =
    q &&
    age !== null &&
    age >= 0 &&
    age <= 10 &&
    s.connected &&
    s.workspace.inspection?.clock?.status === "CURRENT";
  return (
    <div className="live-line">
      <strong>
        {s.symbol} ·{" "}
        {live
          ? en
            ? "Live"
            : "Terkini"
          : q && age !== null && age > 10
            ? en
              ? "Stale"
              : "Kedaluwarsa"
            : "—"}
      </strong>
      <span>Bid {price(live ? q.bid : null)}</span>
      <span>Ask {price(live ? q.ask : null)}</span>
      <span>
        Spread {number(live ? (q.ask - q.bid) / pipSize() : null)} pip
      </span>
      <span>
        {clockTime(q?.at)} · {number(age, 1)} s
      </span>
      <span>
        {label(
          // Section 60 RC2: judge HAObserver by its heartbeat age at the
          // poll, not by browser time. A delayed or backed-off poll is a
          // separate state and must not look like an expired service.
          s.feed?.last?.heartbeatAt !== undefined &&
            s.feed.last.at - s.feed.last.heartbeatAt > 12000
            ? "observer"
            : s.feed?.last?.at !== undefined && now - s.feed.last.at > 12000
              ? "poll"
              : s.clockRecovery?.status,
          en,
        )}
      </span>
    </div>
  );
}
export function Autonomy({
  state: s,
  en,
  act,
  tab,
}: Props & { act: (a: string, v?: string) => Promise<void>; tab?: string }) {
  const t = (eng: string, id: string) => (en ? eng : id),
    a = s.autonomy,
    p = a.prepared,
    r = s.risk,
    plan = p?.preview ?? a.plan,
    v = plan?.validation,
    proposal = v?.proposal,
    d = s.demo,
    held = a.managed
      ? d?.positions === 1 && d.owned === 1 && d.tag === a.managed.id
        ? d
        : null
      : s.paper?.position,
    m = (s.connected ? s.workspace.monitor : null) as {
      price: number;
      floating: number;
      risk: number;
      stopDistance: number;
      targetDistance: number;
    } | null,
    running = s.control === "running",
    confirmAction = (action: string, msg: string) => {
      if (p && confirm(msg)) void act(action, p.token);
    };
  const h1 = s.workspace.analysis?.views.find((x) => x.key === "H1");
  const receipt = a.lastReceipt;
  const receipts: Record<number, string> = {
    10004: "Requote|Harga berubah",
    10006: "Rejected|Ditolak",
    10009:
      "Broker reported a fill. Verify protection.|Broker melaporkan eksekusi. Periksa proteksi.",
    10010: "Partial fill|Eksekusi sebagian",
    10012: "Timeout|Waktu habis",
    10014: "Invalid volume|Volume tidak valid",
    10016: "Invalid stops|Proteksi tidak valid",
    10018: "Market closed|Pasar tutup",
    10019: "Insufficient margin|Margin tidak cukup",
    10030: "Unsupported filling policy|Metode eksekusi tidak didukung",
  };
  const last = a.outcomes[0]?.body as
    { pnl: number; reason: string; channel: string } | undefined;
  const risk = (
    <p>
      {t("Risk per trade", "Risiko per transaksi")} {r.trade}% ·{" "}
      {t("Day", "Hari")} {r.day}% · {t("Week", "Minggu")} {r.week}% · Drawdown{" "}
      {r.draw}% · {t("Loss streak", "Rugi berturut")} {r.streak} · R/R ≥ {r.rr}{" "}
      · {t("Positions", "Posisi")} ≤ {r.max}
    </p>
  );
  return (
    <section className="panel autonomy">
      <div className="auto-head">
        <h2>
          {tab === "risk"
            ? t("Risk monitoring", "Pantau risiko")
            : tab === "execution"
              ? t("Execution history", "Riwayat eksekusi")
              : tab === "test"
                ? t("Demo execution test", "Uji eksekusi demo")
                : t("Autonomous trading", "Trading otomatis")}
        </h2>
        <strong>
          {s.mode.toUpperCase()} · {label(a.state.state, en)}
        </strong>
      </div>
      {tab !== "execution" && <StatusPanel state={s} en={en} />}
      <LiveQuote state={s} en={en} />
      <FeedHealth state={s} en={en} />
      <div className="auto-grid">
        <div>
          MT5 ·{" "}
          {s.connected
            ? "Demo " + (a.mask ?? "")
            : en
              ? "Unverified"
              : "Belum terverifikasi"}
          <b>{String(a.broker ?? "—")}</b>
        </div>
        <div>
          {p?.preview
            ? t("Technical test", "Uji teknis")
            : t("Quantitative strategy", "Strategi kuantitatif")}
          <b>
            {v?.approved ? plan?.plan.action : "WAIT"} ·{" "}
            {v?.approved
              ? t("Risk approved", "Risiko disetujui")
              : label(v?.reason ?? "RECOVERING", en)}
          </b>
        </div>
        <div>
          {t("Demo permission", "Izin demo")}
          <b>
            {(s.armed || p?.confirmed) &&
            (a.expires ?? p?.expires ?? 0) > Date.now()
              ? t("Armed", "Diizinkan")
              : t("Disarmed", "Tidak aktif")}{" "}
            · {clockTime(a.expires ?? p?.expires)}
          </b>
        </div>
        <div>
          {t("Paper today", "Simulasi hari ini")} · USD
          <b>
            {money(s.realized.dayPnl)} · Demo {money(a.demoToday)} ·{" "}
            {t("Last exit", "Hasil terakhir")}{" "}
            {last ? last.channel + " " + money(last.pnl) : "—"}
          </b>
        </div>
      </div>
      {plan?.execution.blocks.includes("tradingPermission") ? (
        <p className="warn">
          {t(
            "Demo entry blocked: MT5 Algo Trading permission is off. Observation and analysis continue.",
            "Entri demo diblokir: izin Algo Trading MT5 nonaktif. Observasi dan analisis tetap berjalan.",
          )}
        </p>
      ) : null}
      {plan?.execution.blocks.some((b) => b !== "tradingPermission") ? (
        <p className="warn">
          {t(
            "Entry blocked. Check contract and cost assumptions.",
            "Entri diblokir. Periksa kontrak dan asumsi biaya.",
          )}{" "}
          <a href="#/settings/costs">
            {t("Missing evidence", "Bukti belum lengkap")} →
          </a>
        </p>
      ) : null}
      <p>
        {t("Market", "Pasar")} ·{" "}
        {s.workspace.analysis?.views.find((x) => x.key === "H1")?.direction ===
        1
          ? t("Uptrend", "Naik")
          : s.workspace.analysis?.views.find((x) => x.key === "H1")
                ?.direction === -1
            ? t("Downtrend", "Turun")
            : "—"}{" "}
        · {t("Next H1 close", "Penutupan H1 berikut")}{" "}
        {clockTime(s.connected && h1 ? h1.at + 7200000 : null)} · Mermaid Shadow{" "}
        {s.observedMermaid
          ? s.observedMermaid.action === 1
            ? "BUY"
            : s.observedMermaid.action === -1
              ? "SELL"
              : "WAIT"
          : "—"}{" "}
        · {t("Signal source", "Sumber sinyal")}: {label(a.signal.source, en)}
      </p>
      {a.managed && !held && (
        <p className="warn">
          {t(
            "Position awaiting MT5 confirmation. Inspect the terminal.",
            "Menunggu konfirmasi posisi MT5. Periksa terminal.",
          )}
        </p>
      )}
      {a.managed && (
        <p>
          {label(a.managed.policy ?? "fixed", en)} ·{" "}
          {a.managementUntil
            ? localTime(a.managementUntil)
            : t("Read-only monitoring", "Pemantauan saja")}
        </p>
      )}
      {!s.connected && !s.feed?.last?.reasons.length && (
        <p>
          {t(
            "Check the pinned MT5 demo, HAObserver and Windows clock. Wait for two fresh ticks.",
            "Periksa pin demo MT5, HAObserver dan jam Windows. Tunggu dua tick baru.",
          )}
        </p>
      )}
      {a.unresolved && (
        <p className="warn">
          {t(
            "Unresolved request. Inspect positions and deals in MT5. Do not resend.",
            "Permintaan belum pasti. Periksa posisi dan transaksi MT5. Jangan kirim ulang.",
          )}
        </p>
      )}
      {held && (
        <p>
          {a.managed ? "Demo #" + (d?.ticket ?? "—") : "Paper"} · {s.symbol}{" "}
          {held.side === 1 ? "BUY" : "SELL"} {number(held.volume)} lot ·{" "}
          {price(held.entry)} → {price(m?.price)} · SL {price(held.stop)} (
          {number(m ? m.stopDistance / pipSize() : null)} pip) · TP{" "}
          {price(held.target)} (
          {number(m ? m.targetDistance / pipSize() : null)} pip) · P/L{" "}
          {money(m?.floating)} USD · {t("Exposure", "Risiko")} {money(m?.risk)}{" "}
          USD ·{" "}
          {number(
            (Date.now() - (a.managed?.at ?? held.opened ?? NaN)) / 60000,
            1,
          )}{" "}
          min
        </p>
      )}
      <div className="auto-actions">
        <button
          disabled={s.control === "stopped"}
          onClick={() => void act("start-observer")}
        >
          {t("Start Observer", "Mulai Observer")}
        </button>
        <button
          disabled={!running || !!a.managed || a.unresolved}
          onClick={() => void act("start-paper")}
        >
          {t("Start Paper Trading", "Mulai simulasi")}
        </button>
        <button disabled={!running} onClick={() => void act("pause")}>
          {t("Pause new entries", "Jeda entri baru")}
        </button>
        <button
          disabled={s.control === "stopped"}
          onClick={() => void act("stop-demo")}
        >
          {t("Stop autonomous demo", "Hentikan demo otomatis")}
        </button>
        <a href="#/trading/test">
          {t("Prepare autonomous demo", "Siapkan demo otomatis")} →
        </a>
      </div>
      {tab === "risk" && (
        <p>
          {t("Broker equity", "Ekuitas broker")} {money(d?.equity)} USD ·{" "}
          {t("Free margin", "Margin bebas")} {money(d?.free)} USD ·{" "}
          {t("Simulated equity", "Ekuitas simulasi")} {money(s.paper?.equity)}{" "}
          USD · {t("Loss streak", "Rugi berturut")} {s.paper?.streak ?? "—"} ·{" "}
          {t("Plan budget", "Anggaran rencana")} {money(proposal?.budget)} USD
        </p>
      )}
      {tab && tab !== "execution" && (
        <>
          {risk}
          {receipt && (
            <p>
              {t("Last demo response", "Respons demo terakhir")} ·{" "}
              {receipt.unsent
                ? t(
                    "Preflight failed. No request sent.",
                    "Pemeriksaan akhir gagal. Permintaan tidak dikirim.",
                  )
                : (
                    receipts[receipt.retcode ?? 0] ??
                    "Check MT5 history|Periksa riwayat MT5"
                  ).split("|")[en ? 0 : 1]}
            </p>
          )}
          {p?.preview && (
            <p>
              {t(
                "Single-use technical BUY with fixed protection. Excluded from performance.",
                "Uji BUY sekali pakai dengan proteksi tetap. Tidak dihitung dalam kinerja.",
              )}
            </p>
          )}
          {s.mode === "paper" && (
            <p>
              {t(
                "Select Start Observer to prepare demo execution.",
                "Pilih Mulai Observer untuk menyiapkan demo.",
              )}
            </p>
          )}
          <p>
            {t(
              "Verify the pinned USD demo and HAObserver, then review broker properties, costs and research capital.",
              "Verifikasi demo USD dan HAObserver, lalu tinjau properti broker, biaya dan modal riset.",
            )}{" "}
            <a href="#/settings/costs">{t("Review costs", "Tinjau biaya")} →</a>
          </p>
          {a.session && (
            <p className="ok">
              {t(
                "Autonomous demo running since ",
                "Demo otomatis berjalan sejak ",
              )}
              {localTime(a.session.since)}
              {t(
                " until you press Stop autonomous demo.",
                " sampai Anda menekan Hentikan demo otomatis.",
              )}
            </p>
          )}
          <PairPicker state={s} en={en} act={act} held={!!held} />
          <SignalSource state={s} en={en} act={act} held={!!held} />
          {s.autonomy.signal.source === "mermaid" ? (
            <MermaidStyle state={s} en={en} act={act} held={!!held} />
          ) : (
            <label>
              {t("Position protection", "Perlindungan posisi")}{" "}
              <select
                value={a.policy}
                disabled={!!held || a.unresolved}
                onChange={(e) => {
                  if (
                    confirm(
                      t(
                        "Confirm that you verified this policy in simulation and want it on future entries.",
                        "Konfirmasikan kebijakan sudah diuji dalam simulasi dan ingin digunakan untuk entri berikut.",
                      ),
                    )
                  )
                    void act("management", e.target.value);
                }}
              >
                {["fixed", "breakEven", "trailing", "time", "invalidation"].map(
                  (x) => (
                    <option key={x} value={x}>
                      {label(x, en)}
                    </option>
                  ),
                )}
              </select>
            </label>
          )}
          <p>
            {t(
              "Pause keeps authorized protection. Stop revokes changes and leaves broker SL/TP in place. Emergency Stop is in the global safety controls.",
              "Jeda mempertahankan proteksi berizin. Berhenti mencabut perubahan dan mempertahankan SL/TP broker. Gunakan kontrol global untuk penghentian darurat.",
            )}
          </p>
          {tab !== "risk" && (
            <>
              {!a.enabled && (
                <p>
                  {t(
                    "Demo disabled. Owner deployment requires",
                    "Demo nonaktif. Konfigurasi pemilik memerlukan",
                  )}{" "}
                  TRADING_MODE=demo · DEMO_EXECUTION=true · MT5_ENABLED=true ·
                  MT5_CHARTS=true
                </p>
              )}
              {!a.ready && (
                <p>
                  {t(
                    "Require fresh quotes, verified charts, complete costs, trading permission, running state and no exposure.",
                    "Perlu harga baru, grafik terverifikasi, biaya lengkap, izin transaksi, status berjalan dan tanpa posisi.",
                  )}
                </p>
              )}
              <div className="auto-actions">
                <button
                  disabled={!a.ready}
                  onClick={() => void act("prepare-demo")}
                >
                  {t("Prepare autonomous demo", "Siapkan demo otomatis")}
                </button>
                <button
                  disabled={!a.ready}
                  onClick={() => void act("preview-test")}
                >
                  {t("Preview technical BUY", "Pratinjau uji BUY")}
                </button>
              </div>
            </>
          )}
          {proposal && (
            <p>
              {plan?.plan.instrument} {plan?.plan.action} ·{" "}
              {number(proposal.volume)} lot @ {price(proposal.entry)} · SL{" "}
              {price(proposal.stop)} · TP {price(proposal.target)} · USD ·{" "}
              {t("Estimated costs", "Estimasi biaya")} {money(proposal.costs)} +
              spread {money(plan?.execution.spreadCost)} ·{" "}
              {t("Maximum estimated loss", "Estimasi rugi maksimum")}{" "}
              {money(proposal.estimatedRisk)} · {t("Reward", "Imbalan")}{" "}
              {money(proposal.estimatedReward)} · R/R {number(proposal.ratio)} ·
              Margin {money(proposal.margin)} /{" "}
              {money(plan?.execution.available)} ·{" "}
              {localTime(plan?.execution.expires)}
            </p>
          )}
          {tab !== "risk" && p && (
            <button
              disabled={!a.ready || (!!p.preview && !v?.approved)}
              onClick={() =>
                confirmAction(
                  p.preview
                    ? "confirm-test"
                    : p.confirmed
                      ? "start-demo"
                      : "arm-demo",
                  p.preview || !p.confirmed
                    ? t(
                        "Authorize one pinned demo order with the displayed limits and protection until ",
                        "Izinkan satu order demo sesuai batas dan proteksi sampai ",
                      ) +
                        localTime(p.expires) +
                        "?"
                    : t(
                        "Start autonomous demo trading on the pinned account until you press Stop? Every entry still passes all risk, cost and exposure checks. A restart returns to Observer.",
                        "Mulai demo otomatis di akun yang dipin sampai Anda menekan Hentikan? Setiap entri tetap melewati semua cek risiko, biaya dan posisi. Restart server kembali ke Observer.",
                      ),
                )
              }
            >
              {p.preview
                ? t("Confirm one technical BUY", "Konfirmasi satu uji BUY")
                : p.confirmed
                  ? t("Start autonomous demo", "Mulai demo otomatis")
                  : t("Arm demo", "Izinkan demo")}
            </button>
          )}
        </>
      )}
      {tab === "execution" && (
        <>
          <h3>{t("Completed transactions", "Transaksi selesai")}</h3>
          {a.outcomes.length === 0
            ? "—"
            : a.outcomes.map((x) => {
                const b = x.body as {
                  at: number;
                  channel: string;
                  reason: string;
                  pnl: number;
                  exit: number;
                  outcome?: {
                    duration?: number;
                    costs?: number;
                    details?: {
                      duration?: number;
                      profit?: number;
                      commission?: number;
                      swap?: number;
                      fee?: number;
                    };
                  };
                };
                return (
                  <p key={x.id}>
                    {localTime(b.at)} · {b.channel} ·{" "}
                    {label(
                      b.channel === "paper" && b.reason === "stop"
                        ? "SL"
                        : b.reason,
                      en,
                    )}{" "}
                    · USD {money(b.pnl)} · {t("Exit", "Keluar")} {price(b.exit)}{" "}
                    · {t("Costs", "Biaya")} {money(b.outcome?.costs)} USD ·{" "}
                    {number(
                      (b.outcome?.duration ??
                        b.outcome?.details?.duration ??
                        NaN) / 60000,
                      1,
                    )}{" "}
                    min
                    {b.outcome?.details && (
                      <>
                        <br />
                        {t("Gross", "Bruto")} {money(b.outcome.details.profit)}{" "}
                        · {t("Commission", "Komisi")}{" "}
                        {money(b.outcome.details.commission)} · Swap{" "}
                        {money(b.outcome.details.swap)} ·{" "}
                        {t("Fee", "Biaya lainnya")}{" "}
                        {money(b.outcome.details.fee)}
                      </>
                    )}
                  </p>
                );
              })}
        </>
      )}
      {tab === "autonomous" && <SystemSummary state={s} en={en} />}
      <details open={!!tab}>
        <summary>{t("Activity timeline", "Urutan aktivitas")}</summary>
        {a.timeline.map((x) => (
          <div className="auto-event" key={x.id}>
            {clockTime(x.at)} · {label((x.body as { state: string }).state, en)}
          </div>
        ))}
      </details>
    </section>
  );
}
