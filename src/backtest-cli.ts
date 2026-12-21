import { backtest } from "./backtest.js";
let shown = -1;
const r = backtest((p) => {
  const pct = Math.floor(p.progress * 100);
  if (pct === shown) return;
  shown = pct;
  process.stdout.write(
    `\r${String(pct).padStart(3)}%  ${p.at ? new Date(p.at).toISOString().slice(0, 10) : "membaca data"}  trade ${p.live?.trades ?? 0}  PF ${p.live?.pf ?? "-"}   `,
  );
});
console.log("\n");
console.log(
  "Periode",
  new Date(r.from).toISOString().slice(0, 10),
  "-",
  new Date(r.to).toISOString().slice(0, 10),
  `(${r.weeks} minggu)`,
);
console.table({ hasil: r.summary });
console.table(
  r.periods.map(({ from, trades, winRate, pf, totalR }) => ({
    mulai: new Date(from).toISOString().slice(0, 10),
    trades,
    winRate,
    pf,
    totalR,
  })),
);
console.log("Rincian: dasbor, menu Laporan > Backtesting");
