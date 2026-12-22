import React, { useCallback, useEffect, useRef, useState } from "react";
import type { newsStatus } from "../src/news.js";
import { Section, StatusBadge, EmptyState, DataTable } from "./ui.js";
import { tr, localTime } from "./utils.js";

type View = ReturnType<typeof newsStatus>;

// USD and EUR release schedule. Information only: no control here can hold,
// send or change an order.
export function NewsPanel({ en }: { en: boolean }) {
  const t = (id: string, eng: string) => tr(en, id, eng);
  const [view, setView] = useState<View | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  const read = useCallback(async (post = false) => {
    try {
      const res = await fetch(
        post ? "/api/news/refresh" : "/api/news",
        post ? { method: "POST" } : undefined,
      );
      if (!res.ok) throw Error();
      const body = (await res.json()) as View;
      if (!alive.current) return;
      setView(body);
      setFailed(false);
    } catch {
      if (alive.current) setFailed(true);
    }
  }, []);
  useEffect(() => {
    alive.current = true;
    void read();
    const timer = setInterval(() => void read(), 60000);
    return () => {
      alive.current = false;
      clearInterval(timer);
    };
  }, [read]);
  return (
    <Section
      title={t("Jadwal berita USD dan EUR", "USD and EUR news schedule")}
      subtitle={t(
        "Hanya informasi. Demo tidak berhenti dan tidak berubah karena berita.",
        "Information only. The demo does not stop or change because of news.",
      )}
      action={
        view?.near ? (
          <StatusBadge tone="warning">
            {t("Dekat berita besar: ", "Near big news: ")}
            {view.near.name}
          </StatusBadge>
        ) : undefined
      }
      className="news-panel"
    >
      <div className="inline-actions">
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void read(true).finally(() => alive.current && setBusy(false));
          }}
        >
          {busy
            ? t("Memperbarui…", "Updating…")
            : t("Perbarui jadwal sekarang", "Update the schedule now")}
        </button>
        <span className="muted small">
          {t(
            "Diperbarui sendiri setiap 6 jam. Terakhir berhasil: ",
            "Updates itself every 6 hours. Last success: ",
          )}
          {localTime(view?.checked)}
        </span>
      </div>
      {(failed || view?.error) && (
        <p className="warn">
          {t(
            "Pembaruan jadwal gagal. Jadwal di bawah mungkin belum lengkap.",
            "The schedule update failed. The list below may be incomplete.",
          )}
          {view?.error ? ` (${view.error})` : ""}
        </p>
      )}
      {!view ? null : view.next.length === 0 ? (
        <EmptyState
          title={t(
            "Tidak ada jadwal untuk dua minggu ke depan",
            "Nothing scheduled for the next two weeks",
          )}
          detail={
            view.available
              ? undefined
              : t(
                  "Tekan tombol di atas untuk mengambil jadwal.",
                  "Press the button above to fetch the schedule.",
                )
          }
        />
      ) : (
        <DataTable
          caption={t("Dua minggu ke depan", "Next two weeks")}
          headers={[
            t("Waktu", "Time"),
            t("Mata uang", "Currency"),
            t("Berita", "Release"),
            t("Dampak", "Impact"),
          ]}
          rows={view.next.map((e) => [
            localTime(e.at),
            e.currency,
            e.name,
            e.tier === "high" ? t("Besar", "High") : t("Sedang", "Medium"),
          ])}
        />
      )}
    </Section>
  );
}
