// Economic calendar for USD and EUR. Pure helpers plus file access; the only
// network request is refresh(), which reads one public weekly schedule.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { root } from "./config.js";

export type Tier = "high" | "medium";
export type NewsEvent = {
  at: number; // UTC ms
  currency: "USD" | "EUR";
  name: string;
  tier: Tier;
};
export const NEWS_WINDOW_MS = 1800000;
const H = 3600000;

// Named releases only. A provider's own impact label is not used, because it
// changes over time for the same release.
const RULES: [NewsEvent["currency"], RegExp, string, Tier][] = [
  ["USD", /^Non-Farm Employment Change$/i, "NFP", "high"],
  ["USD", /^(Core )?CPI [my]\/[my]$/i, "CPI", "high"],
  ["USD", /^(Federal Funds Rate|FOMC Statement)$/i, "FOMC", "high"],
  ["USD", /^FOMC Press Conference$/i, "FOMC press conference", "high"],
  [
    "EUR",
    /^(Main Refinancing Rate|Monetary Policy Statement)$/i,
    "ECB",
    "high",
  ],
  ["EUR", /^ECB Press Conference$/i, "ECB press conference", "high"],
  ["USD", /^Unemployment Claims$/i, "Jobless Claims", "medium"],
  ["USD", /^(Core )?Retail Sales m\/m$/i, "Retail Sales", "medium"],
  ["USD", /^(Advance|Prelim|Final) GDP q\/q$/i, "GDP", "medium"],
  ["USD", /^ISM (Manufacturing|Services) PMI$/i, "ISM", "medium"],
  ["EUR", /^(Core )?CPI Flash Estimate y\/y$/i, "Euro CPI", "medium"],
  ["EUR", /Flash (Manufacturing|Services) PMI$/i, "Euro PMI", "medium"],
  ["EUR", /^ECB President Lagarde Speaks$/i, "Lagarde", "medium"],
];
export function named(currency: string, title: string) {
  const hit = RULES.find((r) => r[0] === currency && r[1].test(title.trim()));
  return hit ? { currency: hit[0], name: hit[2], tier: hit[3] } : null;
}

// Local release time to UTC, including daylight saving time.
const zones = new Map<string, Intl.DateTimeFormat>();
function zoneOffset(t: number, tz: string) {
  let f = zones.get(tz);
  if (!f)
    zones.set(
      tz,
      (f = new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        hourCycle: "h23",
        year: "numeric",
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "numeric",
      })),
    );
  const p = Object.fromEntries(
    f.formatToParts(t).map((x) => [x.type, Number(x.value)]),
  );
  return (
    Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) -
    Math.floor(t / 60000) * 60000
  );
}
export function localToUtc(date: string, time: string, tz: string) {
  const wall = Date.parse(`${date}T${time}:00Z`);
  if (!Number.isFinite(wall)) throw Error("INVALID_DATE");
  return wall - zoneOffset(wall - zoneOffset(wall, tz), tz);
}

// The broker clock is UTC+2 in winter and UTC+3 in European summer time.
export function brokerOffset(utc: number) {
  const y = new Date(utc).getUTCFullYear();
  const change = (month: number) => {
    const last = new Date(Date.UTC(y, month + 1, 0));
    return Date.UTC(y, month, last.getUTCDate() - last.getUTCDay(), 1);
  };
  return utc >= change(2) && utc < change(9) ? 3 * H : 2 * H;
}
// One session offset cannot describe years of history. Use the season of each
// bar when the broker follows that pattern today, and the fixed offset if not.
export const toUtc = (sessionOffset: number, latestRaw: number) =>
  brokerOffset(latestRaw - sessionOffset) === sessionOffset
    ? (raw: number) => raw - brokerOffset(raw - 2 * H)
    : (raw: number) => raw - sessionOffset;

// Events are sorted. Returns the blocking release closest to t, or null.
export function newsNear(
  events: NewsEvent[],
  t: number,
  tiers: Tier[] = ["high"],
  window = NEWS_WINDOW_MS,
): NewsEvent | null {
  let a = 0,
    z = events.length;
  while (a < z) {
    const m = (a + z) >> 1;
    if (events[m].at < t - window) a = m + 1;
    else z = m;
  }
  let best: NewsEvent | null = null;
  for (; a < events.length && events[a].at <= t + window; a++)
    if (
      tiers.includes(events[a].tier) &&
      (!best || Math.abs(events[a].at - t) < Math.abs(best.at - t))
    )
      best = events[a];
  return best;
}

