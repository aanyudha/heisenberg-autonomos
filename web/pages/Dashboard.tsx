import { Autonomy } from "../Autonomy.js";
import React from "react";
import type { AppState } from "../types.js";
import { OnboardingChecklist } from "../layout.js";
import {
  MetricCard,
  ProgressCard,
  Section,
  StatusBadge,
  EmptyState,
  InfoTip,
  TechnicalDetails,
} from "../ui.js";
import {
  clockTime,
  describeEvent,
  duration,
  friendlyError,
  localTime,
  mermaidActivity,
  mermaidDecision,
  mermaidExplanation,
  money,
  number,
  pct,
  price,
  recommendedAction,
  significantEvents,
  statusLabel,
  translateStatus,
  marketTerm,
  predictionText,
  tr,
  trendLabel,
} from "../utils.js";

const TERMS: Record<string, [string, string]> = {
  BUY: [
    "BUY berarti membeli; berharap harga naik. Sistem hanya dapat mengusulkan, bukan mengeksekusi di mode observer.",
    "BUY means buying; expecting price to rise. The system can only propose, not execute in observer mode.",
  ],
  SELL: [
    "SELL berarti menjual; berharap harga turun.",
    "SELL means selling; expecting price to fall.",
  ],
  WAIT: [
    "WAIT berarti menunggu tanpa membuka posisi.",
    "WAIT means wait without opening a position.",
  ],
  SL: [
    "Stop Loss adalah batas kerugian otomatis.",
    "Stop Loss is an automatic loss limit.",
  ],
  TP: [
    "Take Profit adalah target laba otomatis.",
    "Take Profit is an automatic profit target.",
  ],
  Lot: ["Lot adalah ukuran volume transaksi.", "Lot is the trade volume size."],
  Pip: [
    "Pip adalah satuan pergerakan harga. Untuk EURUSD biasanya 0,0001.",
    "A pip is a price movement unit. For EURUSD it is usually 0.0001.",
  ],
  Spread: [
    "Spread adalah selisih harga bid dan ask.",
    "Spread is the difference between bid and ask.",
  ],
  Balance: [
    "Balance adalah saldo akun tanpa laba/rugi mengambang.",
    "Balance is account cash excluding floating profit and loss.",
  ],
  Equity: [
    "Equity adalah saldo ditambah laba/rugi mengambang.",
    "Equity is balance plus floating profit and loss.",
  ],
  Margin: [
    "Margin adalah dana yang ditahan untuk posisi terbuka.",
    "Margin is funds reserved for open positions.",
  ],
  "Free margin": [
    "Free margin adalah dana yang masih tersedia untuk posisi baru.",
    "Free margin is funds still available for new positions.",
  ],
  Drawdown: [
    "Drawdown adalah penurunan ekuitas dari puncaknya.",
    "Drawdown is the equity decline from its peak.",
  ],
  "Risk/reward": [
    "Risk/reward membandingkan potensi rugi dan potensi laba.",
    "Risk/reward compares potential loss to potential reward.",
  ],
  "Floating profit/loss": [
    "Laba/rugi mengambang berasal dari posisi yang masih terbuka.",
    "Floating profit/loss comes from open positions.",
  ],
  "Realized profit/loss": [
    "Laba/rugi terealisasi berasal dari posisi yang sudah ditutup.",
    "Realized profit/loss comes from closed positions.",
  ],
  Bullish: [
    "Bullish berarti tren cenderung naik.",
    "Bullish means the trend tends upward.",
  ],
  Bearish: [
    "Bearish berarti tren cenderung turun.",
    "Bearish means the trend tends downward.",
  ],
  Sideways: [
    "Sideways berarti harga bergerak mendatar.",
    "Sideways means price moves without direction.",
  ],
  EMA: [
    "EMA adalah rata-rata harga bergerak eksponensial.",
    "EMA is an exponential moving average of price.",
  ],
  RSI: [
    "RSI mengukur momentum; di atas 70 jenuh beli, di bawah 30 jenuh jual.",
    "RSI measures momentum; above 70 is overbought, below 30 is oversold.",
  ],
  ATR: [
    "ATR mengukur volatilitas rata-rata.",
    "ATR measures average volatility.",
  ],
  Volatility: [
    "Volatility menunjukkan besar fluktuasi harga.",
    "Volatility shows how much price fluctuates.",
  ],
};

export function Term({
  children,
  term,
  en,
}: {
  children?: React.ReactNode;
  term: string;
  en: boolean;
}) {
  const hit = TERMS[term];
  if (!hit) return <>{children ?? term}</>;
  return (
    <span className="term">
      {children ?? term}
      <InfoTip label={term} text={en ? hit[1] : hit[0]} en={en} />
    </span>
  );
}

