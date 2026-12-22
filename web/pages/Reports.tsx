import { fixed, translateStatus } from "../utils.js";
import { BacktestMonitor } from "../BacktestMonitor.js";
import { NewsPanel } from "../NewsPanel.js";
import { TradeReview } from "../TradeReview.js";
import React, { useEffect, useMemo, useState } from "react";
import type { AppState, ReportSummary } from "../types.js";
import {
  MetricCard,
  Section,
  StatusBadge,
  EmptyState,
  DataTable,
  TechnicalDetails,
} from "../ui.js";
import {
  describeEvent,
  downloadCsv,
  localTime,
  money,
  pct,
  toCsv,
  tr,
  utcTime,
} from "../utils.js";

type Period = "today" | "yesterday" | "7d" | "30d" | "month" | "custom" | "all";

function periodRange(period: Period, from: string, to: string) {
  const now = new Date();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  if (period === "today") return [start.getTime(), end.getTime()] as const;
  if (period === "yesterday") {
    start.setDate(start.getDate() - 1);
    end.setDate(end.getDate() - 1);
    return [start.getTime(), end.getTime()] as const;
  }
  if (period === "7d") {
    start.setDate(start.getDate() - 6);
    return [start.getTime(), end.getTime()] as const;
  }
  if (period === "30d") {
    start.setDate(start.getDate() - 29);
    return [start.getTime(), end.getTime()] as const;
  }
  if (period === "month") {
    start.setDate(1);
    return [start.getTime(), end.getTime()] as const;
  }
  if (period === "custom") {
    const a = from ? new Date(from + "T00:00:00").getTime() : 0;
    const b = to ? new Date(to + "T23:59:59.999").getTime() : end.getTime();
    return [
      Number.isFinite(a) ? a : 0,
      Number.isFinite(b) ? b : end.getTime(),
    ] as const;
  }
  return [0, end.getTime()] as const;
}

function useReport(
  period: Period,
  from: string,
  to: string,
  channel: string,
  symbol: string,
  lastClose?: number,
) {
  const [report, setReport] = useState<ReportSummary | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const range = useMemo(
    () => periodRange(period, from, to),
    [period, from, to],
  );
  useEffect(() => {
    let live = true;
    setLoading(true);
    setReport(null);
    setError("");
    const q = new URLSearchParams({
      from: String(range[0]),
      to: String(range[1]),
      channel,
      ...(symbol ? { symbol } : {}),
    });
    fetch("/api/reports?" + q.toString())
      .then((r) =>
        r.ok ? r.json() : Promise.reject(new Error(String(r.status))),
      )
      .then((x) => {
        if (live) {
          setReport(x as ReportSummary);
          setLoading(false);
        }
      })
      .catch(() => {
        if (live) {
          setError(
            tr(
              false,
              "Laporan belum dapat dimuat.",
              "Report could not be loaded.",
            ),
          );
          setLoading(false);
        }
      });
    return () => {
      live = false;
    };
  }, [range, channel, symbol, lastClose]);
  return { report, error, loading };
}

