import React, { useEffect, useState } from "react";
import type { overview } from "../src/overview.js";
import type { AppState } from "./types.js";
import { heads, reasons } from "./StatusPanel.js";
import { runState, checklist, protection, pips } from "./status.js";
import { tr, price, number, money, pct } from "./utils.js";

type Overview = ReturnType<typeof overview>;
type Hour = Overview["today"]["decisions"][number];

const hhmm = (ms: number, en: boolean) =>
  new Date(ms).toLocaleTimeString(en ? "en-GB" : "id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  });

const short = (x: number) => number(x, x % 1 ? 1 : 0);

// The whole system in plain sentences. Every number comes from the running
// application; nothing here can change it.
export function SystemSummary({
  state: s,
  en,
}: {
  state: AppState;
  en: boolean;
}) {
  const t = (id: string, eng: string) => tr(en, id, eng);
  const [o, setOverview] = useState<Overview | null>(null);
  const a = s.autonomy,
    decided = a.decided?.at,
    managed = a.managed?.id;
  useEffect(() => {
    let live = true;
    const load = () =>
      fetch("/api/overview")
        .then((x) => (x.ok ? x.json() : Promise.reject(new Error())))
        .then((x: Overview) => live && setOverview(x))
        .catch(() => {});
    void load();
    const timer = setInterval(load, 30000);
    return () => {
      live = false;
      clearInterval(timer);
    };
    // A new H1 verdict or a position change shows at once.
  }, [decided, managed]);

  const run = runState(s),
    source = a.signal.source,
    r = s.risk,
    name = (n: number) => (n > 0 ? "BUY" : "SELL");
  const checks = checklist(s),
    p = protection(s),
    held = !!a.managed || !!s.paper?.position;
  const trend = checks ? (checks.side ?? 0) : 0;
  // Without a clear H1 trend the SELL rules serve as the example.
  const side = trend || -1,
    up = side > 0;
  const lines: Record<string, string> = {
    trend: up
      ? t("Tren H1 naik.", "The H1 trend is up.")
      : t("Tren H1 turun.", "The H1 trend is down."),
    timing: t("M15 searah dengan H1.", "M15 agrees with H1."),
    rsiH1: `RSI H1 ${up ? ">" : "<"} 50`,
    rsiM15: `RSI M15 ${up ? ">" : "<"} 50`,
    fresh: t(
      'Harga belum "exhausted" (belum terlalu jauh bergerak).',
      'Price is not "exhausted" (has not moved too far yet).',
    ),
    room: up
      ? t(
          "Ada cukup ruang ke TP sebelum menyentuh resistance H1",
          "There is enough room to TP before H1 resistance",
        )
      : t(
          "Ada cukup ruang ke TP sebelum menyentuh support H1",
          "There is enough room to TP before H1 support",
        ),
  };
  const detail = (key: string) => {
    if (!checks) return "";
    if (key === "rsiH1" || key === "rsiM15")
      return t(" (sekarang ", " (now ") + number(checks[key], 1) + ")";
    if (key === "room" && checks.room !== null && checks.need !== null)
      return checks.room <= 0
        ? t(" (level itu sudah terlewati)", " (that level is already broken)")
        : t(
            ` (ada ${number(checks.room, 1)} pip, perlu ${number(checks.need, 1)} pip)`,
            ` (${number(checks.room, 1)} pips available, ${number(checks.need, 1)} needed)`,
          );
    return "";
  };
  const met = checks?.items.filter((x) => x.ok).length ?? 0;
  const why = (x: string | null) =>
    x && reasons[x]
      ? reasons[x][en ? 1 : 0]
      : (x ?? t("tidak diketahui", "unknown"));
  const verdict = (h: Hour) => {
    const at = hhmm(h.close, en),
      dir = name(h.side);
    if (h.approved)
      return h.mode === "demo"
        ? t(
            `Pukul ${at} ada sinyal ${dir} dan lolos pemeriksaan.`,
            `At ${at} there was a ${dir} signal and it passed the checks.`,
          )
        : t(
            `Pukul ${at} ada sinyal ${dir} yang lolos pemeriksaan, tetapi demo otomatis sedang tidak berjalan.`,
            `At ${at} there was a ${dir} signal that passed the checks, but the autonomous demo was not running.`,
          );
    if (
      h.reason === "structure" &&
      h.entry !== null &&
      h.target !== null &&
      h.barrier !== null
    ) {
      const room = number(pips(h.entry, h.barrier), 0),
        need = number(pips(h.entry, h.target), 0);
      return h.side > 0
        ? t(
            `Pukul ${at} ada sinyal BUY, tapi ditolak karena resistance H1 hanya ${room} pip di atas harga, sedangkan TP butuh ${need} pip.`,
            `At ${at} there was a BUY signal, but it was refused: H1 resistance was only ${room} pips above price while TP needed ${need} pips.`,
          )
        : t(
            `Pukul ${at} ada sinyal SELL, tapi ditolak karena support H1 hanya ${room} pip di bawah harga, sedangkan TP butuh ${need} pip.`,
            `At ${at} there was a SELL signal, but it was refused: H1 support was only ${room} pips below price while TP needed ${need} pips.`,
          );
    }
    return t(
      `Pukul ${at} ada sinyal ${dir}, tapi ditolak: ${why(h.reason)}.`,
      `At ${at} there was a ${dir} signal, but it was refused: ${why(h.reason)}.`,
    );
  };
  const day = o?.today,
    signals = day?.decisions.filter((h) => h.signal) ?? [];
  const levels =
    p &&
    `${name(p.side)} ${t("di", "at")} ${price(p.entry)}, SL ${p.stop ? `${price(p.stop)} (${number(pips(p.entry, p.stop), 1)} pip)` : "—"}, TP ${p.target ? `${price(p.target)} (${number(pips(p.entry, p.target), 1)} pip)` : "—"}.`;
  const strategy = {
    trend: t("sumber A, tren saja", "source A, trend only"),
    filter: t(
      "sumber B, tren dan Mermaid harus sepakat",
      "source B, trend and Mermaid must agree",
    ),
    mermaid: t("sumber C, Mermaid menentukan", "source C, Mermaid decides"),
  }[source];
  return (
    <section className="system-summary" data-side={trend}>
      <h3>
        {t(
          "Sistem trading otomatis EURUSD (akun demo MT5)",
          "EURUSD automated trading system (MT5 demo account)",
        )}
      </h3>
      <p>
        <b>{t("Status: ", "Status: ")}</b>
        {heads[run].title[en ? 1 : 0]}. {heads[run].note[en ? 1 : 0]}
      </p>
      <p>
        <b>
          {t("Strategi", "Strategy")} ({strategy}):
        </b>{" "}
        {t("dievaluasi setiap candle ", "evaluated at every ")}
        <b>{t("H1 tutup", "H1 close")}</b>.{" "}
        {source === "mermaid"
          ? t(
              "Arah BUY atau SELL ditentukan model Mermaid yang sudah Anda setujui, bukan oleh syarat tren.",
              "The Mermaid model you approved chooses BUY or SELL, not the trend conditions.",
            )
          : t(
              `Posisi ${name(side)} hanya dibuka kalau 6 syarat terpenuhi semua:`,
              `A ${name(side)} position opens only when all 6 conditions are met:`,
            )}
      </p>
      {source !== "mermaid" && (
        <>
          <ol>
            {(
              ["trend", "timing", "rsiH1", "rsiM15", "fresh", "room"] as const
            ).map((key) => {
              const ok = checks?.items.find((x) => x.key === key)?.ok ?? null;
              return (
                <li key={key} data-ok={held || ok === null ? "" : String(ok)}>
                  {lines[key]}
                  {detail(key)}
                  {key.startsWith("rsi") || key === "room" ? "." : ""}{" "}
                  {!held && ok !== null && (
                    <>
                      <span aria-hidden="true">{ok ? "✓" : "✗"}</span>
                      <span className="sr-only">
                        {ok ? t("terpenuhi", "met") : t("belum", "not met")}
                      </span>
                    </>
                  )}
                </li>
              );
            })}
          </ol>
          <p>
            {t(
              `Untuk ${name(-side)} berlaku kebalikannya.`,
              `${name(-side)} uses the opposite conditions.`,
            )}
            {source === "filter" &&
              t(
                " Selain itu Mermaid harus memilih arah yang sama.",
                " Mermaid must also choose the same direction.",
              )}
            {checks &&
              !trend &&
              t(
                " Saat ini tren H1 belum jelas, jadi belum ada arah.",
                " The H1 trend is unclear now, so there is no direction yet.",
              )}
          </p>
        </>
      )}
      <p>
        <b>SL/TP:</b>{" "}
        {t(
          `dihitung otomatis dari ATR dan struktur harga, dengan R/R minimal 1:${short(r.rr)} setelah biaya (spread dan komisi).`,
          `calculated automatically from ATR and price structure, with a minimum R/R of 1:${short(r.rr)} after costs (spread and commission).`,
        )}{" "}
        {levels
          ? (p.kind === "position"
              ? t("Posisi terbuka: ", "Open position: ")
              : p.kind === "paper"
                ? t("Posisi simulasi: ", "Simulated position: ")
                : t(
                    "Contoh saat ini (belum order): ",
                    "Example now (not an order): ",
                  )) + levels
          : t(
              "Contoh saat ini belum bisa dihitung.",
              "No example is available right now.",
            )}
      </p>
      <p>
        <b>{t("Manajemen risiko:", "Risk management:")}</b>{" "}
        {t(
          `risiko ${short(r.trade)}% per trade, batas rugi harian ${short(r.day)}%, mingguan ${short(r.week)}%, drawdown maksimal ${short(r.draw)}%. Sistem berhenti setelah ${r.streak} kali rugi berturut-turut, dan maksimal hanya ${r.max} posisi terbuka.`,
          `${short(r.trade)}% risk per trade, daily loss limit ${short(r.day)}%, weekly ${short(r.week)}%, maximum drawdown ${short(r.draw)}%. The system stops after ${r.streak} losses in a row and holds at most ${r.max} open position.`,
        )}
      </p>
      <p>
        <b>{t("Hasil hari ini:", "Today:")}</b>{" "}
        {!day
          ? t("sedang dimuat.", "loading.")
          : (day.decisions.length
              ? t(
                  `${day.decisions.length} candle H1 diperiksa, ${signals.length} sinyal muncul. `,
                  `${day.decisions.length} H1 candle${day.decisions.length === 1 ? "" : "s"} checked, ${signals.length} signal${signals.length === 1 ? "" : "s"} found. `,
                )
              : t(
                  "belum ada candle H1 yang diperiksa. ",
                  "no H1 candle checked yet. ",
                )) + signals.slice(-3).map(verdict).join(" ")}{" "}
        {held
          ? t(
              "Saat ini ada posisi terbuka, jadi tidak membuka posisi baru.",
              "A position is open now, so no new one is opened.",
            )
          : source !== "mermaid" &&
            (checks
              ? t(
                  `Saat ini ${met} dari 6 syarat terpenuhi.`,
                  `Right now ${met} of 6 conditions are met.`,
                )
              : t(
                  "Syarat saat ini belum bisa dinilai karena menunggu data MT5.",
                  "Current conditions are unavailable while waiting for MT5 data.",
                ))}{" "}
        {day &&
          (day.opened
            ? t(`Order dibuka: ${day.opened}.`, `Orders opened: ${day.opened}.`)
            : t("Belum ada order.", "No order yet."))}{" "}
        {!!day?.closed &&
          t(
            `Ditutup: ${day.closed}, hasil ${money(day.pnl)} USD.`,
            `Closed: ${day.closed}, result ${money(day.pnl)} USD.`,
          )}
      </p>
      <p>
        <b>{t("AI (Mermaid):", "AI (Mermaid):")}</b>{" "}
        {!o
          ? t("sedang dimuat.", "loading.")
          : !o.ai
            ? t("belum ada model terlatih.", "no trained model yet.")
            : t(
                `model neural network kecil (transformer ${o.ai.layers ?? "—"} layer) yang memprediksi BUY/SELL/SKIP. Untuk sekarang hanya mengamati (shadow)${o.ai.running ? "" : ", dan program belajarnya sedang tidak berjalan"}. Hasil uji: PF > 1 di ${o.ai.wins ?? "—"} dari ${o.ai.folds} periode walk-forward, ${o.ai.eligible ? "lolos uji, tetapi tetap tidak mengirim order." : "belum lolos uji, jadi belum dipakai untuk order."}`,
                `a small neural network (${o.ai.layers ?? "—"}-layer transformer) that predicts BUY/SELL/SKIP. For now it only watches (shadow)${o.ai.running ? "" : ", and its learning program is not running"}. Test result: PF > 1 in ${o.ai.wins ?? "—"} of ${o.ai.folds} walk-forward periods, ${o.ai.eligible ? "passed, but it still sends no orders." : "not passed, so it is not used for orders."}`,
              )}
      </p>
      {o?.backtest && source === "trend" && (
        <p>
          <b>{t("Backtest strategi A:", "Strategy A backtest:")}</b>{" "}
          {t(
            `${o.backtest.trades} trade, win rate ${pct(o.backtest.winRate)}, PF ${number(o.backtest.pf)}. `,
            `${o.backtest.trades} trades, win rate ${pct(o.backtest.winRate)}, PF ${number(o.backtest.pf)}. `,
          )}
          {o.backtest.pf !== null &&
            (o.backtest.pf < 1
              ? t(
                  "Di bawah 1 berarti rugi di data masa lalu, jadi strategi ini belum terbukti untung.",
                  "Below 1 means it lost money on past data, so this strategy is not proven profitable.",
                )
              : t(
                  "Hasil masa lalu tidak menjamin hasil berikutnya.",
                  "Past results do not guarantee future results.",
                ))}
        </p>
      )}
    </section>
  );
}
