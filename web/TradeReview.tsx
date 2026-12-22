import React, { useCallback, useEffect, useRef, useState } from "react";
import type { tradeReview } from "../src/trade-review.js";
import { Section, EmptyState, DataTable } from "./ui.js";
import { tr, localTime, money } from "./utils.js";

type View = ReturnType<typeof tradeReview>;
type Row = View["rows"][number];

// Closed demo orders, manual and automatic, next to what Large Language
// Mermaid predicted for the same hour. Reading only: nothing here trains
// Mermaid or changes a risk limit.
const lessons: Record<string, [string, string]> = {
  noPrediction: [
    "Tidak ada tebakan Mermaid untuk jam ini.",
    "No Mermaid prediction for this hour.",
  ],
  mermaidAgreed: [
    "Mermaid juga memilih arah ini. Hasil pasarnya belum selesai diperiksa.",
    "Mermaid chose this side too. The market result is not checked yet.",
  ],
  mermaidDiffered: [
    "Mermaid tidak memilih arah ini. Hasil pasarnya belum selesai diperiksa.",
    "Mermaid did not choose this side. The market result is not checked yet.",
  ],
  noMove: [
    "Pasar tidak memberi gerak 2R ke arah mana pun. Jam seperti ini lebih baik tidak masuk.",
    "The market gave no 2R move either way. Hours like this are better skipped.",
  ],
  stopFirst: [
    "Arahnya benar menurut candle, tetapi SL kena lebih dulu. SL terlalu dekat atau masuk terlalu cepat.",
    "The direction was right by the candles, but the stop was hit first. The stop was too close or the entry too early.",
  ],
  wrongWayMermaidRight: [
    "Pasar bergerak berlawanan, dan Mermaid sudah memilih arah yang benar.",
    "The market went the other way, and Mermaid had chosen the right side.",
  ],
  wrongWayMermaidWaited: [
    "Pasar bergerak berlawanan. Mermaid memilih menunggu.",
    "The market went the other way. Mermaid chose to wait.",
  ],
  wrongWayBoth: [
    "Pasar bergerak berlawanan, dan Mermaid juga salah arah.",
    "The market went the other way, and Mermaid was wrong too.",
  ],
};
const sideName = (x: number) => (x === 1 ? "BUY" : "SELL");
export function TradeReview({ en }: { en: boolean }) {
  const t = (id: string, eng: string) => tr(en, id, eng);
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  const read = useCallback(
    async (post = false) => {
      try {
        const res = await fetch(
          post ? "/api/trades/refresh" : "/api/trades",
          post ? { method: "POST" } : undefined,
        );
        if (!res.ok) throw Error();
        const body = (await res.json()) as View;
        if (!alive.current) return;
        setView(body);
        setError("");
      } catch {
        if (alive.current)
          setError(
            post
              ? t(
                  "Riwayat MT5 belum bisa dibaca. Pastikan MT5 tersambung, lalu coba lagi.",
                  "MT5 history could not be read. Check that MT5 is connected and try again.",
                )
              : t("Data belum tersedia.", "Data unavailable."),
          );
      }
    },
    [en],
  );
  useEffect(() => {
    alive.current = true;
    void read();
    return () => {
      alive.current = false;
    };
  }, [read]);
  const rows = view?.rows ?? [];
  const mermaid = (r: Row) =>
    r.mermaid
      ? `${r.mermaid.action}${r.mermaid.confidence != null ? ` ${Math.round(r.mermaid.confidence * 100)}%` : ""}`
      : "—";
  const losses = rows.filter((r) => r.profit < 0);
  const agree = rows.filter(
    (r) => r.mermaid && r.mermaid.action === sideName(r.side),
  );
  return (
    <Section
      title={t("Order vs tebakan Mermaid", "Orders vs Mermaid predictions")}
      subtitle={t(
        "Order demo yang sudah ditutup (manual dan otomatis, 30 hari terakhir) dibandingkan dengan tebakan Large Language Mermaid pada jam yang sama. Hanya untuk dibaca: tidak mengubah cara Mermaid belajar atau batas risiko.",
        "Closed demo orders (manual and automatic, last 30 days) next to Large Language Mermaid's prediction for the same hour. Reading only: it changes neither how Mermaid learns nor any risk limit.",
      )}
      action={
        <button
          className="secondary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await read(true);
            setBusy(false);
          }}
        >
          {busy
            ? t("Membaca MT5…", "Reading MT5…")
            : t("Perbarui dari MT5", "Refresh from MT5")}
        </button>
      }
    >
      {error && <p className="muted small">{error}</p>}
      {rows.length === 0 ? (
        <EmptyState
          title={
            view?.at
              ? t("Belum ada order tertutup.", "No closed orders yet.")
              : t(
                  "Tekan Perbarui dari MT5 untuk membaca order demo.",
                  "Press Refresh from MT5 to read the demo orders.",
                )
          }
        />
      ) : (
        <>
          <p className="trade-review-summary">
            {t(
              `${rows.length} order, ${losses.length} rugi. Mermaid memilih arah yang sama pada ${agree.length} order.`,
              `${rows.length} orders, ${losses.length} losses. Mermaid chose the same side on ${agree.length}.`,
            )}
          </p>
          <DataTable
            headers={[
              t("Dibuka", "Opened"),
              t("Asal", "Source"),
              t("Arah", "Side"),
              "Lot",
              t("Laba/rugi", "Net P/L"),
              "Mermaid",
              t("Pasar sebenarnya", "Market result"),
              t("Pelajaran", "Lesson"),
            ]}
            rows={rows.map((r) => [
              localTime(r.openedAt),
              r.source === "manual"
                ? t("Manual (Anda)", "Manual (you)")
                : r.source === "auto"
                  ? t("Otomatis", "Automatic")
                  : t("Lainnya", "Other"),
              sideName(r.side),
              r.volume.toFixed(2),
              <span
                key="p"
                className={r.profit >= 0 ? "value-pos" : "value-neg"}
              >
                {money(r.profit)}
              </span>,
              mermaid(r),
              r.mermaid?.truth ?? "—",
              r.lesson ? t(...lessons[r.lesson]) : "—",
            ])}
          />
          <p className="muted small">
            {t(
              "Pasar sebenarnya: arah yang lebih dulu mencapai target 2R sebelum SL 1,5 ATR, sesuai cara Mermaid dinilai. SKIP berarti tidak ada arah yang mencapainya.",
              "Market result: the side that reached a 2R target before a 1.5 ATR stop, as Mermaid is graded. SKIP means neither side did.",
            )}
            {view?.at
              ? " " + t("Dibaca", "Read") + " " + localTime(view.at) + "."
              : ""}
          </p>
        </>
      )}
    </Section>
  );
}
