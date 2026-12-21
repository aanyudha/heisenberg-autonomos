import React, { useEffect, useState } from "react";
import type { AppState } from "./types.js";
import { BacktestCard } from "./BacktestCard.js";
import { price, number, money, clockTime, localTime } from "./utils.js";
import {
  runState,
  doing,
  nextH1,
  conditions,
  protection,
  pips,
  type RunState,
  type Protection,
} from "./status.js";

type Pair = [id: string, en: string];
const heads: Record<RunState, { tone: string; title: Pair; note: Pair }> = {
  running: {
    tone: "success",
    title: ["JALAN", "RUNNING"],
    note: [
      "Demo otomatis aktif. Order dikirim sendiri kalau semua syarat terpenuhi.",
      "Autonomous demo is on. It places orders by itself when every condition passes.",
    ],
  },
  stopped: {
    tone: "neutral",
    title: ["BERHENTI", "STOPPED"],
    note: [
      "Hanya memantau pasar. Tidak akan ada order baru sampai Anda memulai demo otomatis.",
      "Only watching the market. No new order until you start the autonomous demo.",
    ],
  },
  prepared: {
    tone: "info",
    title: ["BELUM JALAN", "NOT RUNNING YET"],
    note: [
      "Persiapan sudah dibuat. Selesaikan dengan tombol Izinkan demo, lalu Mulai demo otomatis.",
      "Preparation is ready. Finish with Arm demo, then Start autonomous demo.",
    ],
  },
  technical: {
    tone: "info",
    title: ["UJI SATU ORDER", "SINGLE ORDER TEST"],
    note: [
      "Hanya satu order uji yang diizinkan. Demo otomatis tidak berjalan.",
      "Only one test order is authorized. The autonomous demo is not running.",
    ],
  },
  paper: {
    tone: "info",
    title: ["SIMULASI JALAN", "SIMULATION RUNNING"],
    note: [
      "Transaksi simulasi saja. Tidak ada order ke MT5.",
      "Simulated trades only. No order reaches MT5.",
    ],
  },
  paused: {
    tone: "warning",
    title: ["DIJEDA", "PAUSED"],
    note: [
      "Tidak membuka posisi baru sampai dilanjutkan.",
      "No new position until resumed.",
    ],
  },
  emergency: {
    tone: "danger",
    title: ["BERHENTI DARURAT", "EMERGENCY STOP"],
    note: [
      "Semua entri dihentikan. Lanjutkan lewat tombol di kanan atas.",
      "All entries are stopped. Resume from the controls at the top right.",
    ],
  },
  uncertain: {
    tone: "danger",
    title: ["PERIKSA MT5", "CHECK MT5"],
    note: [
      "Hasil order terakhir belum pasti. Lihat tab Trade di MT5 dan jangan kirim ulang.",
      "The last order result is uncertain. Look at the Trade tab in MT5 and do not resend.",
    ],
  },
  unknown: {
    tone: "neutral",
    title: ["STATUS TIDAK DIKETAHUI", "STATUS UNKNOWN"],
    note: [
      "Halaman ini terputus dari aplikasi. Periksa jendela npm start.",
      "This page lost the application. Check the npm start window.",
    ],
  },
};
const reasons: Record<string, Pair> = {
  signal: ["syarat strategi belum lengkap", "strategy conditions not met"],
  observer: [
    "ada sinyal, tetapi demo belum dijalankan",
    "signal found, but the demo was not running",
  ],
  visual: ["grafik MT5 belum cocok", "MT5 charts do not match"],
  structure: [
    "ruang harga ke TP kurang (terlalu dekat support/resistance H1)",
    "not enough room to TP (too close to H1 support/resistance)",
  ],
  exposure: ["sudah ada posisi atau order", "a position or order exists"],
  limit: ["batas risiko tercapai", "risk limit reached"],
  cooldown: ["jeda setelah rugi", "pause after a loss"],
  reward: [
    "TP terlalu dekat dibanding SL (R/R di bawah 2 setelah biaya)",
    "TP too close compared with SL (R/R below 2 after costs)",
  ],
  duplicate: ["H1 ini sudah dievaluasi", "this H1 was already evaluated"],
  costs: ["data biaya belum lengkap", "cost data incomplete"],
  permission: ["Algo Trading MT5 mati", "MT5 Algo Trading is off"],
  spread: ["spread terlalu lebar", "spread too wide"],
  stop: ["jarak SL tidak valid", "invalid SL distance"],
  session: ["sesi pasar tutup", "market session closed"],
  stale: ["harga belum baru", "quote not fresh"],
  rejected: ["ditolak broker", "rejected by the broker"],
  preflight: ["pemeriksaan akhir gagal", "final check failed"],
};

