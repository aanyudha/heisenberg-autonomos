import type { AppState } from "./types.js";
import { checklist } from "./status.js";
import { number } from "./utils.js";

export type ConditionLine = {
  key: string;
  // null: waiting, it cannot be judged yet.
  ok: boolean | null;
  title: string;
  note: string;
};

// One wording for both trading panels, so they can never disagree.
export function conditionLines(
  s: AppState,
  en: boolean,
): ConditionLine[] | null {
  const c = checklist(s);
  if (!c) return null;
  const t = (id: string, eng: string) => (en ? eng : id);
  const { side, h1, m15, room, need } = c;
  const order = side > 0 ? "BUY" : "SELL";
  const dir = (n: number) =>
    n > 0
      ? t("naik", "up")
      : n < 0
        ? t("turun", "down")
        : t("belum jelas", "unclear");
  const limit =
    side > 0
      ? t("perlu di atas 50", "must be above 50")
      : t("perlu di bawah 50", "must be below 50");
  const rsi = (name: string, value: number, ok: boolean | null) => ({
    title: `RSI ${name}: ${number(value, 1)}` + (side ? ` (${limit})` : ""),
    note:
      ok === null
        ? t(
            "Dinilai setelah tren H1 jelas: BUY perlu di atas 50, SELL perlu di bawah 50.",
            "Judged once the H1 trend is clear: BUY needs above 50, SELL needs below 50.",
          )
        : ok
          ? t(
              `Tenaga harga mendukung ${order}.`,
              `Price momentum supports ${order}.`,
            )
          : t(
              `Tenaga harga belum mendukung ${order}.`,
              `Price momentum does not support ${order} yet.`,
            ),
  });
  const text: Record<string, { title: string; note: string }> = {
    trend: {
      title: t(`Tren H1: ${dir(side)}`, `H1 trend: ${dir(side)}`),
      note: side
        ? t(
            `Jadi yang dicari sekarang hanya ${order}.`,
            `So only ${order} is considered now.`,
          )
        : (h1.fast < h1.slow
            ? t(
                "Rata-rata harga masih mengarah turun, tetapi harga terakhir tidak ikut turun.",
                "The average price still points down, but the latest price does not follow it.",
              )
            : h1.fast > h1.slow
              ? t(
                  "Rata-rata harga masih mengarah naik, tetapi harga terakhir tidak ikut naik.",
                  "The average price still points up, but the latest price does not follow it.",
                )
              : t(
                  "Rata-rata harga sedang datar.",
                  "The average price is flat.",
                )) +
          t(
            " Karena itu sistem belum memilih BUY atau SELL dan menunggu.",
            " So the system chooses neither BUY nor SELL and waits.",
          ),
    },
    timing: {
      title: t(
        `M15 searah H1: M15 ${dir(m15.direction)}, H1 ${dir(side)}`,
        `M15 agrees with H1: M15 ${dir(m15.direction)}, H1 ${dir(side)}`,
      ),
      note: !side
        ? t(
            "Belum bisa dibandingkan karena tren H1 belum jelas.",
            "Cannot be compared while the H1 trend is unclear.",
          )
        : m15.direction === side
          ? t(
              "Gerak jangka pendek sudah searah.",
              "The short-term move goes the same way.",
            )
          : t(
              "Gerak jangka pendek belum searah, jadi menunggu.",
              "The short-term move does not go the same way yet, so it waits.",
            ),
    },
    fresh:
      h1.exhaustion || m15.exhaustion
        ? {
            title: t(
              "Jarak gerak harga: sudah terlalu jauh",
              "Price move: already too far",
            ),
            note: t(
              "Rawan berbalik, jadi tidak ikut masuk sekarang.",
              "It may turn back, so there is no entry now.",
            ),
          }
        : {
            title: t(
              "Jarak gerak harga: masih wajar",
              "Price move: still normal",
            ),
            note: t(
              "Harga belum bergerak terlalu jauh.",
              "Price has not moved too far.",
            ),
          },
    room:
      room === null || need === null
        ? {
            title: t(
              "Ruang ke TP: belum bisa dihitung",
              "Room to TP: cannot be calculated yet",
            ),
            note: side
              ? t(
                  "Menunggu data harga dari MT5.",
                  "Waiting for price data from MT5.",
                )
              : t(
                  "Menunggu tren H1 jelas supaya arah TP diketahui.",
                  "Waiting for a clear H1 trend to know the TP direction.",
                ),
          }
        : {
            title:
              room <= 0
                ? t("Ruang ke TP: terbuka", "Room to TP: open")
                : t(
                    `Ruang ke TP: ada ${number(room, 1)} pip, perlu ${number(need, 1)} pip`,
                    `Room to TP: ${number(room, 1)} pips available, ${number(need, 1)} needed`,
                  ),
            note:
              c.items.at(-1)!.ok === false && (room <= 0 || room >= need)
                ? t(
                    "TP terlalu jauh dibanding gerak harga H1 yang wajar.",
                    "TP is too far for a normal H1 move.",
                  )
                : room <= 0
                  ? side > 0
                    ? t(
                        "Harga sudah melewati resistance H1.",
                        "Price is already past H1 resistance.",
                      )
                    : t(
                        "Harga sudah melewati support H1.",
                        "Price is already past H1 support.",
                      )
                  : side > 0
                    ? t(
                        "Jarak dari harga sekarang ke resistance H1.",
                        "Distance from the current price to H1 resistance.",
                      )
                    : t(
                        "Jarak dari harga sekarang ke support H1.",
                        "Distance from the current price to H1 support.",
                      ),
          },
  };
  return c.items.map(({ key, ok }) => ({
    key,
    ok,
    ...(key === "rsiH1"
      ? rsi("H1", h1.rsi, ok)
      : key === "rsiM15"
        ? rsi("M15", m15.rsi, ok)
        : text[key]),
  }));
}
export const mark = (ok: boolean | null) =>
  ok === null ? "–" : ok ? "✓" : "✗";
export const markText = (ok: boolean | null, en: boolean) =>
  ok === null
    ? en
      ? "waiting"
      : "menunggu"
    : ok
      ? en
        ? "met"
        : "terpenuhi"
      : en
        ? "not met"
        : "belum terpenuhi";