export function ReportsPage({
  state,
  sub,
  en,
  simple,
  act,
}: {
  state: AppState;
  sub: string;
  en: boolean;
  simple: boolean;
  act: (action: string, value?: string) => Promise<void>;
}) {
  const [period, setPeriod] = useState<Period>("30d");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [channel, setChannel] = useState("paper");
  const [symbol, setSymbol] = useState("");
  const { report, error, loading } = useReport(
    period,
    from,
    to,
    channel,
    symbol,
    state.events.find((e) => e.kind === "close" || e.kind === "demo-close")?.id,
  );
  const m = report?.metrics;
  const localError = error
    ? tr(en, "Laporan belum dapat dimuat.", "Report could not be loaded.")
    : "";

  const filters = (
    <div className="filters">
      <label>
        {tr(en, "Periode", "Period")}
        <select
          value={period}
          onChange={(e) => setPeriod(e.target.value as Period)}
        >
          <option value="today">{tr(en, "Hari ini", "Today")}</option>
          <option value="yesterday">{tr(en, "Kemarin", "Yesterday")}</option>
          <option value="7d">{tr(en, "7 hari terakhir", "Last 7 days")}</option>
          <option value="30d">
            {tr(en, "30 hari terakhir", "Last 30 days")}
          </option>
          <option value="month">{tr(en, "Bulan ini", "This month")}</option>
          <option value="custom">
            {tr(en, "Rentang tanggal", "Custom dates")}
          </option>
          <option value="all">{tr(en, "Semua", "All")}</option>
        </select>
      </label>
      {period === "custom" && (
        <>
          <label>
            {tr(en, "Dari", "From")}
            <input
              type="date"
              value={from}
              max={to || undefined}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label>
            {tr(en, "Sampai", "To")}
            <input
              type="date"
              value={to}
              min={from || undefined}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
        </>
      )}
      <label>
        {tr(en, "Sumber data", "Data source")}
        <select value={channel} onChange={(e) => setChannel(e.target.value)}>
          <option value="paper">
            {tr(en, "Paper internal", "Internal paper")}
          </option>
          <option value="demo">{tr(en, "Demo broker", "Broker demo")}</option>
          <option value="all">{tr(en, "Semua kanal", "All channels")}</option>
        </select>
      </label>
      <label>
        {tr(en, "Simbol", "Symbol")}
        <select value={symbol} onChange={(e) => setSymbol(e.target.value)}>
          <option value="">{tr(en, "Semua", "All")}</option>
          <option value={state.symbol}>{state.symbol}</option>
        </select>
      </label>
    </div>
  );

  if (sub === "backtesting") {
    // Newest run of each source only: repeated runs of one snapshot are equal.
    const events = state.events
      .filter((e) => e.kind === "experiment")
      .filter(
        (e, i, all) =>
          all.findIndex((x) => x.body.source === e.body.source) === i,
      );
    return (
      <div className="page">
        <BacktestMonitor en={en} />
        <NewsPanel en={en} />
        <Section
          title={tr(
            en,
            "Tes lama: 4 rumus sederhana di M5",
            "Older test: 4 simple M5 formulas",
          )}
          subtitle={tr(
            en,
            "Bukan strategi yang dipakai demo. Hanya memakai sekitar 2 hari candle M5 terakhir dan modal simulasi 10.000 USD, jadi angkanya tidak bisa dibandingkan dengan backtest di atas.",
            "Not the strategy the demo uses. It covers only about the last 2 days of M5 candles with 10,000 USD of simulated capital, so its figures cannot be compared with the backtest above.",
          )}
        >
          <div className="inline-actions">
            <button type="button" onClick={() => void act("backtest")}>
              {tr(en, "Jalankan tes lama M5", "Run the older M5 test")}
            </button>
            <button type="button" onClick={() => void act("synthetic")}>
              {tr(en, "Simulasi sintetis", "Synthetic replay")}
            </button>
          </div>
          <StatusBadge tone="warning">
            {tr(
              en,
              "Tes berbeda · bukan strategi demo",
              "Different test · not the demo strategy",
            )}
          </StatusBadge>
          {events.length === 0 ? (
            <EmptyState
              title={tr(
                en,
                "Belum ada hasil backtesting.",
                "No backtesting results yet.",
              )}
              detail={tr(
                en,
                "Jalankan salah satu simulasi di atas.",
                "Run one of the simulations above.",
              )}
            />
          ) : (
            events.map((event) => {
              const test = event.body.test;
              return (
                <article key={event.id}>
                  <h3>
                    {event.body.source === "synthetic"
                      ? tr(en, "Data buatan", "Synthetic data")
                      : tr(en, "Candle M5 terakhir", "Latest M5 candles")}{" "}
                    · {localTime(event.at)}
                  </h3>
                  <p>
                    {tr(en, "Hasil periode uji", "Test period results")} ·{" "}
                    {tr(en, "Kandidat", "Challenger")}{" "}
                    {String(event.body.challenger ?? "—")}
                  </p>
                  {Array.isArray(test) && (
                    <DataTable
                      headers={[
                        tr(en, "Strategi", "Strategy"),
                        tr(en, "Transaksi", "Trades"),
                        tr(en, "Bersih", "Net"),
                        "Win rate",
                        "Drawdown",
                      ]}
                      rows={test.map((row) => [
                        row.strategy,
                        row.n,
                        row.n ? money(row.net) : "—",
                        row.winRate == null ? "—" : pct(100 * row.winRate),
                        row.n ? money(row.drawdown) : "—",
                      ])}
                    />
                  )}
                </article>
              );
            })
          )}
          {!simple && (
            <TechnicalDetails
              label={tr(
                en,
                "Hasil eksperimen teknis",
                "Technical experiment results",
              )}
              en={en}
              data={{
                stats: state.stats,
                events: state.events
                  .filter((e) => e.kind === "experiment")
                  .slice(0, 4),
              }}
            />
          )}
        </Section>
      </div>
    );
  }

  if (sub === "activity") {
    const rows = state.events.slice(0, 200).map((e) => ({
      e,
      d: describeEvent(e, en),
    }));
    return (
      <div className="page">
        <Section
          title={tr(en, "Aktivitas Sistem", "System Activity")}
          subtitle={tr(
            en,
            "Catatan kejadian lokal dalam urutan terbaru.",
            "Local event log in latest order.",
          )}
        >
          {rows.length === 0 ? (
            <EmptyState
              title={tr(en, "Belum ada aktivitas.", "No activity yet.")}
            />
          ) : (
            <DataTable
              headers={[
                tr(en, "Waktu", "Time"),
                tr(en, "Modul", "Module"),
                tr(en, "Kejadian", "Event"),
              ]}
              rows={rows.map(({ e, d }) => [localTime(e.at), e.kind, d.text])}
            />
          )}
          {!simple && <TechnicalDetails en={en} data={state.events} />}
        </Section>
      </div>
    );
  }

  if (sub === "export") {
    const exportTrades = () => {
      if (!report) return;
      const csv = toCsv(
        [
          tr(en, "Waktu", "Time"),
          tr(en, "Simbol", "Symbol"),
          tr(en, "Kanal", "Channel"),
          tr(en, "Strategi", "Strategy"),
          tr(en, "Laba/rugi bersih", "Net P/L"),
          tr(en, "Alasan", "Reason"),
        ],
        report.trades.map((t) => [
          new Date(t.at).toISOString(),
          t.symbol,
          t.channel,
          t.strategy,
          t.pnl,
          t.reason,
        ]),
      );
      downloadCsv("heisenberg-transactions.csv", csv);
    };
    const exportPerformance = () => {
      if (!report || !m) return;
      const csv = toCsv(
        [tr(en, "Metrik", "Metric"), tr(en, "Nilai", "Value")],
        Object.entries(m).map(([k, v]) => [k, v === null ? "" : v]),
      );
      downloadCsv("heisenberg-performance.csv", csv);
    };
    const exportJournal = () => {
      if (!report) return;
      const csv = toCsv(
        [
          tr(en, "Waktu", "Time"),
          tr(en, "Simbol", "Symbol"),
          tr(en, "Aksi", "Action"),
          tr(en, "Pesan", "Message"),
        ],
        report.decisions.map((d) => [
          new Date(d.at).toISOString(),
          String((d.body as { symbol?: string }).symbol ?? "—"),
          String((d.body as { action?: string }).action ?? ""),
          String((d.body as { message?: string }).message ?? ""),
        ]),
      );
      downloadCsv("heisenberg-decision-journal.csv", csv);
    };
    return (
      <div className="page">
        <Section
          title={tr(en, "Export Laporan", "Export Report")}
          subtitle={tr(
            en,
            "Ekspor CSV dari data yang tersedia. Rumus berbahaya dinetralkan dan rahasia tidak disertakan.",
            "CSV export from available data. Formula injection is neutralized and secrets are excluded.",
          )}
        >
          {filters}
          {localError && <p role="alert">{localError}</p>}
          <div className="inline-actions">
            <button
              type="button"
              disabled={!report || !report.trades.length}
              onClick={exportTrades}
            >
              {tr(en, "Export transaksi CSV", "Export transactions CSV")}
            </button>
            <button
              type="button"
              disabled={!report || !m}
              onClick={exportPerformance}
            >
              {tr(en, "Export performa CSV", "Export performance CSV")}
            </button>
            <button
              type="button"
              disabled={!report || !report.decisions.length}
              onClick={exportJournal}
            >
              {tr(en, "Export jurnal CSV", "Export journal CSV")}
            </button>
          </div>
          <p className="muted small">
            {tr(
              en,
              "Berkas laporan juga dapat dibuat di server melalui Pengaturan → Backup & Restore.",
              "Report files can also be generated on the server via Settings → Backup & Restore.",
            )}
          </p>
          {!report && (
            <EmptyState
              title={tr(
                en,
                "Data laporan belum tersedia.",
                "Report data is not available yet.",
              )}
            />
          )}
        </Section>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{tr(en, "Laporan", "Reports")}</h1>
          <p className="muted">
            {tr(
              en,
              "Statistik hanya dari data yang tersedia. Nilai kosong tidak diubah menjadi nol.",
              "Statistics only from available data. Missing values are not turned into zero.",
            )}
          </p>
        </div>
      </div>
      {sub !== "journal" && filters}
      {loading && (
        <p className="muted" role="status">
          {tr(en, "Memuat laporan...", "Loading report...")}
        </p>
      )}
      {localError && (
        <p className="warn" role="alert">
          {localError}
        </p>
      )}
      {report && m && (
        <>
          {sub === "performance" && (
            <>
              <Section
                title={tr(en, "Ringkasan Performa", "Performance Summary")}
                subtitle={
                  tr(en, "Kanal: ", "Channel: ") +
                  report.filters.channel +
                  " · " +
                  tr(
                    en,
                    "simulasi paper bukan hasil broker",
                    "paper simulation is not broker results",
                  )
                }
              >
                {m.totalTrades === 0 ? (
                  <EmptyState
                    title={tr(
                      en,
                      "Belum ada transaksi tertutup pada periode ini.",
                      "No closed trades in this period.",
                    )}
                    detail={tr(
                      en,
                      "Metrik lain ditandai tidak tersedia, bukan nol.",
                      "Other metrics are marked unavailable, not zero.",
                    )}
                  />
                ) : (
                  <div className="metric-grid">
                    <MetricCard
                      label={tr(
                        en,
                        "Total transaksi tertutup",
                        "Total closed trades",
                      )}
                      value={m.totalTrades}
                    />
                    <MetricCard
                      label={tr(en, "Menang", "Winning trades")}
                      value={m.winningTrades}
                      tone="success"
                    />
                    <MetricCard
                      label={tr(en, "Kalah", "Losing trades")}
                      value={m.losingTrades}
                      tone="danger"
                    />
                    <MetricCard
                      label={tr(en, "Impas", "Break-even trades")}
                      value={m.breakEvenTrades}
                    />
                    <MetricCard
                      label={tr(en, "Win rate", "Win rate")}
                      value={m.winRate === null ? "—" : pct(m.winRate)}
                    />
                    <MetricCard
                      label={tr(en, "Laba kotor", "Gross profit")}
                      value={
                        m.grossProfit === null ? "—" : money(m.grossProfit)
                      }
                    />
                    <MetricCard
                      label={tr(en, "Rugi kotor", "Gross loss")}
                      value={m.grossLoss === null ? "—" : money(m.grossLoss)}
                    />
                    <MetricCard
                      label={tr(en, "Laba bersih", "Net profit")}
                      value={m.netProfit === null ? "—" : money(m.netProfit)}
                      tone={
                        m.netProfit !== null && m.netProfit >= 0
                          ? "success"
                          : "danger"
                      }
                    />
                    <MetricCard
                      label={tr(en, "Rata-rata laba", "Average profit")}
                      value={
                        m.averageProfit === null ? "—" : money(m.averageProfit)
                      }
                    />
                    <MetricCard
                      label={tr(en, "Rata-rata rugi", "Average loss")}
                      value={
                        m.averageLoss === null ? "—" : money(m.averageLoss)
                      }
                    />
                    <MetricCard
                      label={tr(en, "Drawdown maksimum", "Maximum drawdown")}
                      value={
                        m.maxDrawdown === null ? "—" : money(m.maxDrawdown)
                      }
                    />
                    <MetricCard
                      label={tr(en, "Profit factor", "Profit factor")}
                      value={
                        m.profitFactor === null ? "—" : fixed(m.profitFactor, 2)
                      }
                      sub={
                        m.profitFactor === null
                          ? tr(en, "Tidak ada rugi kotor", "No gross loss")
                          : undefined
                      }
                    />
                    <MetricCard
                      label={tr(en, "Ekspektasi", "Expectancy")}
                      value={m.expectancy === null ? "—" : money(m.expectancy)}
                    />
                    <MetricCard
                      label={tr(en, "Menang beruntun", "Consecutive wins")}
                      value={
                        m.consecutiveWins === null ? "—" : m.consecutiveWins
                      }
                    />
                    <MetricCard
                      label={tr(en, "Kalah beruntun", "Consecutive losses")}
                      value={
                        m.consecutiveLosses === null ? "—" : m.consecutiveLosses
                      }
                    />
                    <MetricCard
                      label={tr(
                        en,
                        "Total biaya transaksi",
                        "Total transaction costs",
                      )}
                      value={m.totalCosts === null ? "—" : money(m.totalCosts)}
                      sub={
                        m.totalCosts === null
                          ? tr(en, "Biaya tidak tercatat", "Costs not recorded")
                          : undefined
                      }
                    />
                  </div>
                )}
                <p className="muted small">
                  {tr(
                    en,
                    "Setoran dan penarikan tidak dihitung sebagai laba trading. Data historis, sintetis, dan bayangan terpisah.",
                    "Deposits and withdrawals are not counted as trading profit. Historical, synthetic and shadow data are separate.",
                  )}
                </p>
              </Section>
              {!simple && (
                <TechnicalDetails
                  label={tr(
                    en,
                    "Lihat metrik teknis",
                    "View technical metrics",
                  )}
                  en={en}
                  data={m}
                />
              )}
            </>
          )}
          {sub === "transactions" && (
            <Section
              title={tr(en, "Riwayat Transaksi", "Transaction History")}
              subtitle={tr(
                en,
                "Transaksi tertutup pada kanal terpilih.",
                "Closed transactions in the selected channel.",
              )}
            >
              {report.trades.length === 0 ? (
                <EmptyState
                  title={tr(en, "Belum ada transaksi.", "No transactions yet.")}
                />
              ) : (
                <DataTable
                  headers={[
                    tr(en, "Waktu lokal", "Local time"),
                    tr(en, "Simbol", "Symbol"),
                    tr(en, "Kanal", "Channel"),
                    tr(en, "Strategi", "Strategy"),
                    tr(en, "Laba/rugi", "Net P/L"),
                    tr(en, "Alasan", "Reason"),
                  ]}
                  rows={report.trades.map((t) => [
                    localTime(t.at),
                    t.symbol,
                    t.channel === "paper"
                      ? tr(en, "Paper", "Paper")
                      : tr(en, "Demo broker", "Broker demo"),
                    t.strategy,
                    <span
                      key="p"
                      className={t.pnl >= 0 ? "value-pos" : "value-neg"}
                    >
                      {money(t.pnl)}
                    </span>,
                    translateStatus(t.reason, en),
                  ])}
                />
              )}
              <p className="muted small">
                {tr(
                  en,
                  "Waktu ditampilkan dalam zona waktu lokal browser; bukti UTC tersimpan di jurnal.",
                  "Times are shown in the browser local timezone; UTC evidence stays in the journal.",
                )}
              </p>
            </Section>
          )}
          {sub === "transactions" && <TradeReview en={en} />}
          {sub === "calendar" && (
            <Section
              title={tr(en, "Kalender Profit & Loss", "Profit & Loss Calendar")}
              subtitle={tr(
                en,
                "Laba/rugi terealisasi per hari (UTC).",
                "Realized profit/loss per day (UTC).",
              )}
            >
              {Object.keys(report.daily).length === 0 ? (
                <EmptyState
                  title={tr(
                    en,
                    "Belum ada hari dengan transaksi tertutup.",
                    "No days with closed trades yet.",
                  )}
                />
              ) : (
                <div className="calendar">
                  {Object.entries(report.daily)
                    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
                    .map(([day, v]) => (
                      <div
                        key={day}
                        className={
                          "calendar-day " +
                          (v.pnl >= 0 ? "value-pos" : "value-neg")
                        }
                      >
                        <strong>{day}</strong>
                        <span>{money(v.pnl)}</span>
                        <small className="muted">
                          {v.trades} {tr(en, "transaksi", "trades")}
                        </small>
                      </div>
                    ))}
                </div>
              )}
            </Section>
          )}
          {sub === "strategies" && (
            <Section
              title={tr(en, "Statistik Strategi", "Strategy Statistics")}
              subtitle={tr(
                en,
                "Dikelompokkan dari transaksi tertutup yang tercatat.",
                "Grouped from recorded closed trades.",
              )}
            >
              {Object.keys(report.byStrategy).length === 0 ? (
                <EmptyState
                  title={tr(
                    en,
                    "Belum ada statistik strategi.",
                    "No strategy statistics yet.",
                  )}
                />
              ) : (
                <DataTable
                  headers={[
                    tr(en, "Strategi", "Strategy"),
                    tr(en, "Transaksi", "Trades"),
                    tr(en, "Menang", "Wins"),
                    tr(en, "Laba bersih", "Net profit"),
                    tr(en, "Win rate", "Win rate"),
                  ]}
                  rows={Object.entries(report.byStrategy).map(([name, v]) => [
                    name,
                    v.trades,
                    v.wins,
                    money(v.net),
                    v.trades ? pct((v.wins * 100) / v.trades) : "—",
                  ])}
                />
              )}
            </Section>
          )}
        </>
      )}
      {sub === "journal" && (
        <DecisionJournal state={state} en={en} simple={simple} />
      )}
    </div>
  );
}

function DecisionJournal({
  state,
  en,
  simple,
}: {
  state: AppState;
  en: boolean;
  simple: boolean;
}) {
  const rows = [...state.events]
    .filter((e) =>
      [
        "decision",
        "market-analysis",
        "close",
        "demo-close",
        "control",
        "alert",
        "failure",
        "mermaid-shadow",
      ].includes(e.kind),
    )
    .slice(0, 120);
  return (
    <Section
      title={tr(en, "Jurnal Keputusan", "Decision Journal")}
      subtitle={tr(
        en,
        "Setiap keputusan dan kejadian penting dalam bentuk yang mudah dibaca.",
        "Every decision and important event in readable form.",
      )}
    >
      {rows.length === 0 ? (
        <EmptyState
          title={tr(
            en,
            "Belum ada catatan keputusan.",
            "No decision records yet.",
          )}
        />
      ) : (
        <ol className="journal">
          {rows.map((e) => {
            const d = describeEvent(e, en);
            const body = e.body as Record<string, unknown>;
            const action =
              typeof body.action === "string" ? body.action : undefined;
            const isDecision = e.kind === "decision";
            return (
              <li key={e.id} className="journal-item">
                <div className="journal-head">
                  <time dateTime={new Date(e.at).toISOString()}>
                    {localTime(e.at)}
                  </time>
                  <StatusBadge tone={d.tone}>{e.kind}</StatusBadge>
                  {action && (
                    <StatusBadge
                      tone={action === "REJECT_TRADE" ? "danger" : "info"}
                    >
                      {action}
                    </StatusBadge>
                  )}
                </div>
                <strong>{d.text}</strong>
                {isDecision && (
                  <p className="muted small">
                    {tr(
                      en,
                      "Sumber: keputusan deterministik",
                      "Source: deterministic decision",
                    )}
                    {typeof body.reason === "string" && body.reason
                      ? " · " + translateStatus(body.reason, en)
                      : ""}
                    {typeof body.bid === "number" &&
                    typeof body.ask === "number"
                      ? " · Bid " +
                        fixed(Number(body.bid), 5) +
                        " / Ask " +
                        fixed(Number(body.ask), 5)
                      : ""}
                  </p>
                )}
                <details className="tech">
                  <summary>
                    {tr(en, "Lihat detail teknis", "View technical details")}
                  </summary>
                  <pre>{JSON.stringify(e.body, null, 2)}</pre>
                </details>
                <span className="sr-only">{utcTime(e.at)}</span>
                {simple && (
                  <span className="sr-only">
                    {tr(en, "Mode sederhana", "Simple mode")}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </Section>
  );
}
