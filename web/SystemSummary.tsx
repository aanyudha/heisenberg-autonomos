import React, { useEffect, useState } from "react";
import type { overview } from "../src/overview.js";
import type { AppState } from "./types.js";
import { heads, reasons } from "./StatusPanel.js";
import { conditionLines, mark, markText } from "./conditions.js";
import { runState, checklist, protection, pips } from "./status.js";
import { tr, price, number, money, pct, brainName } from "./utils.js";

type Overview = ReturnType<typeof overview>;
type Hour = Overview["today"]["decisions"][number];

const hhmm = (ms: number, en: boolean) =>
  new Date(ms).toLocaleTimeString(en ? "en-GB" : "id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  });

const dayTime = (ms: number, en: boolean) =>
  new Date(ms).toLocaleString(en ? "en-GB" : "id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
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
  const checks = conditionLines(s, en),
    p = protection(s),
    held = !!a.managed || !!s.paper?.position;
  const trend = checklist(s)?.side ?? 0;
  const met = checks?.filter((x) => x.ok).length ?? 0;
  // The bare rules, for when there is no live verdict to show.
  const rules = [
    t(
      "Tren H1 jelas: turun untuk SELL, naik untuk BUY.",
      "A clear H1 trend: down for SELL, up for BUY.",
    ),
    t("M15 searah dengan H1.", "M15 goes the same way as H1."),
    t(
      "RSI H1 di bawah 50 untuk SELL, di atas 50 untuk BUY.",
      "RSI H1 below 50 for SELL, above 50 for BUY.",
    ),
    t(
      "RSI M15 di bawah 50 untuk SELL, di atas 50 untuk BUY.",
      "RSI M15 below 50 for SELL, above 50 for BUY.",
    ),
    t("Harga belum bergerak terlalu jauh.", "Price has not moved too far."),
    t(
      "Ruang ke TP cukup sebelum support/resistance H1.",
      "Enough room to TP before H1 support/resistance.",
    ),
  ];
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
  const open = a.signal.model.eligible;
  const sources = [
    {
      key: "trend",
      name: t("A · Strategi tren saja", "A · Trend strategy only"),
      note: t(
        "Order hanya mengikuti 6 syarat di atas. Mermaid tidak ikut memutuskan.",
        "Orders follow only the 6 conditions above. Mermaid has no say.",
      ),
      locked: false,
    },
    {
      key: "filter",
      name: t("B · Tren + Mermaid harus sepakat", "B · Trend + Mermaid agree"),
      note: t(
        "6 syarat harus terpenuhi dan Mermaid memilih arah yang sama. Kalau berbeda, tidak ada order.",
        "The 6 conditions must be met and Mermaid must choose the same direction. Otherwise there is no order.",
      ),
      locked: !open,
    },
    {
      key: "mermaid",
      name: t("C · Mermaid yang menentukan", "C · Mermaid decides"),
      note: t(
        "Mermaid sendiri yang memilih BUY, SELL, atau menunggu. 6 syarat tren tidak dipakai.",
        "Mermaid alone chooses BUY, SELL or waiting. The 6 trend conditions are not used.",
      ),
      locked: !open,
    },
  ];
  const protections = [
    {
      key: "fixed",
      name: t("SL / TP tetap", "Fixed SL / TP"),
      note: t(
        "SL dan TP tidak digeser sejak order dibuka. Posisi ditutup saat harga menyentuh salah satunya.",
        "SL and TP never move after the order opens. The position closes when price touches one of them.",
      ),
    },
    {
      key: "breakEven",
      name: t("Impas saat 1R", "Break-even at 1R"),
      note: t(
        "Kalau untung sudah sebesar jarak SL awal (1R), SL dipindah ke harga masuk. Kalau harga berbalik, hasilnya sekitar impas sebelum biaya.",
        "When profit equals the original SL distance (1R), SL moves to the entry price. If price turns back, the result is about zero before costs.",
      ),
    },
    {
      key: "trailing",
      name: t("Trailing pada 1,5R", "Trailing at 1.5R"),
      note: t(
        "SL pindah ke harga masuk saat untung 1R. Mulai 1,5R, SL mengikuti harga dari belakang dengan jarak 1R untuk mengunci sebagian untung.",
        "SL moves to the entry price at 1R profit. From 1.5R it follows price 1R behind, to lock in part of the profit.",
      ),
    },
    {
      key: "time",
      name: t("Keluar otomatis menurut waktu", "Timed exit"),
      note: t(
        "Posisi ditutup setelah batas waktu: 3 menit di demo, 24 jam di simulasi. Di demo ini hanya cocok untuk uji coba, karena TP jarang tercapai dalam 3 menit.",
        "The position closes after a time limit: 3 minutes on demo, 24 hours in simulation. On demo it only suits testing, because TP is rarely reached in 3 minutes.",
      ),
    },
    {
      key: "invalidation",
      name: t("Keluar saat tren berbalik", "Exit on trend reversal"),
      note: t(
        "Posisi ditutup lebih awal kalau tren H1 berbalik arah. SL dan TP tetap terpasang.",
        "The position closes early if the H1 trend turns the other way. SL and TP stay in place.",
      ),
    },
    {
      key: "mermaidSafe",
      name: t(
        "Gaya Mermaid: mengamankan untung kecil lebih cepat",
        "Mermaid style: secure small profits sooner",
      ),
      note: t(
        "Setiap H1 selesai Mermaid menimbang posisi. Ia cepat merapatkan SL atau menutup saat peluang melemah. Lebih sering untung, tapi kecil. Terkunci sampai lolos uji.",
        "Each closed H1 Mermaid weighs the position. It tightens SL or closes early when the odds weaken. More frequent but smaller wins. Locked until it passes its test.",
      ),
    },
    {
      key: "mermaidBig",
      name: t(
        "Gaya Mermaid: menahan demi untung besar",
        "Mermaid style: hold for bigger profits",
      ),
      note: t(
        "Mermaid memberi posisi ruang selama peluangnya masih bagus, walaupun lebih sering kena SL. Terkunci sampai lolos uji.",
        "Mermaid gives the position room while the odds stay good, even if SL is hit more often. Locked until it passes its test.",
      ),
    },
  ];
  const mermaidKeys = ["fixed", "mermaidSafe", "mermaidBig"];
  const shown = protections.filter(
    (x) =>
      (source === "mermaid") === mermaidKeys.includes(x.key) ||
      x.key === "fixed",
  );
  const chosen = t("dipilih sekarang", "selected now");
  const ownPolicy = a.managed?.policy ?? null;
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
              "Order hanya dibuka kalau 6 syarat ini terpenuhi semua:",
              "An order opens only when all 6 conditions are met:",
            )}
      </p>
      {source !== "mermaid" && (
        <>
          <ol>
            {checks && !held
              ? checks.map((x) => (
                  <li key={x.key} data-ok={String(x.ok)}>
                    <b>{x.title}</b>{" "}
                    <span className="verdict">
                      {mark(x.ok)} {markText(x.ok, en)}
                    </span>
                    <br />
                    <small>{x.note}</small>
                  </li>
                ))
              : rules.map((x) => <li key={x}>{x}</li>)}
          </ol>
          {source === "filter" && (
            <p>
              {t(
                "Selain itu Mermaid harus memilih arah yang sama.",
                "Mermaid must also choose the same direction.",
              )}
            </p>
          )}
        </>
      )}
      <div data-part="source">
        <p>
          <b>{t("Sumber sinyal (Signal source):", "Signal source:")}</b>{" "}
          {t(
            "siapa yang memutuskan kapan masuk dan arahnya.",
            "who decides when to enter and in which direction.",
          )}
        </p>
        <ul>
          {sources.map((x) => (
            <li key={x.key} data-on={x.key === source}>
              <b>{x.name}</b>
              {x.key === source && <span className="chosen"> ✓ {chosen}</span>}
              {x.locked && (
                <span>
                  {" "}
                  🔒{" "}
                  {t(
                    "terkunci, model Mermaid belum lolos uji",
                    "locked, no Mermaid model has passed the test",
                  )}
                </span>
              )}
              <br />
              <small>{x.note}</small>
            </li>
          ))}
        </ul>
        {a.signal.model.overridden && (
          <p>
            {t(
              "B dan C dibuka manual oleh Anda. Modelnya belum lolos uji.",
              "You unlocked B and C manually. The model has not passed the test.",
            )}
          </p>
        )}
      </div>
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
          : checks && !trend
            ? t(
                "Contoh belum bisa dihitung karena tren H1 belum jelas.",
                "No example yet because the H1 trend is unclear.",
              )
            : t(
                "Contoh saat ini belum bisa dihitung.",
                "No example is available right now.",
              )}
      </p>
      <div data-part="protection">
        <p>
          <b>
            {t(
              "Perlindungan posisi (Position protection):",
              "Position protection:",
            )}
          </b>{" "}
          {t(
            "apa yang dilakukan pada SL setelah posisi terbuka, dan kapan posisi ditutup.",
            "what happens to SL after a position opens, and when the position closes.",
          )}
        </p>
        <ul>
          {shown.map((x) => (
            <li key={x.key} data-on={x.key === a.policy}>
              <b>{x.name}</b>
              {x.key === a.policy && (
                <span className="chosen"> ✓ {chosen}</span>
              )}
              <br />
              <small>{x.note}</small>
            </li>
          ))}
        </ul>
        {ownPolicy && ownPolicy !== a.policy && (
          <p>
            {t(
              `Posisi yang sedang terbuka tetap memakai: ${protections.find((x) => x.key === ownPolicy)?.name}.`,
              `The open position keeps using: ${protections.find((x) => x.key === ownPolicy)?.name}.`,
            )}
          </p>
        )}
        <p>
          <small>
            {t(
              "Semua pilihan tetap memasang SL dan TP di MT5 sejak awal, dan SL tidak pernah dijauhkan.",
              "Every option sets SL and TP in MT5 from the start, and SL is never moved further away.",
            )}
          </small>
        </p>
      </div>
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
                `model neural network kecil (${brainName({ arch: o.ai.arch, n_layers: o.ai.layers ?? undefined, gru_hidden: o.ai.gruHidden ?? undefined }, false)}) yang memprediksi BUY/SELL/SKIP. Untuk sekarang hanya mengamati (shadow)${o.ai.running ? "" : ", dan program belajarnya sedang tidak berjalan"}. Hasil uji: PF > 1 di ${o.ai.wins ?? "—"} dari ${o.ai.folds} periode walk-forward, ${o.ai.eligible ? "lolos uji, tetapi tetap tidak mengirim order." : "belum lolos uji, jadi belum dipakai untuk order."}`,
                `a small neural network (${brainName({ arch: o.ai.arch, n_layers: o.ai.layers ?? undefined, gru_hidden: o.ai.gruHidden ?? undefined }, true)}) that predicts BUY/SELL/SKIP. For now it only watches (shadow)${o.ai.running ? "" : ", and its learning program is not running"}. Test result: PF > 1 in ${o.ai.wins ?? "—"} of ${o.ai.folds} walk-forward periods, ${o.ai.eligible ? "passed, but it still sends no orders." : "not passed, so it is not used for orders."}`,
              )}
      </p>
      {o?.news && (
        <p data-part="news">
          <b>{t("Berita besar:", "Big news:")}</b>{" "}
          {o.news.near
            ? t(
                `sekarang dekat dengan ${o.news.near.name} (${o.news.near.currency}) pukul ${hhmm(o.news.near.at, en)}, harga bisa bergerak tajam. `,
                `${o.news.near.name} (${o.news.near.currency}) at ${hhmm(o.news.near.at, en)} is close, price can move sharply. `,
              )
            : o.news.next
              ? t(
                  `berikutnya ${o.news.next.name} (${o.news.next.currency}), ${dayTime(o.news.next.at, en)}. `,
                  `next is ${o.news.next.name} (${o.news.next.currency}), ${dayTime(o.news.next.at, en)}. `,
                )
              : t(
                  "tidak ada jadwal dalam dua minggu ke depan. ",
                  "nothing scheduled in the next two weeks. ",
                )}
          {t(
            "Hanya informasi: demo tidak menahan entri karena berita.",
            "Information only: the demo does not hold entries because of news.",
          )}
        </p>
      )}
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
