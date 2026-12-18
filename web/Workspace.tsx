import {
  marketTerm,
  analysisText,
  translateStatus,
  friendlyError,
  localTime,
  fixed,
} from "./utils.js";
import React, { useState } from "react";
import type { Review } from "../src/workflow.js";
import type { Frame } from "../src/analysis.js";
export type WorkspaceState = {
  historical?: string;
  historicalRange?: { from: number; to: number } | null;
  analysis: Review | null;
  inspection: (Partial<Review["inspection"]> & { reason?: string }) | null;
  recovered?: { reason: string; recoveredAt: number } | null;
  failure: {
    kind: string;
    reason: string;
    message: string;
    hint: string;
    at: number;
  } | null;
  workflow: {
    next?: number;
    stage: string;
    action: string;
    trace: string[];
  } | null;
  template: Review["template"];
  native: boolean;
  post: unknown;
  vision: { message: string } | null;
  monitor: unknown;
};
function json(label: string, value: unknown) {
  return (
    <details>
      <summary>{label}</summary>
      {value === null || value === undefined ? (
        <p className="muted">Belum ada data · No data yet</p>
      ) : (
        <pre>{JSON.stringify(value, null, 2)}</pre>
      )}
    </details>
  );
}
function Chart({ v, t }: { v: Frame; t: Review["template"] }) {
  const bars = v.series;
  const low = Math.min(
    v.support,
    ...bars.flatMap((p) => [p.bar[3], p.fast, p.slow]),
  );
  const high = Math.max(
    v.resistance,
    ...bars.flatMap((p) => [p.bar[2], p.fast, p.slow]),
  );
  const x = (i: number) => 10 + i * 14;
  const y = (n: number) => 18 + (210 * (high - n)) / (high - low || 1);
  const atr = Math.max(...bars.map((p) => p.atr)) || 1;
  const rsiY = (n: number) => 329 - n * 0.62;
  return (
    <svg
      viewBox="0 0 770 409"
      role="img"
      aria-label={v.key + " · candlestick · EMA · RSI · ATR"}
    >
      {[0, 0.25, 0.5, 0.75, 1].map((r) => {
        const n = low + r * (high - low);
        return (
          <g key={r}>
            <line x2="680" y1={y(n)} y2={y(n)} stroke="#253848" />
            <text x="690" y={y(n) + 4} fill="#90a7bc" fontSize="13">
              {fixed(n, 5)}
            </text>
          </g>
        );
      })}
      {[v.support, v.resistance].map((n, i) => (
        <line
          key={i}
          x2="680"
          y1={y(n)}
          y2={y(n)}
          stroke={i ? "#fb898a" : "#4bd8b2"}
          strokeDasharray="5 5"
        />
      ))}
      {bars.map(({ bar: [time, o, h, l, c] }, i) => {
        const color = o > c ? "#fc858d" : "#45dbb0";
        return (
          <g key={time}>
            <title>
              {new Date(time).toISOString()} · O {o} H {h} L {l} C {c}
            </title>
            <line x1={x(i)} x2={x(i)} y1={y(h)} y2={y(l)} stroke={color} />
            <rect
              x={x(i) - 4}
              y={y(Math.max(o, c))}
              width="8"
              height={Math.max(1, Math.abs(y(c) - y(o)))}
              fill={color}
            />
          </g>
        );
      })}
      {(["fast", "slow"] as const).map((k) => (
        <polyline
          key={k}
          points={bars.map((p, i) => x(i) + "," + y(p[k])).join(" ")}
          stroke={k === "fast" ? t.fastColor : t.slowColor}
          strokeWidth="2"
          fill="none"
        />
      ))}
      {[t.low, t.high].map((n) => (
        <g key={n}>
          <line
            x2="680"
            y1={rsiY(n)}
            y2={rsiY(n)}
            stroke="#425375"
            strokeDasharray="4 5"
          />
          <text x="690" y={rsiY(n) + 4} fill="#9bb2c8">
            {n}
          </text>
        </g>
      ))}
      <polyline
        points={bars.map((p, i) => x(i) + "," + rsiY(p.rsi)).join(" ")}
        stroke="#b39afa"
        strokeWidth="2"
        fill="none"
      />
      <polyline
        points={bars
          .map((p, i) => x(i) + "," + (388 - (36 * p.atr) / atr))
          .join(" ")}
        stroke="#67cce3"
        strokeWidth="2"
        fill="none"
      />
      <g fill="#9bb2c8" fontSize="13">
        <text y="260">
          RSI {t.rsi} · {fixed(v.rsi, 2)}
        </text>
        <text y="345">
          ATR {t.atr} · {fixed(v.atr, 5)}
        </text>
        {[0, 16, 32].map((i) => (
          <text key={i} x={x(i)} y="405">
            {new Date(bars[i].bar[0])
              .toISOString()
              .slice(5, 16)
              .replace("T", " ")}{" "}
            UTC
          </text>
        ))}
      </g>
    </svg>
  );
}
export function Workspace({
  w,
  en,
  connected,
}: {
  w: WorkspaceState;
  en: boolean;
  connected: boolean;
}) {
  const [demo, show] = useState<Review | null>(null),
    [historical, choose] = useState(""),
    [key, select] = useState("H1");
  const t = (id: string, eng: string) => (en ? eng : id);
  const r = demo ?? w.analysis;
  const [, setNow] = useState(Date.now);
  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const inspection = w.inspection;
  const clock = inspection?.clock;
  const age = clock ? Date.now() - clock.at : undefined;
  const current =
    connected &&
    clock?.status === "CURRENT" &&
    age !== undefined &&
    age >= 0 &&
    age <= 10000;
  const v = r?.views.find((f) => f.key === key) ?? r?.views[0];
  const plan = r?.plan,
    p = r?.validation.proposal;
  const quote = (n: number) => fixed(n, 5);
  return (
    <div className="workspace">
      <article>
        <div className="bar">
          <h2>{t("Ruang kerja perdagangan", "Trading workspace")}</h2>
          <button
            onClick={async () => {
              if (demo) show(null);
              else {
                const res = await fetch("/api/illustration");
                if (res.ok) show(await res.json());
              }
            }}
          >
            {demo
              ? t("Kembali ke MT5", "Return to MT5")
              : t("Contoh sintetis", "Synthetic example")}
          </button>
        </div>
        <small>
          {connected ? "MT5 ●" : "MT5 ○"} ·{" "}
          {w.native ? "MT5 + dashboard" : "Dashboard"} · v{w.template.version} ·{" "}
          {w.workflow?.action ?? "WAIT"}
        </small>
        {!demo && inspection?.identity && (
          <p>
            {connected
              ? "Demo · " +
                inspection.currency +
                " · " +
                t("Akun cocok", "Account pinned")
              : t("Pemeriksaan terakhir", "Last inspection")}
            {clock && (
              <>
                {" "}
                ·{" "}
                {current
                  ? t("Terkini", "Current")
                  : t(
                      "Data lama atau waktu tidak valid",
                      "Stale or invalid time",
                    )}{" "}
                · {age} ms · {new Date(clock.at).toISOString()}
              </>
            )}
          </p>
        )}
        {!demo && !connected && (
          <p role="status">
            {inspection?.reason === "TERMINAL_REQUIRED"
              ? t(
                  "Buka satu terminal MT5 yang dikonfigurasi.",
                  "Open one configured MT5 terminal.",
                )
              : translateStatus(inspection?.reason, en)}{" "}
            ·{" "}
            {t(
              "Periksa sesi demo, pin akun, HAObserver dan jam Windows. Jalankan",
              "Check the demo session, pin, HAObserver and Windows time. Run",
            )}{" "}
            <code>npm run doctor -- --probe</code>
          </p>
        )}
        {!demo && w.recovered && (
          <p>
            {t("Pulih", "Recovered")} ·{" "}
            {translateStatus(w.recovered.reason, en)} ·{" "}
            {localTime(w.recovered.recoveredAt)}
          </p>
        )}
        {!demo && w.failure && (
          <p role="alert">
            {t("Aktif", "Active")} · {friendlyError(w.failure.reason, en).what}{" "}
            <small>
              {t("Sejak", "Since")} {localTime(w.failure.at)} ·{" "}
              {translateStatus(w.failure.reason, en)}
            </small>
            <br />
            <small>{friendlyError(w.failure.reason, en).next}</small>
          </p>
        )}
        {json(
          t("Pemeriksaan lingkungan", "Environment inspection"),
          w.inspection,
        )}
        {json(
          t(
            "Pengaturan grafik otomatis dan indikator",
            "Automatic chart setup and indicators",
          ),
          w.template,
        )}
        <p>{translateStatus(w.workflow?.stage ?? "INSPECT_ENVIRONMENT", en)}</p>
        {json(t("Tahapan analisis", "Analysis stages"), w.workflow)}
        {!demo && w.historical && (
          <details>
            <summary>
              {t(
                "Bukti historis MT5 · tanpa koneksi broker",
                "Historical MT5 evidence · offline",
              )}
              {w.historicalRange
                ? " · " +
                  new Date(w.historicalRange.from).toISOString().slice(0, 10) +
                  " → " +
                  new Date(w.historicalRange.to).toISOString().slice(0, 10)
                : ""}
            </summary>
            <p className="warn">
              {t(
                "Verifikasi offline terisolasi. Bukan bukti pasar terkini dan tidak dipakai untuk keputusan.",
                "Isolated offline verification. Not current market evidence and never used for decisions.",
              )}
            </p>
            <pre>{w.historical}</pre>
            {Object.keys(w.template.roles).map((frame) => (
              <button key={frame} onClick={() => choose(frame)}>
                {frame}
              </button>
            ))}
            {historical && (
              <img
                src={"/api/chart/historical/" + historical}
                alt={"Historical MT5 " + historical}
              />
            )}
          </details>
        )}
      </article>
      {r && v && plan ? (
        <>
          <article>
            <div className="bar">
              <h2>
                {r.analysis.instrument} · {v.key}
              </h2>
              <strong>
                {demo
                  ? t("SIMULASI · SINTETIS", "SIMULATION · SYNTHETIC")
                  : current && clock?.at === r.analysis.at
                    ? "MT5 · REAL TIME"
                    : t("MT5 · HISTORIS", "MT5 · HISTORICAL")}
              </strong>
            </div>
            <small>
              {new Date(r.analysis.at).toISOString()} · Bid{" "}
              {quote(r.analysis.bid)} / Ask {quote(r.analysis.ask)} · Spread{" "}
              {quote(r.analysis.ask - r.analysis.bid)}
              {!demo && (
                <>
                  {" "}
                  ·{" "}
                  {t(
                    "Deterministik · candle tertutup · waktu historis memakai offset sesi",
                    "Deterministic · closed candles · historical times use the session offset",
                  )}
                </>
              )}
            </small>
            <div className="frames">
              {r.views.map((f) => (
                <button
                  key={f.key}
                  className={v.key === f.key ? "selected" : ""}
                  onClick={() => select(f.key)}
                >
                  {f.key}{" "}
                  {f.direction === 1 ? "↗" : f.direction === -1 ? "↘" : "→"}
                </button>
              ))}
            </div>
            <Chart v={v} t={r.template} />
            {!demo && w.native && connected && (
              <details key={v.key}>
                <summary>MT5 · {v.key}</summary>
                <p>
                  {t(
                    "Cuplikan saat pembaruan candle. Nilai indikator memakai candle tertutup.",
                    "Chart captured on bar update. Indicator values use the closed bar.",
                  )}
                </p>
                <img
                  loading="lazy"
                  alt={"MT5 " + v.key}
                  src={"/api/chart/native/" + v.key + "?bar=" + v.at}
                />
              </details>
            )}
            <div className="bar">
              <span>
                EMA {r.template.fast} · {quote(v.fast)}
              </span>
              <span>
                EMA {r.template.slow} · {quote(v.slow)}
              </span>
              <span>
                {marketTerm(v.role, en)} · {marketTerm(v.pattern, en)}
              </span>
            </div>
            <strong>
              {marketTerm(v.structure, en)} · {marketTerm(v.momentum, en)} ·{" "}
              {marketTerm(v.volatility, en)}
            </strong>
            <div>
              {v.breakout ? "Breakout " : ""}
              {v.pullback ? "Pullback " : ""}
              {v.exhaustion
                ? t("⚠ Momentum jenuh", "⚠ Momentum exhausted")
                : ""}
            </div>
            {r.conflicts.length > 0 && (
              <p>
                {t("Konflik", "Conflict")} · {r.conflicts.join(", ")}
              </p>
            )}
            {!demo && w.vision && <p>AI · {w.vision.message}</p>}
            {json(
              t("Bukti visual dan struktur", "Visual evidence and structure"),
              { ...v, series: undefined },
            )}
          </article>
          <article>
            <h2>
              {t("Rencana perdagangan", "Trading plan")} · {plan.action}
            </h2>
            <p>
              {t("Validasi risiko", "Risk validation")} ·{" "}
              {!demo && !current
                ? "WAIT"
                : r.validation.approved
                  ? "APPROVED"
                  : translateStatus(r.validation.reason, en)}{" "}
              {demo ? t("· SIMULASI", "· SIMULATION") : ""}
            </p>
            {plan.order && p && (
              <div className="grid">
                {[
                  ["Entry", quote(plan.order.entry)],
                  ["SL", quote(plan.order.stop)],
                  ["TP", quote(plan.order.target)],
                  ["Lot", p.volume],
                  [t("Risiko USD", "Risk USD"), fixed(p.estimatedRisk, 2)],
                  [t("Imbalan USD", "Reward USD"), fixed(p.estimatedReward, 2)],
                  ["R:R", fixed(p.ratio, 2)],
                  ["Margin USD", fixed(p.margin, 2)],
                ].map(([label, value]) => (
                  <div key={label}>
                    <small>{label}</small>
                    <h2>{value}</h2>
                  </div>
                ))}
              </div>
            )}
            {json("Plan · JSON", plan)}
            {json("Risk · JSON", r.validation)}
          </article>
          <article>
            <h2>
              {t("Analisis lintas kerangka waktu", "Multi-timeframe analysis")}
            </h2>
            <small>
              {t("Kuantitatif deterministik", "Deterministic analysis")}
            </small>
            <pre>{analysisText(r.analysis, en)}</pre>
            {json("JSON", r.analysis)}
          </article>
        </>
      ) : (
        <article>
          {t(
            "Menunggu data MT5 terverifikasi. Entri diblokir.",
            "Waiting for verified MT5 data. Entries blocked.",
          )}
        </article>
      )}
      {!demo && (
        <article>
          {json(
            t("Manajemen posisi aktif", "Active position management"),
            w.monitor,
          )}
          {json(t("Evaluasi pascatransaksi", "Post-trade evaluation"), w.post)}
        </article>
      )}
    </div>
  );
}
