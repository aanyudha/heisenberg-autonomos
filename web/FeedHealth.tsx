import { label } from "../src/messages.js";
import type { AppState } from "./types.js";
import { localTime } from "./utils.js";

export function FeedHealth({ state, en }: { state: AppState; en: boolean }) {
  const feed = state.feed,
    q = feed?.last;
  if (!feed || !q) return null;
  const t = (a: string, b: string) => (en ? a : b);
  const now = Date.now();
  const ms = (v?: number) => (v === undefined ? "—" : Math.round(v) + " ms");
  const yes = (x?: boolean | null) =>
    x == null ? "—" : x ? t("Yes", "Ya") : t("No", "Tidak");
  const reason = [...q.reasons, ...(feed.storageError ? ["STORAGE"] : [])]
    .map((x) => label(x, en))
    .join(" · ");
  const age = (at?: number) => ms(at === undefined ? undefined : now - at);
  const status =
    reason ||
    (now - q.at > 10000
      ? label("POLL_DELAY", en)
      : q.tickAt !== undefined && now - q.tickAt > 10000
        ? label("STALE", en)
        : q.heartbeatAt !== undefined && now - q.heartbeatAt > 12000
          ? label("HEARTBEAT_EXPIRED", en)
          : q.unchanged
            ? label("NO_NEW_TICK", en)
            : q.verified
              ? t("Verified", "Terverifikasi")
              : t("Verifying", "Memverifikasi"));
  const rows = [
    [
      t("Maintenance", "Pemeliharaan"),
      state.reliability?.rows.some(
        (i) =>
          i.source === "maintenance" &&
          ["ACTIVE", "RECOVERING"].includes(i.status),
      )
        ? t("Failed", "Gagal")
        : t("No active incident", "Tidak ada insiden aktif"),
    ],
    [t("Broker connected", "Broker terhubung"), yes(state.brokerConnected)],
    [
      t("Terminal available", "Terminal tersedia"),
      yes(state.terminalAvailable),
    ],
    [t("Session open at poll", "Sesi aktif saat pemeriksaan"), yes(q.session)],
    [
      t("Clock / charts valid at poll", "Jam / grafik valid saat pemeriksaan"),
      yes(q.clock) + " / " + yes(q.charts),
    ],
    [t("Tick age", "Usia tick"), age(q.tickAt)],
    [t("Heartbeat age", "Usia heartbeat"), age(q.heartbeatAt)],
    [
      t("Broker UTC offset", "Selisih UTC broker"),
      q.offset === undefined ? "—" : q.offset + " s",
    ],
    [
      t("Last verified observation", "Observasi terverifikasi terakhir"),
      feed.lastVerified ? localTime(feed.lastVerified) : "—",
    ],
    [t("Latest poll", "Pemeriksaan terakhir"), localTime(q.at)],
    [
      t("Duration / interval", "Durasi / interval"),
      ms(q.durationMs) + " / " + ms(q.intervalMs),
    ],
    [
      t("Bridge / worker", "Bridge / proses Python"),
      ms(q.bridgeMs) + " / " + ms(q.workerMs),
    ],
    [
      t("Charts / bars", "Grafik / candle"),
      ms(q.chartsMs) + " / " + ms(q.barsMs),
    ],
    [
      t("Scheduler delay / skips", "Keterlambatan / terlewat"),
      ms(q.lateMs) + " / " + q.busySkips,
    ],
    [t("WebSocket delivery", "Pengiriman WebSocket"), ms(state.streamMs)],
    [t("Dashboard request", "Permintaan dasbor"), ms(state.stateMs)],
    [t("Consecutive failures", "Kegagalan beruntun"), feed.consecutive],
    [t("Recoveries this run", "Pemulihan sejak mulai"), feed.recoveries],
  ];
  return (
    <details className="feed-health">
      <summary>
        {t("Feed diagnostics", "Diagnostik data pasar")} · {status}
      </summary>
      <dl className="kv">
        {rows.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
