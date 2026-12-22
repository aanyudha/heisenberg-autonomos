// One-time archive for the backtest: USD and EUR releases with their standard
// local release times. Reads downloaded files in data/news/raw, no network.
//   ff_history.csv   Forex Factory archive to 2025-04-07 (release DATES only;
//                    its clock times are inconsistent)
//   alfred-<id>.txt  official release dates (10 CPI, 50 employment, 180 claims,
//                    9 retail sales, 53 GDP), St. Louis Fed
//   fomc.html        Federal Reserve meeting calendar
import { createReadStream, readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { localToUtc, merge, named, readCalendar, writeCalendar } from "../dist/news.js";
const raw = "data/news/raw/",
  NY = "America/New_York",
  EU = "Europe/Berlin",
  CUT = "2025-04-07";
const events = [];
const add = (date, currency, name, tier) => {
  const ecb = date >= "2022-07-01";
  const clock = {
    NFP: ["08:30", NY], CPI: ["08:30", NY], "Jobless Claims": ["08:30", NY],
    "Retail Sales": ["08:30", NY], GDP: ["08:30", NY], ISM: ["10:00", NY],
    FOMC: ["14:00", NY], "FOMC press conference": ["14:30", NY],
    ECB: [ecb ? "14:15" : "13:45", EU], "ECB press conference": [ecb ? "14:45" : "14:30", EU],
    "Euro CPI": ["11:00", EU], "Euro PMI": ["10:00", EU],
  }[name];
  if (clock) events.push({ at: localToUtc(date, ...clock), currency, name, tier });
};
const from = "2022-01-01";
for await (const line of createInterface({ input: createReadStream(raw + "ff_history.csv") })) {
  const p = line.split(",");
  if (!/^20\d\d-\d\d-\d\dT/.test(p[0]) || p[0] < from) continue;
  const hit = named(p[1], (p[3] ?? "").replaceAll('"', ""));
  if (hit) add(p[0].slice(0, 10), hit.currency, hit.name, hit.tier);
}
const official = (id, name, tier) => {
  for (const d of readFileSync(raw + `alfred-${id}.txt`, "utf8").match(/^20\d\d-\d\d-\d\d/gm))
    if (d > CUT) add(d, "USD", name, tier);
};
official(10, "CPI", "high");
official(50, "NFP", "high");
official(180, "Jobless Claims", "medium");
official(9, "Retail Sales", "medium");
official(53, "GDP", "medium");
// Published 2027 schedule, Bureau of Labor Statistics.
for (const d of ["2027-01-13", "2027-02-11", "2027-03-10"]) add(d, "USD", "CPI", "high");
for (const d of ["2027-01-08", "2027-02-05", "2027-03-05"]) add(d, "USD", "NFP", "high");
const months = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
let year = 0, month = "";
for (const m of readFileSync(raw + "fomc.html", "utf8").matchAll(
  /(20\d\d) FOMC Meetings|fomc-meeting__month[^>]*><strong>([^<]+)|fomc-meeting__date[^>]*>([^<]+)/g)) {
  if (m[1]) year = +m[1];
  if (m[2]) month = m[2];
  if (!m[3] || /notation|unscheduled/i.test(m[3])) continue;
  const day = m[3].match(/(\d+)\D*$/)[1].padStart(2, "0"),
    mm = String(months[month.split("/").at(-1).slice(0, 3)]).padStart(2, "0"),
    date = `${year}-${mm}-${day}`;
  if (date > CUT) for (const n of ["FOMC", "FOMC press conference"]) add(date, "USD", n, "high");
}
// ECB decision days.
for (const d of ["2025-04-17", "2025-06-05", "2025-07-24", "2025-09-11", "2025-10-30", "2025-12-18",
  "2026-02-05", "2026-03-19", "2026-04-30", "2026-06-11", "2026-07-23", "2026-09-10", "2026-10-29", "2026-12-17",
  "2027-02-04", "2027-03-18", "2027-04-29", "2027-06-10", "2027-07-22", "2027-09-09", "2027-10-28", "2027-12-16"])
  for (const n of ["ECB", "ECB press conference"]) add(d, "EUR", n, "high");
const old = readCalendar();
const list = merge(events);
writeCalendar({ version: 1, created: Date.now(), checked: old?.checked ?? null, weekFrom: null, weekTo: null, error: null, events: list });
const by = {};
for (const e of list) ((by[e.name] ??= {})[new Date(e.at).getUTCFullYear()] ??= []).push(e);
console.table(Object.fromEntries(Object.entries(by).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([y, a]) => [y, a.length]))])));
