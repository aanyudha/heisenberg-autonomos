import { marketTerm, analysisText, translateStatus } from "../utils.js";
import { Autonomy } from "../Autonomy.js";
import React from "react";
import type { AppState } from "../types.js";
import { Workspace } from "../Workspace.js";
import {
  MetricCard,
  Section,
  StatusBadge,
  EmptyState,
  InfoTip,
  TechnicalDetails,
  DataTable,
} from "../ui.js";
import { Term } from "./Dashboard.js";
import {
  localTime,
  money,
  number,
  price,
  significantEvents,
  tr,
  trendLabel,
  utcTime,
} from "../utils.js";

function Positions({ state, en }: { state: AppState; en: boolean }) {
  const demo = state.connected ? state.demo : null;
  // A position opened by hand is reported under separate keys; the app only
  // reads it and never manages it.
  const manual = !!demo && !demo.owned && Number.isFinite(demo.manualSide);
  const field = (k: string) =>
    Number(demo?.[manual ? "manual" + k[0]!.toUpperCase() + k.slice(1) : k]);
  const pos = demo
    ? {
        side: field("side"),
        volume: field("volume"),
        entry: field("entry"),
        stop: field("stop"),
        target: field("target"),
        opened: field("opened"),
      }
    : null;
  const paper = state.paper;
  const position = paper?.position;
  const monitor = state.workspace.monitor as {
    floating?: number;
    risk?: number;
    multiple?: number;
    valid?: boolean;
    policy?: string;
    alternatives?: Record<string, unknown>;
  } | null;
  return (
    <div className="stack">
      <Section
        title={tr(en, "Posisi akun MT5 demo", "MT5 demo account positions")}
        subtitle={tr(
          en,
          "Sumber: posisi akun broker. Bukan posisi simulasi.",
          "Source: broker account positions. Not simulated positions.",
        )}
      >
        {!state.connected ? (
          <EmptyState
            title={tr(
              en,
              "Informasi posisi belum tersedia.",
              "Position information is not available yet.",
            )}
            detail={tr(
              en,
              "Hubungkan MT5 untuk membaca posisi broker.",
              "Connect MT5 to read broker positions.",
            )}
          />
        ) : !demo || !Number.isFinite(demo.positions) ? (
          <EmptyState
            title={tr(
              en,
              "Informasi posisi belum tersedia.",
              "Position information is not available yet.",
            )}
          />
        ) : demo.positions === 0 ? (
          <EmptyState
            title={tr(en, "Tidak ada posisi aktif.", "No active positions.")}
          />
        ) : (
          <div className="position-card">
            <div className="badge-line">
              <StatusBadge tone="info">{state.symbol}</StatusBadge>
              <StatusBadge
                tone={
                  pos!.side > 0
                    ? "success"
                    : pos!.side < 0
                      ? "danger"
                      : "neutral"
                }
              >
                {pos!.side > 0 ? "BUY" : pos!.side < 0 ? "SELL" : "—"}
              </StatusBadge>
              <span className="muted small">
                {tr(
                  en,
                  "Sumber: akun MT5 demo (broker)",
                  "Source: MT5 demo account (broker)",
                )}
              </span>
            </div>
            <dl className="kv">
              <div>
                <dt>{tr(en, "Ukuran lot", "Lot size")}</dt>
                <dd>{number(pos!.volume, 2)}</dd>
              </div>
              <div>
                <dt>{tr(en, "Harga masuk", "Entry price")}</dt>
                <dd>{price(pos!.entry, state.symbol)}</dd>
              </div>
              <div>
                <dt>{tr(en, "Harga saat ini", "Current price")}</dt>
                <dd>
                  {price(
                    pos!.side > 0
                      ? state.market?.bid
                      : pos!.side < 0
                        ? state.market?.ask
                        : undefined,
                    state.symbol,
                  )}
                </dd>
              </div>
              <div>
                <dt>SL</dt>
                <dd>{price(pos!.stop, state.symbol)}</dd>
              </div>
              <div>
                <dt>TP</dt>
                <dd>{price(pos!.target, state.symbol)}</dd>
              </div>
              <div>
                <dt>{tr(en, "Laba/rugi mengambang", "Floating P/L")}</dt>
                <dd>{money(demo.floating)}</dd>
              </div>
              <div>
                <dt>{tr(en, "Usia posisi", "Position age")}</dt>
                <dd>
                  {Number.isFinite(pos!.opened) && pos!.opened > 0
                    ? number((Date.now() - pos!.opened) / 60000, 0) +
                      tr(en, " menit", " min")
                    : tr(en, "Belum tersedia", "Unavailable")}
                </dd>
              </div>
              <div>
                <dt>
                  {tr(en, "Verifikasi proteksi", "Protection verification")}
                </dt>
                <dd>
                  {pos!.stop > 0 && pos!.target > 0
                    ? tr(en, "SL dan TP terpasang", "SL and TP attached")
                    : tr(en, "Belum terverifikasi", "Not verified")}
                </dd>
              </div>
              <div>
                <dt>{tr(en, "Sumber posisi", "Position source")}</dt>
                <dd>
                  {manual
                    ? tr(
                        en,
                        "Dibuka manual oleh Anda. Aplikasi hanya membaca, tidak mengelola posisi ini.",
                        "Opened manually by you. The app only reads it and does not manage it.",
                      )
                    : tr(en, "Akun broker", "Broker account")}
                </dd>
              </div>
            </dl>
            {monitor && state.mode === "demo" && (
              <TechnicalDetails
                label={tr(
                  en,
                  "Lihat detail teknis monitor",
                  "View monitor technical details",
                )}
                en={en}
                data={monitor}
              />
            )}
          </div>
        )}
      </Section>
      <Section
        title={tr(
          en,
          "Posisi simulasi paper internal",
          "Internal paper simulation position",
        )}
        subtitle={tr(
          en,
          "Sumber: mesin paper lokal. Bukan akun broker.",
          "Source: local paper engine. Not a broker account.",
        )}
      >
        {!paper ? (
          <EmptyState
            title={tr(
              en,
              "Informasi posisi paper belum tersedia.",
              "Paper position unavailable.",
            )}
          />
        ) : !position ? (
          <EmptyState
            title={tr(en, "Tidak ada posisi aktif.", "No active positions.")}
            detail={tr(
              en,
              "Tidak ada posisi paper yang terbuka.",
              "No paper position is open.",
            )}
          />
        ) : (
          <>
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
              <span className="muted small">
                {tr(
                  en,
                  "Sumber: aplikasi (simulasi)",
                  "Source: application (simulation)",
                )}
              </span>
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
              <div>
                <dt>{tr(en, "Umur posisi", "Position age")}</dt>
                <dd>
                  {position.opened
                    ? tr(en, "Sejak ", "Since ") + localTime(position.opened)
                    : "—"}
                </dd>
              </div>
              <div>
                <dt>{tr(en, "Risiko saat ini", "Current risk")}</dt>
                <dd>
                  {state.mode !== "demo" && monitor?.risk !== undefined
                    ? money(monitor.risk)
                    : "—"}
                </dd>
              </div>
              <div>
                <dt>{tr(en, "Laba/rugi mengambang", "Floating P/L")}</dt>
                <dd>
                  {state.mode !== "demo" && monitor?.floating !== undefined
                    ? money(monitor.floating)
                    : "—"}
                </dd>
              </div>
              <div>
                <dt>{tr(en, "Kebijakan proteksi", "Protection policy")}</dt>
                <dd>
                  {state.mode === "demo" ? "—" : (monitor?.policy ?? "—")}
                </dd>
              </div>
            </dl>
          </>
        )}
      </Section>
    </div>
  );
}

