import { translateStatus, friendlyError } from "./utils.js";
import React, { useState } from "react";
import type { Action, MermaidStatus } from "../src/mermaid.js";

function date(ms?: number) {
  return ms ? new Date(ms).toISOString().slice(0, 16).replace("T", " ") : "—";
}
export function HistoryPanel({
  s,
  en,
  run,
}: {
  s: MermaidStatus;
  en: boolean;
  run: (a: Action, extra?: Record<string, unknown>) => Promise<void>;
}) {
  const [from, setFrom] = useState(""),
    [to, setTo] = useState("");
  const h = s.history,
    i = s.info;
  if (!h) return null;
  const t = (id: string, eng: string) => (en ? eng : id);
  const running = h.status === "running",
    paused = h.status === "paused",
    busy = !!s.job && !s.job.end;
  const first = Date.parse(from),
    last = Math.min(Date.now(), Date.parse(to) + 86400000);
  const invalid =
    !!(from || to) &&
    !(
      first >= 1000000800000 &&
      last > first &&
      last - first <= 5 * 366 * 86400000 &&
      Date.parse(to) <= Date.now()
    );
  const shortage = Math.max(0, 600 - (i?.rows ?? 0)),
    need = Math.max(0, 350 - (i?.usable ?? 0));
  const missing = Object.entries(i?.missingByFrame ?? {}).sort(
    (a, b) => b[1] - a[1],
  )[0];
  const bottleneck = shortage
    ? "H1"
    : need
      ? missing?.[1]
        ? missing[0]
        : t("Sinkronisasi dan target", "Alignment and targets")
      : (i?.classes.filter((n) => n > 0).length ?? 0) < 2
        ? t("Kelas target", "Target classes")
        : "—";
  const command = (
    a: Action,
    title: string,
    disabled = running || paused,
    extra?: Record<string, unknown>,
  ) => (
    <button
      disabled={!s.enabled || disabled}
      onClick={() => void run(a, extra)}
    >
      {title}
    </button>
  );
  return (
    <section
      className="history"
      aria-label={t("Histori EURUSD", "EURUSD history")}
    >
      <h2>
        {t("Histori EURUSD", "EURUSD history")} ·{" "}
        {translateStatus(h.status, en)}
      </h2>
      <div aria-live="polite">
        {h.frame && h.frame + " · "}
        {h.pages} {t("halaman", "pages")} · {h.added}{" "}
        {t("tambahan kumulatif", "added overall")} · {h.progress}%{" "}
        {t("target lokal", "local target")}{" "}
        <progress value={h.progress} max={100} />
      </div>
      <p>
        {t("Percobaan ulang", "Retries")} {h.retries ?? 0} / 6 ·{" "}
        {t("Berikutnya", "Next")} {date(h.retryAt)} UTC ·{" "}
        {t("Kesalahan terakhir", "Last failure")}{" "}
        {h.lastError ? translateStatus(h.lastError, en) : "—"}
      </p>
      {h.error && (
        <p className="warn" role="alert">
          {t("Aktif", "Active")} · {translateStatus(h.error, en)} ·{" "}
          {friendlyError(h.error, en).next}
        </p>
      )}
      {h.recovered && (
        <p>
          {t("Pulih", "Recovered")} · {date(h.recovered)} UTC
        </p>
      )}
      {h.exhausted.length > 0 && (
        <p className="warn">
          {t(
            "Batas histori terdeteksi. Periksa Max bars in chart",
            "History limit detected. Check Max bars in chart",
          )}{" "}
          · {h.exhausted.join(", ")}
        </p>
      )}
      <p>
        {t("Cakupan bersama setelah pemanasan", "Common window after warm-up")}{" "}
        · {date(h.common?.[0])} → {date(h.common?.[1])} UTC
        <br />
        {t(
          "Proyeksi sesi, bukan bukti DST historis. Pemeriksaan broker mengambil sekitar 7 hari terakhir.",
          "Session projection, historical DST unverified. Probe samples the last week.",
        )}
      </p>
      <div className="coverage">
        {Object.entries(h.targets).map(([f, n]) => {
          const c = h.coverage?.[f];
          return (
            <div key={f}>
              <strong>
                {f} · {h.counts[f] ?? 0} / {n}
              </strong>
              <small>
                {date(c?.first)} → {date(c?.last)} UTC
              </small>
              <small>
                {t("Kurang", "Short")} {Math.max(0, n - (h.counts[f] ?? 0))} ·{" "}
                {t("Pemanasan", "Warm-up")} {f === "H1" ? 200 : 60} ·{" "}
                {t("Uji broker", "Probe")} {h.available?.[f] ?? "—"}
              </small>
              <small>
                {t("Sampel tanpa frame siap", "Samples without ready frame")} ·{" "}
                {i?.missingByFrame?.[f] ?? "—"}
              </small>
            </div>
          );
        })}
      </div>
      <p>
        {t("Sinkronisasi terakhir", "Last sync")} · {date(h.lastSync)} UTC
        <br />
        {t("Berikutnya", "Next")} ·{" "}
        {s.auto && !s.paused && !h.cancelled && !paused
          ? date(h.nextSync) +
            " UTC · " +
            t("saat observasi valid", "on valid observation")
          : t("Manual atau dijeda", "Manual or paused")}
      </p>
      <div className="frames">
        <label>
          {t("Dari UTC", "From UTC")}
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label>
          {t("Sampai UTC", "Through UTC")}
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
      </div>
      <small className={invalid ? "warn" : ""}>
        {t(
          "Kosongkan kedua tanggal untuk target otomatis. Rentang unduhan maksimal lima tahun hingga hari ini.",
          "Leave both dates blank for targets. Download up to five years through today.",
        )}
      </small>
      <div className="frames">
        {command(
          "history-check",
          t("Periksa ketersediaan histori", "Check history availability"),
        )}
        {command(
          "backfill",
          t("Unduh data historis", "Download history"),
          running || paused || invalid,
          from ? { from: first, to: last } : undefined,
        )}
        {command("history-sync", t("Sinkronisasi sekarang", "Sync now"))}
        {command(
          "history-repair",
          t("Lengkapi data yang kurang", "Repair missing data"),
        )}
        {command("backfill-pause", t("Jeda", "Pause"), !running && !h.retryAt)}
        {command(
          "history-resume",
          t("Lanjutkan", "Resume"),
          !paused && h.status !== "error",
        )}
        {command(
          "backfill-cancel",
          t("Batalkan", "Cancel"),
          !running && !paused && h.status !== "error",
        )}
      </div>
      <h2>
        {t("Kualitas dataset", "Dataset quality")} ·{" "}
        {i ? Math.round((i.usable * 100) / Math.max(1, i.rows - 1)) + "%" : "—"}
      </h2>
      <p>
        {t("Layak", "Eligible")} {i?.usable ?? "—"} / 350 · H1 {i?.rows ?? "—"}{" "}
        / 600 · {t("Kelas", "Classes")}{" "}
        {i?.classes.filter((n) => n > 0).length ?? "—"} / 2<br />
        {t("Ditolak", "Rejected")} {i?.rejected ?? "—"} ·{" "}
        {t("Pemanasan", "Warm-up")} {i?.reasons?.warmup ?? "—"} ·{" "}
        {t("Target berikut hilang", "Missing next target")}{" "}
        {i?.reasons?.gap ?? "—"} ·{" "}
        {t("Frame belum siap atau H1 datar", "Unready frame or flat H1")}{" "}
        {i?.reasons?.frames ?? "—"}
        {i?.reasons?.path !== undefined && (
          <>
            {" "}
            ·{" "}
            {t(
              "Trade 6 H1 belum selesai atau melewati jeda sesi",
              "Six-H1 trade still open or across a session gap",
            )}{" "}
            {i.reasons.path}
          </>
        )}
        <br />
        {t("Kendala utama", "Bottleneck")} · {bottleneck} ·{" "}
        {t("Minimal tambahan", "Minimum additional")} {shortage} H1 / {need}{" "}
        {t("sampel layak", "eligible samples")}
      </p>
      <strong>
        {s.trainingReady
          ? s.versions[0]?.data === i?.hash
            ? t(
                "Kandidat tersedia untuk dataset ini.",
                "A candidate already exists for this dataset.",
              )
            : t("Siap dilatih", "Ready to train")
          : t(
              "Belum siap. Lengkapi data lalu validasi.",
              "Not ready. Fill missing data and validate.",
            )}
      </strong>
      <div className="frames">
        {command(
          "validate",
          t("Validasi dataset", "Validate dataset"),
          busy || running,
        )}
        {command(
          "train",
          t("Latih kandidat", "Train candidate"),
          busy ||
            running ||
            !s.trainingReady ||
            s.versions[0]?.data === i?.hash,
        )}
      </div>
    </section>
  );
}
