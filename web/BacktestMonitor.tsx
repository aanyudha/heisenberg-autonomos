import React, { useCallback, useEffect, useRef, useState } from "react";
import type { backtestStatus } from "../src/backtest.js";
import {
  Section,
  StatusBadge,
  MetricCard,
  EmptyState,
  DataTable,
} from "./ui.js";
import { tr, fixed, localTime, clockTime } from "./utils.js";

// Runs and shows the strategy A backtest, which has its own process.
type View = ReturnType<typeof backtestStatus>;
type Stats = NonNullable<View["result"]>["summary"];
const n = (v: number | null | undefined, d = 2) =>
  v === null || v === undefined ? "—" : fixed(v === 0 ? 0 : v, d);
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function BacktestMonitor({ en }: { en: boolean }) {
  const t = (id: string, eng: string) => tr(en, id, eng);
  const [view, setView] = useState<View | null>(null);
  const [failed, setFailed] = useState(false);
  const [starting, setStarting] = useState(false);
  const [refused, setRefused] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const alive = useRef(true);
  const poll = useCallback(async () => {
    window.clearTimeout(timer.current);
    let next = 3000;
    try {
      const res = await fetch("/api/backtest/status");
      if (!res.ok) throw Error();
      const body = (await res.json()) as View;
      if (body.status?.state === "running") next = 500;
      if (!alive.current) return;
      setView(body);
      setFailed(false);
    } catch {
      if (!alive.current) return;
      setFailed(true);
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void poll(), next);
  }, []);
  useEffect(() => {
    alive.current = true;
    void poll();
    return () => {
      alive.current = false;
      window.clearTimeout(timer.current);
    };
  }, [poll]);
  async function start() {
    setStarting(true);
    setRefused(false);
    try {
      const res = await fetch("/api/backtest/run", { method: "POST" });
      if (!res.ok && res.status !== 409) throw Error();
    } catch {
      setRefused(true);
    }
    await poll();
    setStarting(false);
  }
  const s = view?.status,
    r = view?.result;
  const busy = starting || s?.state === "running";
  const stages = {
    load: t("Membaca data histori", "Reading history"),
    main: t(
      "Memutar ulang pasar jam demi jam",
      "Replaying the market hour by hour",
    ),
    compare: t("Menghitung pembanding", "Computing comparisons"),
    done: t("Selesai", "Done"),
  };
  const row = (label: string, x: Stats) => [
    label,
    x.trades,
    n(x.winRate, 1) + "%",
    n(x.pf),
    n(x.avgR),
    n(x.totalR, 1),
    n(x.maxDDR, 1),
  ];
  const heads = [
    "",
    t("Transaksi", "Trades"),
    "Win rate",
    "PF",
    t("Rata-rata R", "Average R"),
    "Total R",
    t("Penurunan maks (R)", "Max drawdown (R)"),
  ];
  const blockers: Record<string, string> = {
    trend: t("Tren H1 belum jelas", "No clear H1 trend"),
    timing: t("M15 tidak searah H1", "M15 disagrees with H1"),
    rsiH1: "RSI H1",
    rsiM15: "RSI M15",
    fresh: t("Harga sudah jenuh", "Price exhausted"),
    room: t("Ruang ke TP kurang", "Not enough room to TP"),
    entry: t("Masuk posisi", "Entered"),
    "limit:cooldown": t("Jeda setelah rugi", "Pause after a loss"),
    "limit:reward": t("R/R di bawah 2", "R/R below 2"),
  };
  const badge = !s
    ? (["neutral", t("Belum pernah dijalankan", "Never run")] as const)
    : s.state === "running"
      ? (["info", t("Sedang berjalan", "Running")] as const)
      : s.state === "done"
        ? (["success", t("Selesai", "Finished")] as const)
        : (["danger", t("Gagal", "Failed")] as const);
  return (
    <Section
      title={t("Backtest strategi A (tren)", "Strategy A backtest (trend)")}
      subtitle={t(
        "Memakai aturan yang sama dengan demo di data masa lalu. Hanya baca, tidak ada order.",
        "Uses the demo's own rules on past data. Read-only, no orders.",
      )}
      action={<StatusBadge tone={badge[0]}>{badge[1]}</StatusBadge>}
      className="backtest-monitor"
    >
      {failed && (
        <p className="warn">
          {t("Status backtest tidak terbaca.", "Backtest status unavailable.")}
        </p>
      )}
      {s && s.state !== "done" && (
        <div className="backtest-live" role="status">
          {s.state === "error" ? (
            <p className="warn">
              {s.error === "INTERRUPTED"
                ? t(
                    "Proses berhenti sebelum selesai. Tekan tombol untuk mengulang.",
                    "The process stopped early. Press the button to run it again.",
                  )
                : s.error === "NO_HISTORY"
                  ? t(
                      "Data histori belum ada. Unduh dulu di Mermaid Logic, Data & Indikator.",
                      "No price history yet. Download it first in Mermaid Logic, Data & Indicators.",
                    )
                  : s.error}
            </p>
          ) : (
            <p>
              <b>{Math.floor(s.progress * 100)}%</b> · {stages[s.stage]}
              {s.at ? " · " + day(s.at) : ""}
            </p>
          )}
          <progress max={1} value={s.progress} aria-label={stages[s.stage]} />
          {s.live && (
            <p>
              {t("Sejauh ini", "So far")}: {s.live.trades}{" "}
              {t("transaksi", "trades")} · PF {n(s.live.pf)} · win rate{" "}
              {n(s.live.winRate, 1)}% · {n(s.live.totalR, 1)} R
            </p>
          )}
        </div>
      )}
      <div className="inline-actions">
        <button
          type="button"
          className="primary"
          disabled={busy}
          onClick={() => void start()}
        >
          {busy
            ? t("Backtest sedang berjalan…", "Backtest running…")
            : r
              ? t("Jalankan ulang backtest", "Run the backtest again")
              : t("Jalankan backtest", "Run the backtest")}
        </button>
        <span className="muted small">
          {t(
            "Aman dijalankan saat demo aktif. Selesai dalam beberapa detik.",
            "Safe while the demo is running. Takes a few seconds.",
          )}
        </span>
      </div>
      {refused && (
        <p className="warn">
          {t(
            "Backtest gagal dimulai. Coba lagi.",
            "The backtest did not start. Try again.",
          )}
        </p>
      )}
      {!r ? (
        s?.state === "running" ? null : (
          <EmptyState
            title={t("Belum ada hasil backtest", "No backtest result yet")}
            detail={t(
              "Tekan tombol di atas. Kemajuan dan hasilnya muncul di sini.",
              "Press the button above. Progress and results appear here.",
            )}
          />
        )
      ) : (
        <>
          <p>
            {t("Hasil terakhir", "Latest result")} · {localTime(r.created)} ·{" "}
            {day(r.from)} – {day(r.to)} ({n(r.weeks, 0)} {t("minggu", "weeks")})
          </p>
          <div className="metric-grid">
            <MetricCard
              label="Profit factor"
              value={n(r.summary.pf)}
              sub={t("di atas 1 berarti untung", "above 1 means profit")}
            />
            <MetricCard
              label={t("Transaksi", "Trades")}
              value={String(r.summary.trades)}
              sub={n(r.summary.perWeek, 1) + t(" per minggu", " per week")}
            />
            <MetricCard
              label="Win rate"
              value={n(r.summary.winRate, 1) + "%"}
              sub={
                t("SL rata-rata ", "average SL ") +
                n(r.average.sl, 1) +
                " / TP " +
                n(r.average.tp, 1) +
                " pip"
              }
            />
            <MetricCard
              label={t("Rata-rata per transaksi", "Average per trade")}
              value={n(r.summary.avgR) + " R"}
              sub={
                r.random
                  ? t("arah acak ", "random side ") + n(r.random.avgR) + " R"
                  : undefined
              }
            />
            <MetricCard
              label={t("Penurunan maksimum", "Max drawdown")}
              value={n(r.summary.maxDDpct, 1) + "%"}
              sub={
                t("rugi beruntun terpanjang ", "longest losing streak ") +
                r.summary.worstStreak
              }
            />
          </div>
          {r.interval && (
            <p>
              {t(
                `Rentang wajar 95% untuk PF: ${n(r.interval.pf[0])} sampai ${n(r.interval.pf[1])}. `,
                `95% plausible range for PF: ${n(r.interval.pf[0])} to ${n(r.interval.pf[1])}. `,
              )}
              {r.interval.avgR[0] <= 0 && r.interval.avgR[1] >= 0
                ? t(
                    "Data belum bisa membedakan strategi ini dari kebetulan.",
                    "The data cannot yet tell this strategy from chance.",
                  )
                : ""}
            </p>
          )}
          <DataTable
            caption={t("Per periode", "By period")}
            headers={heads}
            rows={r.periods.map((x) => row(day(x.from) + " – " + day(x.to), x))}
          />
          <DataTable
            caption={t("Perbandingan", "Comparisons")}
            headers={heads}
            rows={[
              row(t("Aturan sekarang", "Current rules"), r.summary),
              row("BUY", r.sides.buy),
              row("SELL", r.sides.sell),
              row(
                t("Tanpa syarat ruang ke TP", "Without the room rule"),
                r.variants.noRoom,
              ),
              row("Spread 0.2 pip", r.variants.spread02),
              row("Spread 1.0 pip", r.variants.spread10),
              ...(r.news
                ? [
                    row(
                      t(
                        `Tanpa entri ±${r.news.minutes} menit berita besar`,
                        `No entries ±${r.news.minutes} min of big news`,
                      ),
                      r.news.high,
                    ),
                    row(
                      t(
                        "Tanpa entri di berita besar dan sedang",
                        "No entries near big or medium news",
                      ),
                      r.news.all,
                    ),
                  ]
                : []),
            ]}
          />
          {r.news && (
            <div data-part="news">
              <p>
                <b>{t("Uji filter berita: ", "News filter test: ")}</b>
                {t(
                  `ada ${r.news.releases} jadwal berita besar di periode ini. PF ${n(r.summary.pf)} tanpa filter dan ${n(r.news.high.pf)} dengan filter. Dari semua sinyal yang dinilai satu per satu, ${r.news.near.signals} muncul dekat berita besar (PF ${n(r.news.near.pf)}) dan ${r.news.far.signals} tidak (PF ${n(r.news.far.pf)}).`,
                  `there were ${r.news.releases} big scheduled releases in this period. PF ${n(r.summary.pf)} without the filter and ${n(r.news.high.pf)} with it. Judging every signal one by one, ${r.news.near.signals} came near big news (PF ${n(r.news.near.pf)}) and ${r.news.far.signals} did not (PF ${n(r.news.far.pf)}).`,
                )}
              </p>
              <p className="muted small">
                {t(
                  "Filter berita tidak dipasang di demo. Spread saat berita tidak tercatat di histori, jadi pelebaran spread belum ikut dihitung.",
                  "The demo has no news filter. Spreads during news were not recorded, so wider spreads are not included here.",
                )}
              </p>
            </div>
          )}
          {r.m5From && (
            <p className="muted small">
              {t(
                `Sebelum ${day(r.m5From)} SL dan TP dinilai dengan candle M15, sesudahnya M5.`,
                `Before ${day(r.m5From)} SL and TP are judged on M15 candles, after that on M5.`,
              )}
            </p>
          )}
          <DataTable
            caption={t(
              `Apa yang menahan entri (${r.decisions} pemeriksaan per jam)`,
              `What held entries back (${r.decisions} hourly checks)`,
            )}
            headers={[
              t("Alasan pertama", "First reason"),
              t("Jumlah", "Count"),
              "%",
            ]}
            rows={Object.entries(r.funnel)
              .sort((a, b) => b[1] - a[1])
              .map(([k, v]) => [
                blockers[k] ?? k,
                v,
                n((100 * v) / r.decisions, 1),
              ])}
          />
          {r.limits.halted && (
            <p className="warn">
              {t(
                `Dengan batas demo, strategi akan berhenti pada ${day(r.limits.halted.at)} setelah ${r.limits.trades} transaksi (${r.limits.halted.why === "streak" ? "3 rugi beruntun" : "batas rugi"}).`,
                `With the demo limits the strategy would have stopped on ${day(r.limits.halted.at)} after ${r.limits.trades} trades (${r.limits.halted.why === "streak" ? "3 losses in a row" : "loss limit"}).`,
              )}
            </p>
          )}
          <details>
            <summary>
              {t("Transaksi terakhir", "Latest trades")} (
              {Math.min(30, r.trades.length)})
            </summary>
            <DataTable
              headers={[
                t("Waktu", "Time"),
                t("Arah", "Side"),
                "Entry",
                "SL",
                "TP",
                t("Hasil", "Exit"),
                "Pip",
                "R",
              ]}
              rows={r.trades
                .slice(-30)
                .reverse()
                .map((x) => [
                  day(x.at) + " " + clockTime(x.at),
                  x.side === 1 ? "BUY" : "SELL",
                  n(x.entry, 5),
                  n(x.stop, 5),
                  n(x.target, 5),
                  x.exit,
                  n(x.pips, 1),
                  n(x.r),
                ])}
            />
          </details>
          <p className="muted small">
            {t(
              `Biaya dihitung: spread ${r.costs.spread}, slippage ${r.costs.slippage}, latensi ${r.costs.latency} pip, dan swap. Hasil masa lalu tidak menjamin hasil berikutnya.`,
              `Costs included: spread ${r.costs.spread}, slippage ${r.costs.slippage}, latency ${r.costs.latency} pips, and swap. Past results do not guarantee future results.`,
            )}
          </p>
        </>
      )}
    </Section>
  );
}