export function TradingPage({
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
  const inspection = state.workspace.inspection;
  const analysis = state.workspace.analysis;
  const market = state.market;
  const views = analysis?.views ?? [];
  const frames = ["D1", "H4", "H1", "M30", "M15", "M5"];
  const h1 = views.find((v) => v.key === "H1") ?? views[0];
  const fresh =
    state.connected &&
    !!market &&
    inspection?.clock?.status === "CURRENT" &&
    Date.now() - market.at >= -1000 &&
    Date.now() - market.at <= 10000;

  if (["autonomous", "execution", "risk", "test"].includes(sub))
    return (
      <div className="page">
        <Autonomy state={state} en={en} act={act} tab={sub} />
      </div>
    );
  if (sub === "chart")
    return (
      <div className="page">
        <Section
          title={tr(en, "Grafik & Indikator", "Charts & Indicators")}
          subtitle={tr(
            en,
            "Candlestick dengan EMA 20 (biru), EMA 50 (oranye), RSI 14 (30/70) dan ATR 14.",
            "Candlesticks with EMA 20 (blue), EMA 50 (orange), RSI 14 (30/70) and ATR 14.",
          )}
        >
          <div className="legend">
            <span>
              <i className="swatch ema20" /> EMA 20 · {tr(en, "biru", "blue")}
            </span>
            <span>
              <i className="swatch ema50" /> EMA 50 ·{" "}
              {tr(en, "oranye", "orange")}
            </span>
            <span>
              <i className="swatch rsi" /> RSI 14 · 30 / 70
            </span>
            <span>
              <i className="swatch atr" /> ATR 14
            </span>
          </div>
          <p className="muted small">
            {tr(
              en,
              "Grafik bersumber dari analisis deterministik atau contoh sintetis yang dipilih sendiri. Data broker terkini ditandai terpisah.",
              "Charts come from deterministic analysis or a self-selected synthetic example. Current broker data is labeled separately.",
            )}
          </p>
          <Workspace w={state.workspace} en={en} connected={state.connected} />
        </Section>
      </div>
    );

  if (sub === "market")
    return (
      <div className="page">
        <div className="page-head">
          <div>
            <h1>{tr(en, "Ringkasan Pasar", "Market Overview")}</h1>
            <p className="muted">
              {state.symbol} ·{" "}
              {fresh
                ? tr(en, "data broker terverifikasi", "verified broker data")
                : tr(en, "menunggu data terkini", "waiting for current data")}
            </p>
          </div>
          <a className="button-link" href="#/trading/chart">
            {tr(en, "Buka grafik", "Open chart")}
          </a>
        </div>
        {!market ? (
          <EmptyState
            title={tr(en, "Belum ada harga pasar.", "No market prices yet.")}
            detail={tr(
              en,
              "Hubungkan MT5 dengan akun demo untuk melihat ringkasan pasar.",
              "Connect MT5 with a demo account to see the market overview.",
            )}
          />
        ) : (
          <>
            <Section
              title={tr(
                en,
                "Harga dan kesegaran data",
                "Prices and data freshness",
              )}
              subtitle={
                fresh
                  ? tr(
                      en,
                      "Data terkini dari broker.",
                      "Fresh data from the broker.",
                    )
                  : tr(
                      en,
                      "Data historis atau belum diperbarui.",
                      "Historical or stale data.",
                    )
              }
            >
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
                  label={tr(en, "Waktu tick", "Tick timestamp")}
                  value={utcTime(market.at)}
                  sub={localTime(market.at)}
                />
                <MetricCard
                  label={tr(
                    en,
                    "Status penutupan candle",
                    "Candle closure status",
                  )}
                  value={tr(en, "Tertutup", "Closed")}
                  sub={tr(
                    en,
                    "Analisis memakai candle tertutup",
                    "Analysis uses closed candles",
                  )}
                />
                <MetricCard
                  label={tr(en, "Sumber data", "Data source")}
                  value={tr(en, "MT5 (akun demo)", "MT5 (demo account)")}
                />
                <MetricCard
                  label={tr(en, "Kesegaran data", "Data freshness")}
                  value={
                    fresh
                      ? tr(en, "Terkini", "Fresh")
                      : tr(en, "Historis / lama", "Historical / stale")
                  }
                />
                <MetricCard
                  label={tr(en, "Tren saat ini", "Current trend")}
                  value={trendLabel(h1?.direction, en).text}
                />
              </div>
            </Section>
            <Section
              title={tr(
                en,
                "Tren multi-kerangka waktu",
                "Multi-timeframe trend",
              )}
            >
              <div className="tf-grid">
                {frames.map((f) => {
                  const v = views.find((x) => x.key === f);
                  const t = trendLabel(v?.direction, en);
                  return (
                    <div key={f} className={"tf-cell tone-" + t.tone}>
                      <strong>{f}</strong>
                      <StatusBadge tone={t.tone}>
                        {v ? t.text : tr(en, "Belum tersedia", "Unavailable")}
                      </StatusBadge>
                      {v && (
                        <small className="muted">
                          EMA20 {price(v.fast, state.symbol)} · EMA50{" "}
                          {price(v.slow, state.symbol)} · RSI {number(v.rsi, 1)}{" "}
                          · ATR {price(v.atr, state.symbol)}
                        </small>
                      )}
                    </div>
                  );
                })}
              </div>
            </Section>
            {simple && (
              <p className="muted small">
                {tr(
                  en,
                  "Aktifkan mode Lanjutan untuk bukti numerik tambahan.",
                  "Turn on Advanced mode for more numerical evidence.",
                )}
              </p>
            )}
          </>
        )}
      </div>
    );

  if (sub === "analysis")
    return (
      <div className="page">
        <Section
          title={tr(en, "Analisis Pasar", "Market Analysis")}
          subtitle={tr(
            en,
            "Analisis deterministik dari candle tertutup.",
            "Deterministic analysis from closed candles.",
          )}
        >
          {!state.connected && (
            <EmptyState
              title={tr(
                en,
                "Menunggu data MT5 terverifikasi.",
                "Waiting for verified MT5 data.",
              )}
              detail={tr(
                en,
                "Analisis dan entri diblokir sampai koneksi valid.",
                "Analysis and entries are blocked until the connection is valid.",
              )}
            />
          )}
          {analysis ? (
            <>
              <div className="badge-line">
                <StatusBadge tone="info">
                  {tr(en, "Deterministik", "Deterministic")}
                </StatusBadge>
                <span className="muted small">
                  {localTime(analysis.analysis.at)} ·{" "}
                  {utcTime(analysis.analysis.at)}
                </span>
              </div>
              <pre className="readable">
                {analysisText(analysis.analysis, en)}
              </pre>
              {analysis.conflicts.length > 0 && (
                <p className="warn">
                  {tr(en, "Konflik: ", "Conflicts: ") +
                    analysis.conflicts.join(", ")}
                </p>
              )}
              {views.length > 0 && (
                <DataTable
                  headers={[
                    tr(en, "Kerangka", "Frame"),
                    tr(en, "Tren", "Trend"),
                    "EMA 20",
                    "EMA 50",
                    "RSI 14",
                    "ATR 14",
                    tr(en, "Momentum", "Momentum"),
                    tr(en, "Volatilitas", "Volatility"),
                  ]}
                  rows={views.map((v) => {
                    const t = trendLabel(v.direction, en);
                    return [
                      v.key,
                      <StatusBadge key="t" tone={t.tone}>
                        {t.text}
                      </StatusBadge>,
                      price(v.fast, state.symbol),
                      price(v.slow, state.symbol),
                      number(v.rsi),
                      price(v.atr, state.symbol),
                      marketTerm(v.momentum, en),
                      marketTerm(v.volatility, en),
                    ];
                  })}
                />
              )}
              {!simple && (
                <TechnicalDetails
                  label={tr(
                    en,
                    "Lihat detail teknis",
                    "View technical details",
                  )}
                  en={en}
                  data={analysis.analysis}
                />
              )}
            </>
          ) : (
            state.connected && (
              <EmptyState
                title={tr(
                  en,
                  "Belum ada analisis pasar.",
                  "No market analysis yet.",
                )}
                detail={tr(
                  en,
                  "Analisis berjalan setelah data valid tersedia.",
                  "Analysis runs when valid data is available.",
                )}
              />
            )
          )}
        </Section>
      </div>
    );

  if (sub === "plan") {
    const plan = analysis?.plan;
    const proposal = analysis?.validation.proposal;
    const approved = !!analysis?.validation.approved && !!proposal;
    return (
      <div className="page">
        <Section
          title={tr(en, "Rencana Trading", "Trading Plan")}
          subtitle={tr(
            en,
            "Usulan dari analisis yang ada. Angka tidak pernah dikarang.",
            "Proposal from existing analysis. Numbers are never fabricated.",
          )}
        >
          {!analysis || !plan ? (
            <EmptyState
              title={tr(
                en,
                "Belum ada rencana trading.",
                "No trading plan yet.",
              )}
              detail={tr(
                en,
                "Rencana dibuat setelah analisis pasar valid tersedia.",
                "A plan appears after valid market analysis is available.",
              )}
            />
          ) : (
            <>
              <div className="badge-line">
                <StatusBadge
                  tone={
                    plan.action === "WAIT"
                      ? "warning"
                      : approved
                        ? "success"
                        : "info"
                  }
                >
                  {plan.action}
                </StatusBadge>
                <StatusBadge tone={approved ? "success" : "warning"}>
                  {approved
                    ? tr(
                        en,
                        "Disetujui risiko (usulan)",
                        "Risk approved (proposal)",
                      )
                    : tr(en, "Diblokir: ", "Blocked: ") +
                      translateStatus(analysis.validation.reason, en)}
                </StatusBadge>
              </div>
              {plan.order && proposal ? (
                <div className="metric-grid">
                  <MetricCard
                    label={tr(en, "Arah", "Direction")}
                    value={plan.side > 0 ? "BUY" : "SELL"}
                  />
                  <MetricCard
                    label={tr(en, "Harga masuk", "Entry price")}
                    value={price(plan.order.entry, state.symbol)}
                  />
                  <MetricCard
                    label={
                      <Term term="SL" en={en}>
                        Stop Loss
                      </Term>
                    }
                    value={price(plan.order.stop, state.symbol)}
                  />
                  <MetricCard
                    label={
                      <Term term="TP" en={en}>
                        Take Profit
                      </Term>
                    }
                    value={price(plan.order.target, state.symbol)}
                  />
                  <MetricCard
                    label={tr(en, "Volume usulan", "Proposed volume")}
                    value={number(proposal.volume, 2) + " lot"}
                  />
                  <MetricCard
                    label={tr(en, "Perkiraan rugi", "Estimated loss")}
                    value={money(proposal.estimatedRisk)}
                  />
                  <MetricCard
                    label={tr(en, "Perkiraan laba", "Estimated reward")}
                    value={money(proposal.estimatedReward)}
                  />
                  <MetricCard
                    label={
                      <Term term="Risk/reward" en={en}>
                        Risk/reward
                      </Term>
                    }
                    value={number(proposal.ratio, 2) + " : 1"}
                  />
                  <MetricCard
                    label={tr(en, "Margin diperlukan", "Required margin")}
                    value={money(proposal.margin)}
                  />
                </div>
              ) : (
                <EmptyState
                  title={tr(
                    en,
                    "Rencana belum berisi angka eksekusi.",
                    "The plan contains no execution numbers yet.",
                  )}
                  detail={
                    plan.action === "WAIT"
                      ? tr(
                          en,
                          "Arah belum memenuhi syarat. Sistem menunggu konfirmasi.",
                          "Direction is not eligible yet. The system waits for confirmation.",
                        )
                      : tr(
                          en,
                          "Tidak ada order yang lolos validasi.",
                          "No order passed validation.",
                        )
                  }
                />
              )}
              <h3>{tr(en, "Bukti pendukung", "Supporting evidence")}</h3>
              <ul className="bullets">
                {"supporting" in plan &&
                Array.isArray(plan.supporting) &&
                plan.supporting.length ? (
                  (plan.supporting as string[]).map((x) => <li key={x}>{x}</li>)
                ) : (
                  <li>
                    {tr(
                      en,
                      "Belum ada bukti pendukung terperinci.",
                      "No detailed supporting evidence yet.",
                    )}
                  </li>
                )}
              </ul>
              <h3>{tr(en, "Kondisi pembatalan", "Invalidation conditions")}</h3>
              <p>{marketTerm(plan.invalidation, en)}</p>
              <h3>
                {tr(en, "Hasil validasi risiko", "Risk validation result")}
              </h3>
              <p>
                {analysis.validation.approved
                  ? tr(
                      en,
                      "Usulan memenuhi batas risiko yang dikonfigurasi.",
                      "The proposal meets the configured risk limits.",
                    )
                  : tr(
                      en,
                      "Ditolak oleh mesin risiko. Alasan: ",
                      "Rejected by the risk engine. Reason: ",
                    ) + translateStatus(analysis.validation.reason, en)}
              </p>
              {!simple && (
                <TechnicalDetails
                  label={tr(
                    en,
                    "Lihat detail teknis",
                    "View technical details",
                  )}
                  en={en}
                  data={{ plan, validation: analysis.validation }}
                />
              )}
            </>
          )}
        </Section>
      </div>
    );
  }

  if (sub === "positions")
    return (
      <div className="page">
        <Positions state={state} en={en} />
      </div>
    );

  if (sub === "pending")
    return (
      <div className="page">
        <Section
          title={tr(en, "Pending Order", "Pending Orders")}
          subtitle={tr(
            en,
            "Order tertunda pada akun broker dan simulasi.",
            "Pending orders on the broker and simulation accounts.",
          )}
        >
          {!state.connected ? (
            <EmptyState
              title={tr(
                en,
                "Informasi pending order belum tersedia.",
                "Pending order information is not available yet.",
              )}
              detail={tr(
                en,
                "Koneksi MT5 belum terverifikasi.",
                "MT5 connection is not verified.",
              )}
            />
          ) : state.demo && Number.isFinite(state.demo.pending) ? (
            state.demo.pending === 0 ? (
              <EmptyState
                title={tr(en, "Tidak ada pending order.", "No pending orders.")}
              />
            ) : (
              <div className="banner banner-warning">
                <strong>
                  {state.demo.pending}{" "}
                  {tr(
                    en,
                    "pending order terdeteksi di akun MT5.",
                    "pending order(s) detected on the MT5 account.",
                  )}
                </strong>
                <p>
                  {tr(
                    en,
                    "Rincian per order tidak tersedia dari bukti saat ini. Periksa terminal MT5.",
                    "Per-order details are not available from current evidence. Check the MT5 terminal.",
                  )}
                </p>
              </div>
            )
          ) : (
            <EmptyState
              title={tr(
                en,
                "Informasi pending order belum tersedia.",
                "Pending order information is not available yet.",
              )}
            />
          )}
          <p className="muted small">
            {tr(
              en,
              "Aplikasi tidak membuat pending order otomatis dalam mode observer.",
              "The application does not create pending orders automatically in observer mode.",
            )}
          </p>
        </Section>
      </div>
    );

  // paper
  const paper = state.paper;
  const events = significantEvents(
    state.events.filter((e) => ["open", "close", "decision"].includes(e.kind)),
    en,
    20,
  );
  return (
    <div className="page">
      <div className="stack">
        <Section
          title={tr(en, "Simulasi Trading", "Paper Trading")}
          subtitle={tr(
            en,
            "Akun paper internal. Bukan akun broker dan tidak memakai uang nyata.",
            "Internal paper account. Not a broker account and no real money.",
          )}
        >
          {!paper ? (
            <EmptyState
              title={tr(
                en,
                "Informasi akun paper belum tersedia.",
                "Paper account information is not available.",
              )}
            />
          ) : (
            <div className="metric-grid">
              <MetricCard
                label={
                  <Term term="Balance" en={en}>
                    Balance
                  </Term>
                }
                value={money(paper.balance)}
              />
              <MetricCard
                label={
                  <Term term="Equity" en={en}>
                    Equity
                  </Term>
                }
                value={money(paper.equity)}
              />
              <MetricCard
                label={tr(en, "Puncak ekuitas", "Equity peak")}
                value={money(paper.peak)}
              />
              <MetricCard
                label={tr(en, "Laba/rugi mengambang", "Floating P/L")}
                value={money(
                  paper.equity !== undefined && paper.balance !== undefined
                    ? paper.equity - paper.balance
                    : null,
                )}
              />
            </div>
          )}
          <div className="inline-actions">
            <button
              type="button"
              onClick={() => void act("close")}
              disabled={!state.connected || !paper?.position}
            >
              {tr(en, "Tutup posisi kertas", "Close paper position")}
            </button>
          </div>
          {!simple && (
            <TechnicalDetails
              label={tr(en, "Lihat detail teknis", "View technical details")}
              en={en}
              data={paper}
            />
          )}
        </Section>
        <Section title={tr(en, "Riwayat simulasi", "Simulation history")}>
          {events.length === 0 ? (
            <EmptyState
              title={tr(
                en,
                "Belum ada aktivitas simulasi.",
                "No simulation activity yet.",
              )}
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
        </Section>
      </div>
    </div>
  );
}

export function TradingGlossary({ en }: { en: boolean }) {
  const terms = [
    "BUY",
    "SELL",
    "WAIT",
    "SL",
    "TP",
    "Lot",
    "Pip",
    "Spread",
    "Balance",
    "Equity",
    "Margin",
    "Free margin",
    "Drawdown",
    "Risk/reward",
    "Floating profit/loss",
    "Realized profit/loss",
    "Bullish",
    "Bearish",
    "Sideways",
    "EMA",
    "RSI",
    "ATR",
    "Volatility",
  ];
  return (
    <Section
      title={tr(en, "Istilah trading", "Trading terms")}
      subtitle={tr(
        en,
        "Ketuk ikon informasi untuk penjelasan singkat.",
        "Tap the information icon for a short explanation.",
      )}
    >
      <div className="glossary">
        {terms.map((term) => (
          <span key={term} className="glossary-item">
            <Term term={term} en={en} />
            <InfoTip
              label={term}
              text={tr(
                en,
                "Istilah umum dalam analisis pasar.",
                "Common term in market analysis.",
              )}
              en={en}
            />
          </span>
        ))}
      </div>
    </Section>
  );
}