export function merge(...lists: NewsEvent[][]) {
  const seen = new Map<string, NewsEvent>();
  for (const e of lists.flat()) seen.set(e.at + e.currency + e.name, e);
  return [...seen.values()].sort(
    (a, b) => a.at - b.at || a.name.localeCompare(b.name),
  );
}
export type Calendar = {
  version: 1;
  created: number;
  checked: number | null; // last successful weekly schedule
  weekFrom: number | null;
  weekTo: number | null;
  error?: string | null;
  events: NewsEvent[];
};
const file = () => join(root, "news", "calendar.json");
let cached: { stamp: number; value: Calendar } | null = null;
export function readCalendar(): Calendar | null {
  try {
    const st = statSync(file());
    if (st.size > 5000000) return null;
    if (cached?.stamp === st.mtimeMs) return cached.value;
    const c = JSON.parse(readFileSync(file(), "utf8")) as Calendar;
    if (c.version !== 1 || !Array.isArray(c.events)) return null;
    cached = { stamp: st.mtimeMs, value: c };
    return c;
  } catch {
    return null;
  }
}
export function writeCalendar(c: Calendar) {
  mkdirSync(join(root, "news"), { recursive: true });
  const tmp = file() + "." + process.pid + ".tmp";
  writeFileSync(tmp, JSON.stringify(c));
  renameSync(tmp, file());
  cached = null;
}

export const WEEKLY_URL =
  "https://nfs.faireconomy.media/ff_calendar_thisweek.json";
export function parseWeek(rows: unknown): NewsEvent[] {
  if (!Array.isArray(rows) || rows.length > 2000) throw Error("NEWS_SCHEMA");
  return rows.flatMap((r) => {
    const at = Date.parse(String(r?.date));
    const hit = named(String(r?.country), String(r?.title ?? ""));
    return hit && Number.isFinite(at) ? [{ at, ...hit }] : [];
  });
}
// Dashboard view: what is coming, and whether a big release is close now.
export function newsStatus(now = Date.now()) {
  const c = readCalendar(),
    events = c?.events ?? [];
  return {
    available: events.length > 0,
    checked: c?.checked ?? null,
    error: c?.error ?? null,
    minutes: NEWS_WINDOW_MS / 60000,
    near: newsNear(events, now),
    next: events
      .filter((e) => e.at > now - NEWS_WINDOW_MS && e.at < now + 14 * 24 * H)
      .slice(0, 40),
  };
}

let running: Promise<Calendar> | null = null;
export function refresh(get: typeof fetch = fetch, now = Date.now()) {
  running ??= (async () => {
    const old: Calendar = readCalendar() ?? {
      version: 1,
      created: now,
      checked: null,
      weekFrom: null,
      weekTo: null,
      events: [],
    };
    try {
      const r = await get(WEEKLY_URL, {
        signal: AbortSignal.timeout(15000),
        redirect: "error",
      });
      if (!r.ok) throw Error("NEWS_HTTP_" + r.status);
      const text = await r.text();
      if (text.length > 1000000) throw Error("NEWS_SCHEMA");
      const rows = JSON.parse(text) as { date?: string }[],
        fresh = parseWeek(rows);
      const stamps = rows.map((x) => Date.parse(String(x.date)));
      if (!stamps.length || !stamps.every(Number.isFinite))
        throw Error("NEWS_SCHEMA");
      const from = Math.min(...stamps),
        to = Math.max(...stamps);
      // The weekly schedule is newer than the archive for the same releases.
      const names = new Set(fresh.map((e) => e.currency + e.name));
      const next: Calendar = {
        version: 1,
        created: old.created,
        checked: now,
        weekFrom: from,
        weekTo: to,
        error: null,
        events: merge(
          old.events.filter(
            (e) => e.at < from || e.at > to || !names.has(e.currency + e.name),
          ),
          fresh,
        ),
      };
      writeCalendar(next);
      return next;
    } catch (e) {
      const next = {
        ...old,
        error: (e instanceof Error ? e.message : "NEWS_FAILED").slice(0, 80),
      };
      if (existsSync(file())) writeCalendar(next);
      return next;
    }
  })().finally(() => (running = null));
  return running;
}
