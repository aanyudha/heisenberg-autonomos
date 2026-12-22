import { isFuture } from "./time.js";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import { cfg, ml, root, instrument } from "./config.js";
import { template } from "./template.js";
import type { Store } from "./store.js";
import { verifiedClock, type Snapshot } from "./analysis.js";
import {
  defaults,
  evaluate,
  hour,
  valid,
  type Broker,
  type Settings,
  type Quote,
  type HistoryEvidence,
} from "./costs.js";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export function context() {
  return (
    "ml:contract:" +
    hash(
      JSON.stringify([
        hash(JSON.stringify(template)),
        cfg.symbol,
        process.env.MT5_ACCOUNT_LOGIN,
        process.env.MT5_SERVER,
      ]),
    )
  );
}
type Revision = { version: number; at: number; body: string };
function legacy() {
  const file = join(ml.data, "costs.json");
  if (!existsSync(file)) return;
  if (
    !realpathSync(file).startsWith(realpathSync(root) + sep) ||
    statSync(file).size > 4096
  )
    throw Error();
  const { version, symbol, ...settings } = JSON.parse(
    readFileSync(file, "utf8").replace(/^\uFEFF/, ""),
  );
  const keys = [
    "spread",
    "commission",
    "slippage",
    "latency",
    "swapLong",
    "swapShort",
    "lot",
  ];
  if (
    version !== 1 ||
    symbol !== cfg.symbol ||
    keys.some((k) => settings[k] === undefined) ||
    Object.keys(settings).some((k) => ![...keys, "capitalUSD"].includes(k)) ||
    !valid(settings)
  )
    throw Error();
  return {
    settings: settings as Settings,
    at: Math.floor(statSync(file).mtimeMs),
  };
}
function config(s: Store, key: string) {
  const revisions = s.db
    .prepare(
      "SELECT version,at,body FROM cost_config WHERE context=? ORDER BY version DESC LIMIT 2",
    )
    .all(key) as Revision[];
  const current = revisions[0];
  const version = current?.version ?? 0;
  const meta = { version, previous: revisions[1]?.at };
  try {
    const imported = current ? undefined : legacy();
    const settings: Settings = current
      ? JSON.parse(current.body)
      : (imported?.settings ?? {});
    if (!valid(settings)) throw Error();
    return {
      ...meta,
      settings: { ...defaults, ...settings },
      at: current?.at ?? imported?.at,
      state: current ? "dashboard" : imported ? "legacy" : "empty",
    };
  } catch {
    return {
      ...meta,
      settings: { ...defaults },
      state: "invalid",
      at: current?.at,
    };
  }
}
function samples(s: Store, key: string, now: number, days: number) {
  const rows = s.db
    .prepare(
      "SELECT at,bid,ask,session FROM cost_quotes WHERE context=? AND at>? ORDER BY at",
    )
    .all(key, now - Math.min(days, 30) * 24 * hour) as Quote[];
  const old = s.get<Broker[]>(key, []);
  const seen = new Set(rows.map((r) => r.at));
  for (const x of old) {
    if (
      x.version === 1 &&
      x.currency === "USD" &&
      x.symbol === cfg.symbol &&
      typeof x.bid === "number" &&
      typeof x.ask === "number" &&
      typeof x.at === "number" &&
      x.at > now - days * 24 * hour &&
      !seen.has(x.at)
    ) {
      seen.add(x.at);
      rows.push({ at: x.at, ask: x.ask, bid: x.bid });
    }
  }
  return rows.sort((a, b) => a.at - b.at);
}
export function view(
  s: Store,
  draft?: Settings,
  now = Date.now(),
  current?: Broker,
) {
  if (draft !== undefined && !valid(draft)) throw Error("INVALID");
  const key = context(),
    saved = config(s, key),
    settings = draft ?? saved.settings;
  const broker =
    current ??
    s.get<Broker | undefined>("latest:" + key, undefined) ??
    s.get<Broker[]>(key, []).at(-1) ??
    {};
  const history = s.get<HistoryEvidence | undefined>("deals:" + key, undefined);
  const analysis = evaluate(
    broker,
    settings,
    samples(
      s,
      key,
      now,
      current
        ? Math.min(settings.retention ?? 30, (settings.window ?? 24) / 24)
        : (settings.retention ?? 30),
    ),
    history,
    now,
    !!current,
  );
  if (!draft && saved.state === "invalid") {
    analysis.selected.blocks.push("invalid");
    analysis.sequential.push("invalid");
  }
  const sample = analysis.statsByWindow.find(
    (row) => row.hours === (settings.window ?? 24),
  )!;
  const fields = analysis.required.map((key) => {
    const selected = analysis.selected;
    const source = selected.sources[key] ?? "UNAVAILABLE";
    const value = selected.used[key];
    const snapshot = source === "BROKER_REPORTED",
      derived = source === "HISTORY_DERIVED",
      observed = source === "OBSERVED";
    const at = observed
      ? sample.last
      : derived
        ? history?.at
        : snapshot
          ? Number(broker.at)
          : value !== undefined && !draft
            ? saved.at
            : undefined;
    const expires =
      at === undefined
        ? undefined
        : observed
          ? at + (settings.interval ?? 60) * 2000
          : derived
            ? at + 7 * 24 * hour
            : snapshot
              ? at + 24 * hour
              : undefined;
    const stale =
      key === "spread"
        ? sample.n && !analysis.fresh
        : key === "commission" || key === "slippage"
          ? history && !analysis.recent
          : key.startsWith("swap") && analysis.contract.includes("expired");
    const quality =
      value === undefined
        ? stale
          ? "STALE"
          : "UNAVAILABLE"
        : selected.blocks.includes(key)
          ? "INVALID"
          : source;
    return {
      key,
      value,
      source,
      quality,
      at,
      expires,
      count: observed
        ? sample.n
        : derived
          ? key === "slippage"
            ? history?.fills
            : history?.count
          : snapshot
            ? 1
            : undefined,
      unit:
        key === "lot"
          ? "lot"
          : key.startsWith("swap") && settings.overnight !== "rollover"
            ? "pip/h"
            : "pip",
    };
  });
  return { saved, broker, fields, ...analysis };
}
export type CostView = ReturnType<typeof view>;
function notify(s: Store, v: CostView) {
  const key = "costNotice:" + context();
  const code =
    v.saved.state === "invalid"
      ? "COST_FILE_INVALID"
      : !v.selected.blocks.length
        ? "COST_READY"
        : v.history && v.evidence.commission === undefined
          ? "COST_HISTORY"
          : "COST_REQUIRED";
  if (s.get<string>(key, "") !== code) {
    s.set(key, code);
    s.log("alert", { code });
  }
}
export function save(s: Store, version: number, draft?: Settings) {
  const key = context();
  return s.db
    .transaction(() => {
      const current = config(s, key);
      if (current.version !== version) throw Error("CONFLICT");
      const at = Date.now();
      const insert = s.db.prepare(
        "INSERT INTO cost_config(context,version,at,body) VALUES(?,?,?,?)",
      );
      if (!draft) {
        const prior = s.db
          .prepare("SELECT body FROM cost_config WHERE context=? AND version=?")
          .get(key, version - 1) as { body: string } | undefined;
        if (!prior) throw Error("NO_HISTORY");
        draft = JSON.parse(prior.body) as Settings;
        s.log("cost-restore", { from: version - 1 });
      }
      if (!valid(draft)) throw Error("INVALID");
      if (!version && current.state === "legacy")
        insert.run(key, 0, current.at, JSON.stringify(current.settings));
      insert.run(key, version + 1, at, JSON.stringify(draft));
      s.log("cost-save", { version: version + 1 });
      const result = view(s);
      notify(s, result);
      return result;
    })
    .immediate();
}
export function historyResult(s: Store, history: HistoryEvidence) {
  s.set("deals:" + context(), history);
  const v = view(s);
  notify(s, v);
  return v;
}
export function observeCosts(
  s: Store,
  q: Pick<Snapshot, "inspection" | "contract" | "at" | "bid" | "ask">,
  now = Date.now(),
  force = false,
) {
  const i = q?.inspection,
    c = q?.contract;
  if (
    i?.terminal !== true ||
    i.connected !== true ||
    i.identity !== true ||
    i.classification !== "demo" ||
    i.symbol !== cfg.symbol ||
    !verifiedClock(q, now) ||
    isFuture(q.at, now) ||
    !c ||
    c.version !== 1 ||
    c.symbol !== cfg.symbol ||
    c.currency !== "USD" ||
    c.at !== q.at ||
    c.bid !== q.bid ||
    c.ask !== q.ask ||
    !Number.isFinite(q.bid) ||
    !Number.isFinite(q.ask) ||
    !(q.bid > 0 && q.ask >= q.bid && q.ask <= instrument.maxPrice)
  )
    return false;
  const key = context(),
    previous = s.get<Broker | undefined>("latest:" + key, undefined);
  if (!force && previous && q.at - Number(previous.at) < 30000) return true;
  const { settings } = config(s, key),
    interval = (settings.interval ?? 60) * 1000;
  const last = s.db
    .prepare("SELECT max(at) AS at FROM cost_quotes WHERE context=?")
    .get(key) as { at: number | null };
  const tick = Number(c.trade_tick_size);
  const aligned = (price: number) =>
    !(tick > 0) || Math.abs(price / tick - Math.round(price / tick)) < 1e-7;
  const due =
    i.session === true &&
    aligned(q.bid) &&
    aligned(q.ask) &&
    q.at - (last.at ?? 0) >= interval;
  const refresh = !previous || q.at - Number(previous.at) >= 60000 || force;
  if (!due && !refresh) return true;
  s.db.transaction(() => {
    if (!previous || q.at > Number(previous.at)) s.set("latest:" + key, c);
    if (due)
      s.db
        .prepare("INSERT OR IGNORE INTO cost_quotes VALUES(?,?,?,?,?)")
        .run(
          key,
          q.at,
          q.bid,
          q.ask,
          new Date(q.at + i.clock!.offsetSeconds * 1000).getUTCHours(),
        );
    s.db
      .prepare("DELETE FROM cost_quotes WHERE context=? AND at<?")
      .run(key, now - (settings.retention ?? 30) * 24 * hour);
  })();
  notify(s, view(s, undefined, now));
  return true;
}
export function pricing(s: Store) {
  const v = view(s);
  const { saved, broker, selected } = v;
  const reason =
    saved.state === "invalid"
      ? "COST_FILE_INVALID"
      : !broker.at
        ? "NO_DEMO_CONTRACT"
        : saved.state === "empty"
          ? "NO_COST_FILE"
          : selected.blocks.length
            ? "COST_" + selected.blocks[0].toUpperCase()
            : undefined;
  return {
    broker: broker.at ? broker : undefined,
    configuration: {
      reason,
      revision: saved.version,
      at: saved.at,
      owner: selected.used,
      scenario: selected.name,
      sources: selected.sources,
      fields: v.fields,
      assumptions: saved.settings,
      schedule:
        saved.settings.overnight === "rollover"
          ? [saved.settings.rollover, saved.settings.triple]
          : undefined,
      alternatives: v.scenarios
        .filter((x) => !x.blocks.length)
        .map((x) => ({
          name: x.name,
          owner: x.used,
          factor: x.factor,
          sources: x.sources,
        })),
    },
  };
}