function countdown(ms: number, en: boolean) {
  const m = Math.ceil(ms / 60000);
  return m <= 1
    ? en
      ? "under 1 minute left"
      : "kurang dari 1 menit lagi"
    : m + (en ? " minutes left" : " menit lagi");
}

export function StatusPanel({
  state: s,
  en,
}: {
  state: AppState;
  en: boolean;
}) {
  const [now, setNow] = useState(Date.now());
  // A quiet market blanks the live account for a few seconds. Keep the last
  // SL/TP MT5 confirmed for this same position and say when that was.
  const [seen, setSeen] = useState<{
    id: number;
    at: number;
    p: Protection;
  } | null>(null);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const t = (id: string, eng: string) => (en ? eng : id);
  const pick = (p: Pair) => p[en ? 1 : 0];
  const a = s.autonomy,
    live = protection(s),
    managed = a.managed?.id;
  useEffect(() => {
    if (live?.kind === "position" && managed !== undefined)
      setSeen({ id: managed, at: Date.now(), p: live });
    // Only new account evidence should refresh the confirmation time.
  }, [s.demo, managed]);
  const old = !live && seen && seen.id === managed ? seen : null;
  const p = live ?? old?.p ?? null;
  const run = runState(s),
    head = heads[run],
    act = doing(s, now),
    next = nextH1(s),
    side = (n: number) => (n > 0 ? "BUY" : n < 0 ? "SELL" : "—");
  const active = run === "running" || run === "paper";
  const h1 = s.workspace.analysis?.views.find((v) => v.key === "H1"),
    m15 = s.workspace.analysis?.views.find((v) => v.key === "M15");
  const dir = (n?: number) =>
    n === 1
      ? t("naik", "up")
      : n === -1
        ? t("turun", "down")
        : t("belum jelas", "unclear");
  const nowText: Record<ReturnType<typeof doing>, string> = {
    position: t(
      "Menjaga posisi terbuka sampai kena SL atau TP. Tidak membuka posisi kedua.",
      "Holding the open position until SL or TP. No second position is opened.",
    ),
    awaitPosition: t(
      "Posisi terbuka. Menunggu data terbaru dari MT5.",
      "Position open. Waiting for fresh MT5 data.",
    ),
    ordering: t("Sedang mengirim order ke MT5.", "Sending the order to MT5."),
    data: t(
      "Menunggu harga baru yang terverifikasi dari MT5. Lanjut sendiri saat harga masuk.",
      "Waiting for a fresh verified MT5 quote. Continues by itself.",
    ),
    permission: t(
      "Entri tertahan: tombol Algo Trading di MT5 mati.",
      "Entries held: Algo Trading in MT5 is off.",
    ),
    costs: t(
      "Entri tertahan: data biaya belum lengkap.",
      "Entries held: cost data is incomplete.",
    ),
    chart: t(
      "Entri tertahan: grafik MT5 belum cocok dengan hitungan aplikasi.",
      "Entries held: MT5 charts do not match the application's values.",
    ),
    exposure: t(
      "Entri tertahan: ada posisi atau order lain di akun ini.",
      "Entries held: another position or order exists on this account.",
    ),
    cooldown: t(
      "Jeda setelah transaksi selesai.",
      "Pausing after a completed trade.",
    ),
    waitH1: t(
      `Menunggu candle H1 tutup pukul ${clockTime(next)} (${countdown((next ?? now) - now, en)}).`,
      `Waiting for the H1 candle to close at ${clockTime(next)} (${countdown((next ?? now) - now, en)}).`,
    ),
    checkH1: t(
      "Candle H1 baru tutup. Sedang diperiksa.",
      "The H1 candle just closed. Checking it now.",
    ),
  };
  const checks =
    h1 && m15 && s.connected
      ? [
          ...conditions(h1, m15),
          ...(p?.fits !== undefined ? [{ key: "room", ok: p.fits }] : []),
        ]
      : null;
  const held = a.plan?.validation.reason;
  const refused = p?.kind === "plan" && !a.plan?.validation.approved;
  const names: Record<string, string> = {
    trend: t(
      `Tren H1: ${dir(h1?.direction)}`,
      `H1 trend: ${dir(h1?.direction)}`,
    ),
    timing: t(
      `M15 searah H1: M15 ${dir(m15?.direction)}`,
      `M15 agrees with H1: M15 ${dir(m15?.direction)}`,
    ),
    rsiH1: `RSI H1 ${number(h1?.rsi, 1)} ${h1?.direction === 1 ? "> 50" : h1?.direction === -1 ? "< 50" : ""}`,
    rsiM15: `RSI M15 ${number(m15?.rsi, 1)} ${h1?.direction === 1 ? "> 50" : h1?.direction === -1 ? "< 50" : ""}`,
    fresh: t("Harga belum jenuh", "Price not exhausted"),
    room: !p
      ? ""
      : (p.room ?? 0) <= 0
        ? t("Ruang ke TP: terbuka", "Room to TP: open")
        : t(
            `Ruang ke TP: ada ${number(p.room, 1)} pip, perlu ${number(pips(p.entry, p.target), 1)} pip`,
            `Room to TP: ${number(p.room, 1)} pips available, ${number(pips(p.entry, p.target), 1)} needed`,
          ),
  };
  const last = a.decided;
  const kind =
    p &&
    {
      position: t("Terpasang di MT5", "Set on the MT5 position"),
      paper: t("Posisi simulasi", "Simulated position"),
      plan: refused
        ? t("Rencana ditolak, tidak dikirim", "Plan refused, not sent")
        : t("Rencana order", "Planned order"),
      estimate: t(
        `Perkiraan bila sinyal ${side(p.side)} muncul sekarang`,
        `Estimate if a ${side(p.side)} signal appeared now`,
      ),
    }[p.kind];
  return (
    <div className={"run-status run-" + head.tone} data-run={run}>
      <div className="run-head" role="status">
        <span className="run-lamp" aria-hidden="true" />
        <strong className="run-title">{pick(head.title)}</strong>
        <span>
          {pick(head.note)}
          {run === "running" && a.session
            ? t(" Sejak ", " Since ") + localTime(a.session.since) + "."
            : ""}
        </span>
      </div>
      {run !== "unknown" && (
        <>
          <div className="run-rows">
            <div>
              <small>{t("Sedang apa sekarang", "What it is doing now")}</small>
              <b>
                {active || a.managed
                  ? nowText[act]
                  : run === "stopped" || run === "prepared"
                    ? t(
                        "Memantau saja, tanpa order.",
                        "Watching only, no orders.",
                      )
                    : pick(head.note)}
              </b>
            </div>
            <div>
              <small>
                {t("Keputusan H1 terakhir", "Last H1 decision")}
                {last ? " · " + clockTime(last.at) : ""}
              </small>
              <b>
                {!last
                  ? "—"
                  : last.state === "ENTRY_SUBMITTED"
                    ? t("Order dikirim", "Order sent")
                    : t("Tidak masuk: ", "No entry: ") +
                      (reasons[last.reason]
                        ? pick(reasons[last.reason])
                        : last.reason)}
              </b>
            </div>
            <div>
              <small>{t("Posisi terbuka", "Open position")}</small>
              <b>
                {a.managed || s.paper?.position
                  ? p && (p.kind === "position" || p.kind === "paper")
                    ? `${side(p.side)} ${number(a.managed ? s.demo?.volume : s.paper?.position?.volume)} lot · P/L ${money((s.workspace.monitor as { floating?: number } | null)?.floating)} USD`
                    : t("Ada, menunggu data MT5", "Yes, waiting for MT5 data")
                  : s.connected && s.demo?.positions
                    ? t(
                        "Ada posisi lain, bukan milik aplikasi",
                        "Another position, not from this application",
                      )
                    : s.connected
                      ? t("Tidak ada", "None")
                      : "—"}
              </b>
            </div>
          </div>
          <div className="run-levels" data-kind={p?.kind ?? "none"}>
            <h3>
              Stop Loss / Take Profit
              {kind && (
                <span className={p?.missing ? "run-bad" : "run-tag"}>
                  {kind}
                  {old
                    ? t(" · terakhir dikonfirmasi ", " · last confirmed ") +
                      clockTime(old.at)
                    : ""}
                </span>
              )}
            </h3>
            {p ? (
              <>
                {p.missing && (
                  <p className="run-bad" role="alert">
                    {t(
                      "SL atau TP belum terpasang di MT5. Periksa posisi di tab Trade sekarang.",
                      "SL or TP is missing on MT5. Check the position in the Trade tab now.",
                    )}
                  </p>
                )}
                <div className="run-prices">
                  <div className="run-sl">
                    <small>Stop Loss (SL)</small>
                    <b>{p.stop ? price(p.stop) : t("KOSONG", "MISSING")}</b>
                    <span>
                      {p.stop ? number(pips(p.entry, p.stop), 1) + " pip" : "—"}
                    </span>
                  </div>
                  <div>
                    <small>
                      {side(p.side)} · {t("Harga masuk", "Entry")}
                    </small>
                    <b>{price(p.entry)}</b>
                    <span>
                      {p.stop && p.target
                        ? "R/R 1 : " +
                          number(
                            pips(p.entry, p.target) / pips(p.entry, p.stop),
                            2,
                          )
                        : "—"}
                    </span>
                  </div>
                  <div className="run-tp">
                    <small>Take Profit (TP)</small>
                    <b>{p.target ? price(p.target) : t("KOSONG", "MISSING")}</b>
                    <span>
                      {p.target
                        ? number(pips(p.entry, p.target), 1) + " pip"
                        : "—"}
                    </span>
                  </div>
                </div>
                {refused && held && (
                  <p className="run-bad">
                    {t("Alasan ditolak: ", "Refused because: ")}
                    {reasons[held] ? pick(reasons[held]) : held}
                  </p>
                )}
                {p.kind === "estimate" && (
                  <p className="muted small">
                    {t(
                      "Belum ada order. Angka ini bergerak mengikuti harga dan ATR, dan dikunci saat order dikirim.",
                      "No order yet. These numbers follow price and ATR, and are fixed when an order is sent.",
                    )}
                  </p>
                )}
              </>
            ) : (
              <p className="muted">
                {a.managed
                  ? t(
                      "Menunggu MT5 mengonfirmasi SL dan TP posisi ini.",
                      "Waiting for MT5 to confirm this position's SL and TP.",
                    )
                  : t(
                      "Belum bisa dihitung: menunggu harga terverifikasi dan arah tren H1 yang jelas.",
                      "Not available yet: waiting for a verified quote and a clear H1 trend.",
                    )}
              </p>
            )}
          </div>
          {checks && !a.managed && a.signal.source !== "mermaid" && (
            <div className="run-checks">
              <small>
                {t(
                  `Syarat entri saat ini: ${checks.filter((x) => x.ok).length} dari ${checks.length}`,
                  `Entry conditions now: ${checks.filter((x) => x.ok).length} of ${checks.length}`,
                )}
              </small>
              <ul>
                {checks.map((x) => (
                  <li key={x.key} className={x.ok ? "ok" : "no"}>
                    <span aria-hidden="true">{x.ok ? "✓" : "✗"}</span>{" "}
                    <span className="sr-only">
                      {x.ok ? t("terpenuhi", "met") : t("belum", "not met")}
                    </span>
                    {names[x.key]}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <BacktestCard en={en} />
        </>
      )}
    </div>
  );
}
