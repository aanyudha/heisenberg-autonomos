// Economic calendar. Isolated test root, injected fetch, no network.
import { it, expect, beforeEach } from "vitest";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  brokerOffset,
  localToUtc,
  named,
  newsNear,
  newsStatus,
  parseWeek,
  readCalendar,
  refresh,
  toUtc,
  writeCalendar,
  type NewsEvent,
} from "../src/news.js";
import { startLearning, stopLearning } from "../src/llm-run.js";
import { llmLearn } from "../src/llm.js";
import { root } from "../src/config.js";

const H = 3600000;
const nfp = (at: number): NewsEvent => ({
  at,
  currency: "USD",
  name: "NFP",
  tier: "high",
});
beforeEach(() => rmSync(join(root, "news"), { recursive: true, force: true }));

it("classifies named releases only", () => {
  expect(named("USD", "Non-Farm Employment Change")?.tier).toBe("high");
  expect(named("USD", "Unemployment Claims")?.tier).toBe("medium");
  expect(named("GBP", "CPI y/y")).toBeNull();
  expect(named("USD", "ADP Non-Farm Employment Change")).toBeNull();
});
it("converts local release times through daylight saving", () => {
  expect(localToUtc("2026-01-09", "08:30", "America/New_York")).toBe(
    Date.UTC(2026, 0, 9, 13, 30),
  );
  expect(localToUtc("2026-07-02", "08:30", "America/New_York")).toBe(
    Date.UTC(2026, 6, 2, 12, 30),
  );
});
it("uses the season of each history bar", () => {
  // Europe changes on 29 March and 25 October 2026, both at 01:00 UTC.
  expect(brokerOffset(Date.UTC(2026, 2, 29, 0, 59))).toBe(2 * H);
  expect(brokerOffset(Date.UTC(2026, 2, 29, 1))).toBe(3 * H);
  expect(brokerOffset(Date.UTC(2026, 9, 25, 1))).toBe(2 * H);
  const winter = Date.UTC(2026, 11, 21, 12);
  const seasonal = toUtc(2 * H, winter);
  expect(seasonal(Date.UTC(2026, 6, 1, 12))).toBe(Date.UTC(2026, 6, 1, 9));
  expect(seasonal(winter)).toBe(winter - 2 * H);
  // A broker with another clock keeps its measured offset.
  expect(toUtc(0, winter)(Date.UTC(2026, 6, 1, 12))).toBe(
    Date.UTC(2026, 6, 1, 12),
  );
});
it("finds the closest release inside the window, edges included", () => {
  const at = Date.UTC(2026, 11, 4, 13, 30),
    list = [nfp(at), { ...nfp(at + 40 * 60000), name: "CPI" }];
  expect(newsNear(list, at - 30 * 60000)?.name).toBe("NFP");
  expect(newsNear(list, at - 30 * 60000 - 1)).toBeNull();
  expect(newsNear(list, at + 25 * 60000)?.name).toBe("CPI");
  expect(newsNear([{ ...nfp(at), tier: "medium" }], at)).toBeNull();
});
it("refreshes the week, keeps the archive and survives a failure", async () => {
  const now = Date.UTC(2026, 11, 22, 3),
    old = nfp(Date.UTC(2026, 11, 4, 13, 30));
  writeCalendar({
    version: 1,
    created: 1,
    checked: null,
    weekFrom: null,
    weekTo: null,
    events: [old, nfp(Date.UTC(2026, 11, 23, 13, 30))],
  });
  const rows = [
    {
      title: "Something Else",
      country: "JPY",
      date: "2026-12-21T00:00:00-05:00",
    },
    {
      title: "Non-Farm Employment Change",
      country: "USD",
      date: "2026-12-23T10:00:00-05:00",
    },
    { title: "Holiday", country: "USD", date: "2026-12-26T00:00:00-05:00" },
  ];
  const reply = (body: unknown, status = 200) =>
    (async () =>
      new Response(JSON.stringify(body), {
        status,
      })) as unknown as typeof fetch;
  await refresh(reply(rows), now);
  // The moved release replaces the archived time.
  expect(readCalendar()?.events.map((e) => e.at)).toEqual([
    old.at,
    Date.UTC(2026, 11, 23, 15),
  ]);
  expect(newsStatus(now)).toMatchObject({
    available: true,
    checked: now,
    near: null,
    next: [{ name: "NFP" }],
  });
  await refresh(reply({}, 503), now + 1);
  expect(readCalendar()).toMatchObject({
    checked: now,
    error: "NEWS_HTTP_503",
  });
  expect(readCalendar()?.events).toHaveLength(2);
  await refresh(reply({ not: "a list" }), now + 2);
  expect(readCalendar()?.events).toHaveLength(2);
  expect(() => parseWeek({})).toThrow("NEWS_SCHEMA");
});
it("trains in one child process without account variables", async () => {
  // Own folder, so the monitor tests running beside this file are not touched.
  const dir = join(root, "learn-test"),
    entry = join(dir, "child.mjs");
  process.env.MERMAID_PY_DATA = dir;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    entry,
    `import { writeFileSync } from "node:fs";
     import { join } from "node:path";
     const d = process.env.MERMAID_PY_DATA;
     writeFileSync(join(d, "env.txt"), Object.keys(process.env).join());
     setTimeout(() => process.exit(1), 300);`,
  );
  process.env.SYNTHETIC_SECRET = "x";
  try {
    expect(startLearning(process.execPath, [entry])).toBe(true);
    expect(startLearning(process.execPath, [entry])).toBe(false);
    expect(llmLearn()?.state).toBe("starting");
    await expect
      .poll(() => llmLearn()?.state, { timeout: 10000 })
      .toBe("error");
    const { readFileSync } = await import("node:fs");
    expect(readFileSync(join(dir, "env.txt"), "utf8")).not.toContain("SECRET");
    expect(startLearning(process.execPath, [entry])).toBe(true);
  } finally {
    stopLearning();
    delete process.env.SYNTHETIC_SECRET;
    await expect
      .poll(() => llmLearn()?.state, { timeout: 10000 })
      .toBe("error");
    delete process.env.MERMAID_PY_DATA;
    rmSync(dir, { recursive: true, force: true });
  }
});
