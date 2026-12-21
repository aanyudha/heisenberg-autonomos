import React, { useEffect, useState } from "react";
import type { backtestStatus } from "../src/backtest.js";
import { tr, number, localTime } from "./utils.js";

type Result = ReturnType<typeof backtestStatus>["result"];

// Report card of the last strategy A backtest. Information only: it never
// holds, pauses or changes the demo.
export function BacktestCard({ en }: { en: boolean }) {
  const t = (id: string, eng: string) => tr(en, id, eng);
  const [r, setResult] = useState<Result | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const load = () =>
      fetch("/api/backtest/status")
        .then((x) => (x.ok ? x.json() : Promise.reject(new Error())))
        .then((x: { result: Result }) => live && setResult(x.result))
        .catch(() => {});
    void load();
    const timer = setInterval(load, 60000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);
  if (r === undefined) return null;
  const link = (
    <a href="#/reports/backtesting">
      {r
        ? t("Lihat rincian", "See details")
        : t("Jalankan backtest", "Run the backtest")}
    </a>
  );
  if (!r)
    return (
      <div className="run-report">
        <small>
          {t("Rapor backtest strategi A", "Strategy A backtest report")}
        </small>
        <p>
          {t("Belum ada hasil.", "No result yet.")} {link}
        </p>
      </div>
    );
  const s = r.summary,
    weak = s.pf !== null && s.pf < 1;
  return (
    <div className="run-report" data-weak={weak}>
      <small>
        {t("Rapor backtest strategi A", "Strategy A backtest report")} ·{" "}
        {localTime(r.created)}
      </small>
      <div className="run-rows">
        {(
          [
            ["Profit factor", number(s.pf, 2)],
            ["Win rate", number(s.winRate, 1) + "%"],
            [
              t("Transaksi per minggu", "Trades per week"),
              number(s.perWeek, 1),
            ],
            [
              t("Penurunan maksimum", "Max drawdown"),
              number(s.maxDDpct, 1) + "%",
            ],
          ] as const
        ).map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <b>{v}</b>
          </div>
        ))}
      </div>
      {weak && (
        <p className="run-warn" role="note">
          {t(
            "Profit factor di bawah 1: di data masa lalu strategi ini rugi setelah biaya.",
            "Profit factor below 1: on past data this strategy lost money after costs.",
          )}
        </p>
      )}
      <p className="muted small">
        {t(
          "Hanya informasi. Tidak menghentikan atau mengubah demo.",
          "Information only. It does not stop or change the demo.",
        )}{" "}
        {link}
      </p>
    </div>
  );
}