export function DashboardPage({
  act,
  state,
  en,
  simple,
  onNavigate,
  guideOpen,
  onCloseGuide,
  onOpenGuide,
}: {
  state: AppState;
  en: boolean;
  simple: boolean;
  onNavigate: (section: string, sub: string) => void;
  act: (a: string, v?: string) => Promise<void>;
  guideOpen: boolean;
  onCloseGuide: () => void;
  onOpenGuide: () => void;
}) {
  const health = state.mt5Health;
  const inspection = state.workspace.inspection;
  const clock = inspection?.clock;
  const market = state.market;
  const closes = market?.closes ?? [];
  const min = Math.min(...closes),
    max = Math.max(...closes);
  const fresh = health
    ? health.components.tickFreshness.state === "ok"
    : !!state.connected &&
      !!market &&
      clock?.status === "CURRENT" &&
      Date.now() - market.at >= -1000 &&
      Date.now() - market.at <= 10000;
  const healthCode = (key: keyof NonNullable<typeof health>["components"]) => {
    const c = health?.components[key];
    if (!c) return "UNAVAILABLE";
    if (c.state === "ok") return "CONNECTED";
    if (c.state === "stale") return "STALE_DATA";
    if (c.state === "blocked") return c.reason ?? "BLOCKED";
    if (c.state === "failed") return c.reason ?? "DISCONNECTED";
    return "UNAVAILABLE";
  };
  const healthDetail = (
    key: keyof NonNullable<typeof health>["components"],
  ) => {
    const c = health?.components[key];
    if (!c) return tr(en, "Belum diperiksa", "Not checked");
    if (c.state === "ok")
      return c.ageMs != null
        ? tr(en, "Terkini · ", "Current · ") + duration(c.ageMs)
        : tr(en, "Terverifikasi", "Verified");
    // Section 60 M8: keep the last successful observation visible.
    const since = c.lastOk
      ? " · " + tr(en, "terakhir baik ", "last ok ") + localTime(c.lastOk)
      : " · " + tr(en, "belum pernah baik", "never ok");
    if (c.reason) return translateStatus(c.reason, en) + since;
    if (c.state === "stale") return tr(en, "Data lama", "Stale") + since;
    if (c.state === "unknown") return tr(en, "Belum diperiksa", "Not checked");
    return tr(en, "Perlu perhatian", "Needs attention") + since;
  };
  const analysis = state.workspace.analysis;
  const decision = mermaidDecision(state, en);
  const activity = mermaidActivity(state, en);
  const explanation = mermaidExplanation(state, en);
  const next = recommendedAction(state, en);
  const demo = state.connected ? state.demo : null;
  const hasDemo = !!demo && Number.isFinite(demo.balance);
  const paper = state.paper;
  const events = significantEvents(
    state.events,
    en,
    8,
    state.reliability?.rows,
  );
  const failures = state.workspace.failure;

  const { dayPnl, weekPnl } = state.realized;
  const loss =
    paper?.day && paper.day > 0 && paper.equity !== undefined
      ? Math.max(0, ((paper.day - paper.equity) * 100) / paper.day)
      : null;
  const drawdown =
    paper &&
    typeof paper.peak === "number" &&
    typeof paper.equity === "number" &&
    paper.peak > 0
      ? ((paper.peak - paper.equity) / paper.peak) * 100
      : null;
  const risk = state.risk;
  const restrictions: string[] = [];
  if (state.control === "stopped")
    restrictions.push(tr(en, "Emergency Stop aktif", "Emergency Stop active"));
  if (state.control === "paused")
    restrictions.push(tr(en, "Operasi dijeda", "Operations paused"));
  if (!state.connected)
    restrictions.push(
      tr(en, "Menunggu verifikasi pasar", "Awaiting market verification"),
    );
  if (analysis?.conflicts?.length)
    restrictions.push(
      tr(en, "Konflik grafik: ", "Chart conflict: ") +
        analysis.conflicts.join(", "),
    );
  if (analysis && !analysis.validation.approved)
    restrictions.push(
      tr(en, "Validasi risiko: ", "Risk validation: ") +
        translateStatus(analysis.validation.reason, en),
    );
  if (state.mode === "observer")
    restrictions.push(
      tr(
        en,
        "Mode observer: entri tidak diizinkan",
        "Observer mode: entries not allowed",
      ),
    );
  if (state.mode === "paper")
    restrictions.push(
      tr(
        en,
        "Mode paper: simulasi internal saja",
        "Paper mode: internal simulation only",
      ),
    );

  const views = analysis?.views ?? [];
  const frames = ["D1", "H4", "H1", "M30", "M15", "M5"];
  const h1 = views.find((v) => v.key === "H1") ?? views[0];
  const plan = analysis?.plan;
  const proposal = analysis?.validation.proposal;
  const position = paper?.position;

  const statusRows: { label: string; code: string; detail: string }[] = [
    {
      label: tr(en, "Layanan Heisenberg", "Heisenberg service"),
      code: "CONNECTED",
      detail:
        tr(en, "Lokal · ", "Local · ") + duration(state.health.uptime * 1000),
    },
    {
      label: tr(en, "Terminal MetaTrader 5", "MetaTrader 5 terminal"),
      code: health
        ? healthCode("terminalConnectivity")
        : state.terminalAvailable
          ? "CONNECTED"
          : state.terminalAvailable === false
            ? "DISCONNECTED"
            : "UNAVAILABLE",
      detail: health
        ? healthDetail("terminalConnectivity")
        : state.terminalAvailable == null
          ? "—"
          : state.terminalAvailable
            ? tr(en, "Terdeteksi", "Detected")
            : tr(en, "Tidak terdeteksi", "Not detected"),
    },
    {
      label: tr(en, "Koneksi broker", "Broker connectivity"),
      code: health
        ? healthCode("brokerAuthentication")
        : state.brokerConnected
          ? "CONNECTED"
          : state.brokerConnected === false
            ? "DISCONNECTED"
            : "UNAVAILABLE",
      detail: health
        ? healthDetail("brokerAuthentication")
        : state.brokerConnected
          ? tr(en, "Terhubung", "Connected")
          : failures
            ? friendlyError(failures.reason, en).what
            : tr(en, "Belum terverifikasi", "Unverified"),
    },
    {
      label: tr(en, "Identitas akun", "Account identity"),
      code: health
        ? healthCode("accountVerification")
        : inspection?.identity
          ? "VERIFIED"
          : inspection?.classification
            ? "ACCOUNT_MISMATCH"
            : "UNAVAILABLE",
      detail: health
        ? healthDetail("accountVerification")
        : inspection?.identity
          ? tr(en, "Sesuai", "Verified")
          : inspection?.classification
            ? tr(en, "Belum sesuai", "Not verified")
            : tr(en, "Belum diperiksa", "Not checked"),
    },
    {
      label: tr(en, "Heartbeat IPC", "IPC heartbeat"),
      code: health ? healthCode("ipcHeartbeat") : "UNAVAILABLE",
      detail: health
        ? healthDetail("ipcHeartbeat")
        : tr(en, "Belum diperiksa", "Not checked"),
    },
    {
      label: tr(en, "Heartbeat HAObserver", "HAObserver heartbeat"),
      code: health ? healthCode("observerHeartbeat") : "UNAVAILABLE",
      detail: health
        ? healthDetail("observerHeartbeat")
        : tr(en, "Belum diperiksa", "Not checked"),
    },
    {
      label: tr(en, "Sinkronisasi jam", "Clock synchronization"),
      code: health ? healthCode("clockSynchronization") : "UNAVAILABLE",
      detail: health
        ? healthDetail("clockSynchronization")
        : tr(en, "Belum diperiksa", "Not checked"),
    },
    {
      label: tr(en, "Bukti grafik", "Chart evidence"),
      code: health ? healthCode("chartEvidence") : "UNAVAILABLE",
      detail: health
        ? healthDetail("chartEvidence")
        : tr(en, "Belum diperiksa", "Not checked"),
    },
    {
      label: tr(en, "Kelayakan trading", "Trading eligibility"),
      code: health ? healthCode("tradingEligibility") : "UNAVAILABLE",
      detail: health
        ? healthDetail("tradingEligibility")
        : tr(en, "Belum diperiksa", "Not checked"),
    },
    {
      label: tr(en, "Klasifikasi akun", "Account classification"),
      code:
        inspection?.classification === "demo"
          ? "DEMO"
          : inspection?.classification
            ? "INVALID"
            : "UNAVAILABLE",
      detail:
        inspection?.classification ?? tr(en, "Belum tersedia", "Unavailable"),
    },
    {
      label: tr(en, "Mesin Mermaid", "Mermaid engine"),
      code: state.mermaid.enabled ? state.mermaid.status : "DISABLED",
      detail: activity.label,
    },
    {
      label: tr(en, "Mode trading", "Trading mode"),
      code:
        state.mode === "observer"
          ? "OBSERVER"
          : state.mode === "paper"
            ? "PAPER"
            : "DEMO",
      detail: state.autonomy?.session
        ? tr(
            en,
            "Demo otomatis aktif sampai Hentikan",
            "Autonomous demo on until Stop",
          )
        : state.mode === "observer"
          ? state.autonomy?.enabled
            ? tr(
                en,
                "Observer sampai Anda menekan Siapkan → Konfirmasi → Mulai demo",
                "Observer until you press Prepare → Confirm → Start demo",
              )
            : tr(
                en,
                "Observer · live dinonaktifkan",
                "Observer · live disabled",
              )
          : state.mode === "paper"
            ? tr(en, "Paper internal", "Internal paper")
            : tr(en, "Demo dengan persetujuan", "Demo with approval"),
    },
    {
      label: tr(en, "Sesi pasar", "Market session"),
      code: inspection?.session
        ? "CONNECTED"
        : state.connected
          ? "PAUSED"
          : "UNAVAILABLE",
      detail: inspection?.session
        ? tr(en, "Aktif", "Open")
        : state.connected
          ? tr(en, "Di luar sesi", "Outside session")
          : tr(en, "Belum diketahui", "Unknown"),
    },
    {
      label: tr(en, "Kesegaran data pasar", "Market data freshness"),
      code: health
        ? healthCode("tickFreshness")
        : fresh
          ? "CURRENT"
          : state.connected
            ? "STALE_DATA"
            : "UNAVAILABLE",
      detail: health
        ? healthDetail("tickFreshness")
        : market
          ? fresh
            ? tr(en, "Terkini · ", "Fresh · ") + clockTime(market.at)
            : tr(en, "Terakhir ", "Last ") + localTime(market.at)
          : tr(en, "Belum ada data", "No data"),
    },
    {
      label: tr(en, "Perlindungan risiko", "Risk protection"),
      code: state.control === "stopped" ? "STOPPED" : "READY",
      detail:
        state.control === "stopped"
          ? tr(en, "Dihentikan darurat", "Emergency stopped")
          : tr(
              en,
              "Mesin risiko deterministik aktif",
              "Deterministic risk engine active",
            ),
    },
    {
      label: tr(en, "Emergency Stop", "Emergency Stop"),
      code: state.control === "stopped" ? "EMERGENCY_STOPPED" : "READY",
      detail:
        state.control === "stopped"
          ? tr(
              en,
              "Aktif · semua operasi berhenti",
              "Active · all operations stopped",
            )
          : tr(en, "Tidak aktif", "Not active"),
    },
  ];

  return (
    <div className="page dashboard">
      <div className="page-head">
        <div>
          <h1>{tr(en, "Dashboard", "Dashboard")}</h1>
          <p className="muted">
            {tr(
              en,
              "Ringkasan operasi harian. Semua status berasal dari data nyata.",
              "Daily operations summary. All statuses come from real data.",
            )}
          </p>
        </div>
        <div className="page-actions">
          <button type="button" onClick={() => onNavigate("trading", "market")}>
            {tr(en, "Buka Trading", "Open Trading")}
          </button>
          <button type="button" onClick={onOpenGuide}>
            {tr(en, "Panduan awal", "Getting started")}
          </button>
        </div>
      </div>

      <Autonomy state={state} en={en} act={act} />
      {(failures || state.control === "stopped" || next.tone === "danger") && (
        <div className={"banner banner-" + next.tone} role="alert">
          <div>
            <strong>{next.title}</strong>
            <p>{next.detail}</p>
            {failures && (
              <p className="small">
                {friendlyError(failures.reason, en).what}{" "}
                {friendlyError(failures.reason, en).next}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() =>
              onNavigate(
                ...(next.route.replace("#/", "").split("/") as [
                  string,
                  string,
                ]),
              )
            }
          >
            {next.label ?? tr(en, "Buka", "Open")}
          </button>
        </div>
      )}

      <Section
        title={tr(en, "Status sistem", "System status")}
        subtitle={tr(
          en,
          "Status tidak pernah ditampilkan sehat tanpa bukti.",
          "Status is never shown healthy without evidence.",
        )}
      >
        <div className="status-grid">
          {statusRows.map((r) => {
            const s = statusLabel(r.code, en);
            return (
              <div key={r.label} className="status-row">
                <span className="status-label">{r.label}</span>
                <StatusBadge tone={s.tone}>{s.label}</StatusBadge>
                <span className="muted small">{r.detail}</span>
              </div>
            );
          })}
        </div>
        {health && (
          <div className="muted small">
            {tr(en, "Bukti terakhir", "Last evidence")}{" "}
            {health.lastVerified ? localTime(health.lastVerified) : "—"} ·{" "}
            {tr(en, "Usia bukti", "Evidence age")}{" "}
            {health.evidenceAgeMs != null
              ? duration(health.evidenceAgeMs)
              : "—"}{" "}
            · {tr(en, "Pemulihan", "Recovery")}{" "}
            {health.recovery && typeof health.recovery === "object"
              ? translateStatus(
                  String((health.recovery as { status?: string }).status ?? ""),
                  en,
                )
              : "—"}
          </div>
        )}
        {health && health.blockers.length > 0 && (
          <div className="banner banner-warning" role="status">
            <div>
              <strong>{tr(en, "Blocker aktif", "Active blockers")}</strong>
              <ul>
                {health.blockers.map((b, i) => (
                  <li key={i}>
                    {translateStatus(b.code, en)} · {b.hint}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
        {!simple && (
          <TechnicalDetails
            label={tr(en, "Lihat detail teknis", "View technical details")}
            en={en}
            data={{
              control: state.control,
              mode: state.mode,
              online: state.connected,
              inspection,
              mt5Health: health ?? null,
              clock: clock
                ? {
                    status: clock.status,
                    at: clock.at,
                    offsetSeconds: clock.offsetSeconds,
                  }
                : null,
              marketAt: market?.at ?? null,
            }}
          />
        )}
      </Section>

      <div className="dash-grid">
        <Section
          title={tr(en, "Ringkasan akun", "Account summary")}
          subtitle={tr(
            en,
            "Akun MT5 demo dan akun paper ditampilkan terpisah.",
            "MT5 demo account and paper account are shown separately.",
          )}
        >
          {!hasDemo ? (
            <EmptyState
              title={tr(
                en,
                "Informasi akun MT5 belum tersedia.",
                "MT5 account information is not available yet.",
              )}
              detail={
                state.connected
                  ? tr(
                      en,
                      "Akun tersambung tetapi data akun belum terverifikasi.",
                      "Account is connected but account data is not verified.",
                    )
                  : tr(
                      en,
                      "Hubungkan akun demo MT5 untuk menampilkan saldo dan margin.",
                      "Connect an MT5 demo account to show balance and margin.",
                    )
              }
            />
          ) : (
            <>
              <div className="badge-line">
                <StatusBadge tone="info">
                  {tr(en, "Akun MT5 demo", "MT5 demo account")}
                </StatusBadge>
                <span className="muted small">
                  {tr(
                    en,
                    "Sumber: bukti broker terverifikasi",
                    "Source: verified broker evidence",
                  )}
                </span>
              </div>
              <div className="metric-grid">
                <MetricCard
                  label={tr(en, "Jenis akun", "Account type")}
                  value={String(inspection?.classification ?? "—")}
                />
                <MetricCard
                  label={tr(en, "Mata uang", "Currency")}
                  value={String(inspection?.currency ?? "—")}
                />
                <MetricCard
                  label={tr(en, "Nomor akun", "Account number")}
                  value={tr(en, "Disamarkan", "Masked")}
                  sub={tr(
                    en,
                    "Lihat Pengaturan → Koneksi MT5",
                    "See Settings → MT5 Connection",
                  )}
                />
                <MetricCard
                  label={tr(en, "Saldo", "Balance")}
                  value={money(demo.balance)}
                />
                <MetricCard
                  label={tr(en, "Ekuitas", "Equity")}
                  value={money(demo.equity)}
                />
                <MetricCard
                  label={tr(en, "Margin bebas", "Free margin")}
                  value={money(demo.free)}
                />
                <MetricCard
                  label={tr(en, "Margin terpakai", "Used margin")}
                  value={money(demo.margin)}
                />
                <MetricCard
                  label={tr(en, "Level margin", "Margin level")}
                  value={
                    demo.margin > 0 && Number.isFinite(demo.equity)
                      ? pct((demo.equity / demo.margin) * 100)
                      : "—"
                  }
                  sub={
                    demo.margin > 0
                      ? ""
                      : tr(en, "Tidak ada margin terpakai", "No used margin")
                  }
                />
                <MetricCard
                  label={tr(en, "Laba/rugi mengambang", "Floating P/L")}
                  value={money(demo.floating)}
                />
                <MetricCard
                  label={tr(en, "Posisi terbuka", "Open positions")}
                  value={String(demo.positions ?? "—")}
                />
                <MetricCard
                  label={tr(en, "Pending order", "Pending orders")}
                  value={String(demo.pending ?? "—")}
                />
              </div>
            </>
          )}
          <div className="divider" />
          <div className="badge-line">
            <StatusBadge tone="neutral">
              {tr(en, "Akun paper internal", "Internal paper account")}
            </StatusBadge>
            <span className="muted small">
              {tr(
                en,
                "Simulasi internal, bukan akun broker",
                "Internal simulation, not a broker account",
              )}
            </span>
          </div>
          {paper && Number.isFinite(paper.balance) ? (
            <div className="metric-grid">
              <MetricCard
                label={tr(en, "Saldo paper", "Paper balance")}
                value={money(paper.balance)}
              />
              <MetricCard
                label={tr(en, "Ekuitas paper", "Paper equity")}
                value={money(paper.equity)}
              />
              <MetricCard
                label={tr(
                  en,
                  "Laba/rugi terealisasi hari ini",
                  "Today's realized P/L",
                )}
                value={dayPnl === null ? "—" : money(dayPnl)}
                sub={
                  dayPnl === null
                    ? tr(en, "Belum ada transaksi tutup", "No closed trades")
                    : undefined
                }
              />
              <MetricCard
                label={tr(
                  en,
                  "Laba/rugi terealisasi minggu ini",
                  "Weekly realized P/L",
                )}
                value={weekPnl === null ? "—" : money(weekPnl)}
                sub={
                  weekPnl === null
                    ? tr(en, "Belum ada transaksi tutup", "No closed trades")
                    : undefined
                }
              />
            </div>
          ) : (
            <EmptyState
              title={tr(
                en,
                "Informasi akun paper belum tersedia.",
                "Paper account information is not available.",
              )}
            />
          )}
          <p className="muted small">
            {tr(
              en,
              "Data historis, sintetis, dan prediksi bayangan tidak digabung ke statistik ini.",
              "Historical, synthetic and shadow data are not mixed into these statistics.",
            )}
          </p>
        </Section>

        <Section
          title={tr(en, "Tindakan berikutnya", "Next recommended action")}
          subtitle={tr(
            en,
            "Berdasarkan kondisi sistem saat ini.",
            "Based on the current system state.",
          )}
        >
          <div className={"action-card tone-" + next.tone}>
            <StatusBadge tone={next.tone}>{next.title}</StatusBadge>
            <p>{next.detail}</p>
            <button
              type="button"
              onClick={() =>
                onNavigate(
                  ...(next.route.replace("#/", "").split("/") as [
                    string,
                    string,
                  ]),
                )
              }
            >
              {next.label ?? tr(en, "Buka langkah", "Open step")}
            </button>
          </div>
          <div className="divider" />
          <h3>{tr(en, "Status pembelajaran", "Learning status")}</h3>
          <div className="status-grid single">
            {[
              [
                tr(en, "Pembelajaran otomatis", "Automatic learning"),
                state.mermaid.auto ? "CONNECTED" : "DISABLED",
              ],
              [
                tr(en, "Pelatihan ulang otomatis", "Automatic retraining"),
                state.mermaid.retrain ? "CONNECTED" : "DISABLED",
              ],
              [
                tr(en, "Mode bayangan", "Shadow mode"),
                state.mermaid.shadow ? "READY" : "DISABLED",
              ],
              [tr(en, "Promosi otomatis", "Automatic promotion"), "DISABLED"],
            ].map(([label, code]) => {
              const s = statusLabel(code, en);
              return (
                <div key={label} className="status-row">
                  <span className="status-label">{label}</span>
                  <StatusBadge tone={s.tone}>{s.label}</StatusBadge>
                </div>
              );
            })}
          </div>
        </Section>
      </div>

      <Section
        title={tr(en, "Keputusan Mermaid Logic", "Mermaid Logic decision")}
        subtitle={tr(
          en,
          "Aktivitas nyata mesin lokal. Bukan saran investasi.",
          "Real activity of the local engine. Not investment advice.",
        )}
        action={
          <button
            type="button"
            onClick={() => onNavigate("mermaid", "overview")}
          >
            {tr(en, "Buka Mermaid Logic", "Open Mermaid Logic")}
          </button>
        }
      >
        <div className="decision-grid">
          <div className="decision-main">
            <div className="badge-line">
              <StatusBadge tone={activity.tone}>{activity.label}</StatusBadge>
              <span className="muted small">
                {tr(en, "Model aktif: ", "Active model: ")}
                {state.mermaid.active
                  ? state.mermaid.active.slice(0, 8)
                  : tr(en, "belum ada", "none")}
              </span>
            </div>
            <p className="explanation">{explanation}</p>
            <dl className="kv">
              <div>
                <dt>{tr(en, "Instrumen", "Instrument")}</dt>
                <dd>{state.symbol}</dd>
              </div>
              <div>
                <dt>{tr(en, "Kerangka utama", "Primary timeframe")}</dt>
                <dd>H1</dd>
              </div>
              <div>
                <dt>{tr(en, "Tren H1", "H1 trend")}</dt>
                <dd>{trendLabel(h1?.direction, en).text}</dd>
              </div>
              <div>
                <dt>{tr(en, "Analisis terakhir", "Last analysis")}</dt>
                <dd>{localTime(analysis?.analysis.at)}</dd>
              </div>
              <div>
                <dt>{tr(en, "Prediksi terakhir", "Last prediction")}</dt>
                <dd>{localTime(decision.prediction?.at)}</dd>
              </div>
              <div>
                <dt>{tr(en, "Evaluasi berikutnya", "Next evaluation")}</dt>
                <dd>{localTime(decision.prediction?.next)}</dd>
              </div>
              <div>
                <dt>
                  {tr(en, "Ketersediaan prediksi", "Prediction availability")}
                </dt>
                <dd>
                  {decision.predictionFresh
                    ? tr(en, "Tersedia", "Available")
                    : decision.prediction
                      ? tr(en, "Tersimpan (historis)", "Saved (historical)")
                      : tr(en, "Belum tersedia", "Not available")}
                </dd>
              </div>
              <div>
                <dt>{tr(en, "Kelayakan eksekusi", "Execution eligibility")}</dt>
                <dd>
                  {decision.executionEligible
                    ? tr(
                        en,
                        "Memenuhi syarat izin",
                        "Eligible under permissions",
                      )
                    : tr(en, "Diblokir", "Blocked")}
                </dd>
              </div>
            </dl>
            <div className="distinction-grid">
              <div>
                <StatusBadge tone={analysis ? "info" : "neutral"}>
                  {tr(en, "Analisis deterministik", "Deterministic analysis")}
                </StatusBadge>
                <p className="muted small">
                  {tr(
                    en,
                    "Perhitungan indikator dari candle tertutup.",
                    "Indicator calculation from closed candles.",
                  )}
                </p>
              </div>
              <div>
                <StatusBadge tone={decision.prediction ? "info" : "neutral"}>
                  {tr(en, "Prediksi Mermaid", "Mermaid prediction")}
                </StatusBadge>
                <p className="muted small">
                  {tr(
                    en,
                    "Hipotesis arah dari model lokal. Tanpa probabilitas terkalibrasi.",
                    "Direction hypothesis from the local model. No calibrated probability.",
                  )}
                </p>
              </div>
              <div>
                <StatusBadge
                  tone={state.mermaid.shadow ? "warning" : "neutral"}
                >
                  {tr(en, "Bayangan", "Shadow")}
                </StatusBadge>
                <p className="muted small">
                  {tr(
                    en,
                    "Tidak dapat mengirim order.",
                    "Cannot submit orders.",
                  )}
                </p>
              </div>
              <div>
                <StatusBadge
                  tone={
                    proposal
                      ? analysis?.validation.approved
                        ? "success"
                        : "warning"
                      : "neutral"
                  }
                >
                  {tr(en, "Usulan rencana", "Proposed plan")}
                </StatusBadge>
                <p className="muted small">
                  {tr(
                    en,
                    "Rencana hanya usulan, belum tentu disetujui.",
                    "A plan is only a proposal and may not be approved.",
                  )}
                </p>
              </div>
            </div>
            {decision.blockers.length > 0 && (
              <div>
                <h3>
                  {tr(
                    en,
                    "Alasan yang mencegah eksekusi",
                    "Reasons preventing execution",
                  )}
                </h3>
                <ul className="bullets">
                  {decision.blockers.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              </div>
            )}
            {decision.prediction && (
              <p className="muted small">
                {tr(en, "Pesan model: ", "Model message: ")}
                {translateStatus(decision.prediction.source, en)} ·{" "}
                {predictionText(decision.prediction, en)}
              </p>
            )}
          </div>
          <div className="decision-side">
            <h3>{tr(en, "Bukti pendukung", "Supporting evidence")}</h3>
            {analysis && h1 ? (
              <ul className="bullets">
                <li>
                  EMA 20: {price(h1.fast, state.symbol)} · EMA 50:{" "}
                  {price(h1.slow, state.symbol)}
                </li>
                <li>RSI 14: {number(h1.rsi)}</li>
                <li>ATR 14: {price(h1.atr, state.symbol)}</li>
                <li>
                  {tr(en, "Struktur: ", "Structure: ") +
                    marketTerm(h1.structure, en)}
                </li>
              </ul>
            ) : (
              <p className="muted">
                {tr(
                  en,
                  "Belum ada bukti indikator.",
                  "No indicator evidence yet.",
                )}
              </p>
            )}
            <h3>{tr(en, "Bukti yang bertentangan", "Conflicting evidence")}</h3>
            {analysis?.conflicts?.length ? (
              <ul className="bullets">
                {analysis.conflicts.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            ) : (
              <p className="muted">
                {analysis
                  ? tr(
                      en,
                      "Tidak ada konflik terdeteksi.",
                      "No conflict detected.",
                    )
                  : tr(en, "Belum diperiksa.", "Not checked yet.")}
              </p>
            )}
            <h3>{tr(en, "Validasi risiko", "Risk validation")}</h3>
            <p>
              {analysis
                ? analysis.validation.approved
                  ? tr(
                      en,
                      "Disetujui oleh mesin risiko (usulan).",
                      "Approved by the risk engine (proposal).",
                    )
                  : tr(en, "Ditolak: ", "Rejected: ") +
                    translateStatus(analysis.validation.reason, en)
                : tr(
                    en,
                    "Belum ada usulan untuk divalidasi.",
                    "No proposal to validate yet.",
                  )}
            </p>
            {plan?.order && proposal && (
              <p className="muted small">
                {tr(en, "Usulan: ", "Proposal: ")}
                {plan.action} · {price(plan.order.entry, state.symbol)} · SL{" "}
                {price(plan.order.stop, state.symbol)} · TP{" "}
                {price(plan.order.target, state.symbol)}
              </p>
            )}
          </div>
        </div>
      </Section>

      {guideOpen && (
        <OnboardingChecklist
          state={state}
          en={en}
          onClose={onCloseGuide}
          onNavigate={onNavigate}
        />
      )}

      <div className="dash-grid">
        <Section
          title={tr(en, "Ringkasan pasar", "Market overview")}
          subtitle={tr(
            en,
            "Grafik dan data broker saat ini. Historis dibedakan.",
            "Charts and current broker data. Historical data is distinguished.",
          )}
          action={
            <button
              type="button"
              onClick={() => onNavigate("trading", "market")}
            >
              {tr(en, "Buka Trading", "Open Trading")}
            </button>
          }
        >
          {!market ? (
            <EmptyState
              title={tr(en, "Belum ada data pasar.", "No market data yet.")}
              detail={tr(
                en,
                "Data akan tampil setelah MT5 terhubung.",
                "Data appears after MT5 connects.",
              )}
            />
          ) : (
            <>
              {closes.length > 1 && (
                <figure className="price-chart">
                  <figcaption>
                    {state.symbol} · M5 ·{" "}
                    {fresh
                      ? tr(en, "Terkini", "Current")
                      : tr(en, "Historis", "Historical")}{" "}
                    · {localTime(market.at)}
                  </figcaption>
                  <svg
                    viewBox="0 0 600 156"
                    role="img"
                    aria-label={tr(en, "Harga penutupan M5", "M5 close prices")}
                  >
                    <polyline
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      points={closes
                        .map((v, i) =>
                          [
                            (i * 600) / (closes.length - 1),
                            max === min
                              ? 78
                              : 148 - (140 * (v - min)) / (max - min),
                          ].join(","),
                        )
                        .join(" ")}
                    />
                  </svg>
                </figure>
              )}
              <div className="metric-grid">
                <MetricCard
                  label={tr(en, "Simbol", "Symbol")}
                  value={state.symbol}
                />
                <MetricCard
                  label={
                    <Term term="Bid" en={en}>
                      Bid
                    </Term>
                  }
                  value={price(market.bid, state.symbol)}
                />
                <MetricCard
                  label={
                    <Term term="Ask" en={en}>
                      Ask
                    </Term>
                  }
                  value={price(market.ask, state.symbol)}
                />
                <MetricCard
                  label={
                    <Term term="Spread" en={en}>
                      Spread
                    </Term>
                  }
                  value={price(market.ask - market.bid, state.symbol)}
                />
                <MetricCard
                  label={tr(en, "Arah pasar", "Market direction")}
                  value={trendLabel(h1?.direction, en).text}
                />
                <MetricCard
                  label="EMA 20"
                  value={price(h1?.fast, state.symbol)}
                />
                <MetricCard
                  label="EMA 50"
                  value={price(h1?.slow, state.symbol)}
                />
                <MetricCard label="RSI 14" value={number(h1?.rsi)} />
                <MetricCard
                  label="ATR 14"
                  value={price(h1?.atr, state.symbol)}
                />
                <MetricCard
                  label={
                    <Term term="Volatility" en={en}>
                      Volatility
                    </Term>
                  }
                  value={marketTerm(h1?.volatility, en)}
                />
                <MetricCard
                  label={tr(en, "Sesi pasar", "Market session")}
                  value={
                    inspection?.session
                      ? tr(en, "Aktif", "Open")
                      : state.connected
                        ? tr(en, "Tutup", "Closed")
                        : "—"
                  }
                />
                <MetricCard
                  label={tr(en, "Kesegaran harga", "Price freshness")}
                  value={
                    fresh ? tr(en, "Terkini", "Fresh") : tr(en, "Lama", "Stale")
                  }
                  sub={localTime(market.at)}
                />
              </div>
              <h3>
                {tr(
                  en,
                  "Ringkasan tren multi-kerangka waktu",
                  "Multi-timeframe trend summary",
                )}
              </h3>
              <div className="tf-grid">
                {frames.map((f) => {
                  const v = views.find((x) => x.key === f);
                  const t = trendLabel(v?.direction, en);
                  return (
                    <div key={f} className={"tf-cell tone-" + t.tone}>
                      <strong>{f}</strong>
                      <StatusBadge tone={t.tone}>{t.text}</StatusBadge>
                      {v && (
                        <small className="muted">RSI {number(v.rsi, 1)}</small>
                      )}
                    </div>
                  );
                })}
              </div>
              {!analysis && (
                <p className="muted small">
                  {tr(
                    en,
                    "Ringkasan multi-kerangka waktu memerlukan analisis valid.",
                    "The multi-timeframe summary needs a valid analysis.",
                  )}
                </p>
              )}
            </>
          )}
        </Section>

        <Section
          title={tr(en, "Posisi aktif", "Active positions")}
          subtitle={tr(
            en,
            "Posisi broker dan simulasi dibedakan.",
            "Broker and simulated positions are distinguished.",
          )}
          action={
            <button
              type="button"
              onClick={() => onNavigate("trading", "positions")}
            >
              {tr(en, "Lihat semua", "View all")}
            </button>
          }
        >
          {!state.connected && !position ? (
            <EmptyState
              title={tr(
                en,
                "Informasi posisi belum tersedia.",
                "Position information is not available yet.",
              )}
              detail={tr(
                en,
                "Koneksi MT5 belum terverifikasi.",
                "The MT5 connection is not verified.",
              )}
            />
          ) : (
            <>
              {demo && Number.isFinite(demo.positions) && (
                <>
                  <h3>{tr(en, "Akun MT5 demo", "MT5 demo account")}</h3>
                  {demo.positions === 0 ? (
                    <p>
                      {tr(
                        en,
                        "Tidak ada posisi aktif.",
                        "No active positions.",
                      )}
                    </p>
                  ) : (
                    <div className="position-card">
                      <div className="badge-line">
                        <StatusBadge tone="info">{state.symbol}</StatusBadge>
                        <StatusBadge
                          tone={
                            demo.side > 0
                              ? "success"
                              : demo.side < 0
                                ? "danger"
                                : "neutral"
                          }
                        >
                          {demo.side > 0 ? "BUY" : demo.side < 0 ? "SELL" : "—"}
                        </StatusBadge>
                        <span className="muted small">
                          {tr(
                            en,
                            "Sumber: posisi akun broker",
                            "Source: broker account position",
                          )}
                        </span>
                      </div>
                      <dl className="kv">
                        <div>
                          <dt>{tr(en, "Ukuran lot", "Lot size")}</dt>
                          <dd>{number(demo.volume, 2)}</dd>
                        </div>
                        <div>
                          <dt>{tr(en, "Harga masuk", "Entry price")}</dt>
                          <dd>{price(demo.entry, state.symbol)}</dd>
                        </div>
                        <div>
                          <dt>{tr(en, "Harga saat ini", "Current price")}</dt>
                          <dd>
                            {price(
                              demo.side > 0
                                ? market?.bid
                                : demo.side < 0
                                  ? market?.ask
                                  : undefined,
                              state.symbol,
                            )}
                          </dd>
                        </div>
                        <div>
                          <dt>SL</dt>
                          <dd>{price(demo.stop, state.symbol)}</dd>
                        </div>
                        <div>
                          <dt>TP</dt>
                          <dd>{price(demo.target, state.symbol)}</dd>
                        </div>
                        <div>
                          <dt>{tr(en, "Usia posisi", "Position age")}</dt>
                          <dd>{tr(en, "Belum tersedia", "Unavailable")}</dd>
                        </div>
                        <div>
                          <dt>
                            {tr(
                              en,
                              "Verifikasi proteksi",
                              "Protection verification",
                            )}
                          </dt>
                          <dd>
                            {demo.stop > 0 && demo.target > 0
                              ? tr(
                                  en,
                                  "SL dan TP terpasang",
                                  "SL and TP attached",
                                )
                              : tr(en, "Belum terverifikasi", "Not verified")}
                          </dd>
                        </div>
                      </dl>
                      <p className="muted small">
                        {tr(
                          en,
                          "Laba/rugi mengambang tersedia di ringkasan akun.",
                          "Floating P/L is shown in the account summary.",
                        )}
                      </p>
                    </div>
                  )}
                </>
              )}
              <div className="divider" />
              <h3>
                {tr(en, "Simulasi paper internal", "Internal paper simulation")}
              </h3>
              {position ? (
                <div className="position-card">
                  <div className="badge-line">
                    <StatusBadge tone="neutral">
                      {tr(en, "Posisi paper", "Paper position")}
                    </StatusBadge>
                    <StatusBadge
                      tone={(position.side ?? 0) > 0 ? "success" : "danger"}
                    >
                      {(position.side ?? 0) > 0
                        ? "BUY"
                        : position.side === -1
                          ? "SELL"
                          : "—"}
                    </StatusBadge>
                  </div>
                  <dl className="kv">
                    <div>
                      <dt>{tr(en, "Ukuran lot", "Lot size")}</dt>
                      <dd>{number(position.volume, 2)}</dd>
                    </div>
                    <div>
                      <dt>{tr(en, "Harga masuk", "Entry price")}</dt>
                      <dd>{price(position.entry, state.symbol)}</dd>
                    </div>
                    <div>
                      <dt>SL</dt>
                      <dd>{price(position.stop, state.symbol)}</dd>
                    </div>
                    <div>
                      <dt>TP</dt>
                      <dd>{price(position.target, state.symbol)}</dd>
                    </div>
                  </dl>
                </div>
              ) : (
                !state.connected && (
                  <p className="muted">
                    {tr(
                      en,
                      "Status posisi paper tidak dapat diverifikasi tanpa koneksi.",
                      "Paper position status cannot be verified without a connection.",
                    )}
                  </p>
                )
              )}
              {state.connected && !position && (
                <p>
                  {tr(en, "Tidak ada posisi aktif.", "No active positions.")}
                </p>
              )}
            </>
          )}
        </Section>
      </div>

      <div className="dash-grid">
        <Section
          title={tr(en, "Ringkasan risiko", "Risk summary")}
          subtitle={tr(
            en,
            "Batas risiko tidak berubah dari pengaturan.",
            "Risk limits are unchanged from configuration.",
          )}
        >
          <div className="progress-list">
            {loss === null ? (
              <p>
                {tr(
                  en,
                  "Kerugian harian paper belum tersedia",
                  "Paper daily loss unavailable",
                )}
              </p>
            ) : (
              <ProgressCard
                label={tr(en, "Kerugian harian paper", "Paper daily loss")}
                value={loss}
                max={risk.day}
                text={pct(loss) + " / " + risk.day + "%"}
                tone={loss >= risk.day ? "danger" : "info"}
              />
            )}
            {drawdown === null ? (
              <p>
                {tr(
                  en,
                  "Drawdown paper belum tersedia",
                  "Paper drawdown unavailable",
                )}
              </p>
            ) : (
              <ProgressCard
                label="Drawdown · paper"
                value={drawdown}
                max={risk.draw}
                text={pct(drawdown) + " / " + risk.draw + "%"}
                tone={drawdown >= risk.draw ? "danger" : "info"}
              />
            )}
          </div>
          <dl className="kv">
            <div>
              <dt>{tr(en, "Risiko per transaksi", "Risk per trade")}</dt>
              <dd>{risk.trade}%</dd>
            </div>
            <div>
              <dt>{tr(en, "Kerugian mingguan maks.", "Max weekly loss")}</dt>
              <dd>{risk.week}%</dd>
            </div>
            <div>
              <dt>{tr(en, "Drawdown maksimum", "Max drawdown")}</dt>
              <dd>{risk.draw}%</dd>
            </div>
            <div>
              <dt>{tr(en, "Posisi terbuka maks.", "Max open positions")}</dt>
              <dd>{risk.max}</dd>
            </div>
            <div>
              <dt>{tr(en, "Kerugian beruntun", "Consecutive losses")}</dt>
              <dd>
                {paper?.streak ?? "—"} / {risk.streak}
              </dd>
            </div>
            <div>
              <dt>{tr(en, "Status mesin risiko", "Risk engine status")}</dt>
              <dd>
                {state.control === "stopped"
                  ? tr(en, "Dihentikan darurat", "Emergency stopped")
                  : tr(en, "Aktif", "Active")}
              </dd>
            </div>
            <div>
              <dt>{tr(en, "Eksposur saat ini", "Current exposure")}</dt>
              <dd>
                {demo && Number.isFinite(demo.positions)
                  ? demo.positions + tr(en, " posisi", " positions")
                  : tr(en, "Belum tersedia", "Unavailable")}
              </dd>
            </div>
          </dl>
          <h3>{tr(en, "Pembatasan trading", "Trading restrictions")}</h3>
          {restrictions.length ? (
            <ul className="bullets">
              {restrictions.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          ) : (
            <p className="muted">
              {tr(
                en,
                "Tidak ada pembatasan tambahan.",
                "No additional restrictions.",
              )}
            </p>
          )}
        </Section>

        <Section
          title={tr(en, "Aktivitas terbaru", "Recent activity")}
          subtitle={tr(
            en,
            "Kejadian penting dalam urutan terbaru.",
            "Important events in latest order.",
          )}
          action={
            <button
              type="button"
              onClick={() => onNavigate("reports", "activity")}
            >
              {tr(en, "Riwayat lengkap", "Full history")}
            </button>
          }
        >
          {events.length === 0 ? (
            <EmptyState
              title={tr(en, "Belum ada aktivitas.", "No activity yet.")}
            />
          ) : (
            <ul className="timeline">
              {events.map((e) => (
                <li key={e.id}>
                  <span className={"dot tone-" + e.tone} aria-hidden="true" />
                  <div>
                    <strong>{e.text}</strong>
                    <small className="muted">{localTime(e.at)}</small>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {!simple && (
            <TechnicalDetails
              label={tr(
                en,
                "Lihat detail teknis aktivitas",
                "View activity technical details",
              )}
              en={en}
              data={state.events.slice(0, 15)}
            />
          )}
        </Section>
      </div>
    </div>
  );
}

export function eventText(
  e: { at: number; kind: string; body: { message?: string; action?: string } },
  en: boolean,
) {
  return describeEvent({ id: 0, at: e.at, kind: e.kind, body: e.body }, en)
    .text;
}
