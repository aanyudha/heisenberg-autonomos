// US first-release values for the Mermaid judge (owner approved automatic updates,
// 1 Jan 2027). For each named USD release in the news schedule that has already
// happened, reads the data as first published that day from ALFRED (public, no key,
// no personal data in the request) and appends it to
// <root>/news/raw/fred-first-release.json. A failed check keeps the old data and
// records the error; nothing here touches trading.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { root } from "./config.js";
import { readCalendar } from "./news.js";

export const SERIES: Record<string, string> = {
  "Jobless Claims": "ICSA",
  NFP: "PAYEMS",
  CPI: "CPIAUCSL",
  "Retail Sales": "RSAFS",
  GDP: "GDPC1",
};
const URL = "https://alfred.stlouisfed.org/graph/alfredgraph.csv";
const H = 3600000;
const DAY = 24 * H;
// ALFRED needs some time after 08:30 ET to publish the day's vintage.
const SETTLE = 2 * H;
// Older gaps are not back-filled automatically.
const LOOKBACK = 45 * DAY;

export type Row = {
  at: number;
  release: string;
  period?: string;
  value?: number;
  prev_period?: string;
  prev?: number;
  missing?: boolean;
};
export type Releases = {
  source: string;
  created: number;
  checked?: number | null;
  error?: string | null;
  errorAt?: number | null;
  series: Record<string, { id: string; rows: Row[] }>;
};

export const releasesFile = () =>
  join(root, "news", "raw", "fred-first-release.json");

export function readReleases(): Releases | null {
  try {
    const f = releasesFile();
    if (!existsSync(f)) return null;
    return JSON.parse(readFileSync(f, "utf8")) as Releases;
  } catch {
    return null;
  }
}
function write(r: Releases) {
  const f = releasesFile();
  mkdirSync(dirname(f), { recursive: true });
  const tmp = f + "." + process.pid + ".tmp";
  writeFileSync(tmp, JSON.stringify(r, null, 1));
  renameSync(tmp, f);
}
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** First and previous observation of a series as published on `date` (YYYY-MM-DD). */
export function parseVintage(csv: string, id: string, date: string) {
  const lines = csv.trim().split(/\r?\n/);
  const head = (lines[0] ?? "").split(",");
  const col = head.indexOf(`${id}_${date.replaceAll("-", "")}`);
  if (col < 0) return null;
  const obs = lines
    .slice(1)
    .map((l) => l.split(","))
    .filter((c) => c[col] !== undefined && c[col] !== "" && c[col] !== ".")
    .map((c) => [c[0], Number(c[col])] as const)
    .filter(([p, v]) => /^\d{4}-\d{2}-\d{2}$/.test(p) && Number.isFinite(v));
  if (obs.length < 2) return null;
  const [p0, v0] = obs[obs.length - 2];
  const [p1, v1] = obs[obs.length - 1];
  return { period: p1, value: v1, prev_period: p0, prev: v0 };
}

let running: Promise<{ added: number; error: string | null }> | null = null;
export function updateReleases(get: typeof fetch = fetch, now = Date.now()) {
  running ??= (async () => {
    const r: Releases = readReleases() ?? {
      source: "ALFRED first release (alfred.stlouisfed.org)",
      created: now,
      series: {},
    };
    const events = readCalendar()?.events ?? [];
    let added = 0;
    let error: string | null = null;
    for (const [name, id] of Object.entries(SERIES)) {
      const s = (r.series[name] ??= { id, rows: [] });
      const done = s.rows.filter((x) => !x.missing);
      const last = done.reduce((m, x) => Math.max(m, x.at), 0);
      const lastPeriod = done.find((x) => x.at === last)?.period;
      const due = [
        ...new Set(
          events
            .filter(
              (e) =>
                e.currency === "USD" &&
                e.name === name &&
                e.at > last &&
                e.at <= now - SETTLE &&
                e.at >= now - LOOKBACK,
            )
            .map((e) => e.at),
        ),
      ].sort((a, b) => a - b);
      for (const at of due) {
        const date = day(at);
        const cosd = day(at - (id === "GDPC1" ? 400 : 200) * DAY);
        const q = `?id=${id}&cosd=${cosd}&vintage_date=${date}`;
        try {
          const res = await get(URL + q, {
            headers: { "User-Agent": "research-client/1.0" },
            signal: AbortSignal.timeout(60000),
            redirect: "error",
          });
          if (!res.ok) throw Error("HTTP_" + res.status);
          const text = await res.text();
          if (text.length > 2_000_000) throw Error("TOO_LARGE");
          const v = parseVintage(text, id, date);
          // Same period as the last saved release: the new vintage is not out yet.
          if (!v || v.period === lastPeriod) continue;
          s.rows = s.rows.filter((x) => x.at !== at);
          s.rows.push({ at, release: date, ...v });
          s.rows.sort((a, b) => a.at - b.at);
          added++;
        } catch (e) {
          error =
            `${name}: ${e instanceof Error ? e.message : String(e)}`.slice(
              0,
              160,
            );
          break;
        }
      }
    }
    if (error) {
      r.error = error;
      r.errorAt = now;
    } else {
      r.checked = now;
      r.error = null;
    }
    write(r);
    return { added, error };
  })().finally(() => {
    running = null;
  });
  return running;
}
