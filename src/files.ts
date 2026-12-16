import { seal, unseal } from "./crypto.js";
import { rmSync } from "node:fs";
import Database from "better-sqlite3";
import {
  existsSync,
  writeFileSync,
  readFileSync,
  renameSync,
  statSync,
} from "node:fs";
import { root } from "./config.js";
import { Store } from "./store.js";
const views = {
  MARKET_ANALYSIS: "market-analysis",
  POST_TRADE: "post-trade",
  TRADING_JOURNAL: "close",
  TRADING_EXPERIMENTS: "experiment",
  STRATEGY_LEARNINGS: "evaluation",
  MEMORY_SUMMARY: "memory",
  AI_DECISION_LOG: "decision",
  CAPITAL_REVIEW: "capital",
  PERFORMANCE_REPORT: "performance",
  LESSONS_LEARNED: "alert",
};
export function reports(s: Store) {
  for (const [name, kind] of Object.entries(views)) {
    const rows = kind === "memory" ? s.find() : s.recent(kind, 500);
    writeFileSync(
      root + "/reports/" + name + ".md",
      "# Heisenberg Autonomos · " +
        name +
        "\n\n" +
        new Date().toISOString() +
        " UTC · Local snapshot\n\n" +
        rows.map((x) => "    " + JSON.stringify(x)).join("\n\n") +
        "\n",
    );
  }
}
export function verify(path: string) {
  const db = new Database(path, { readonly: true, fileMustExist: true });
  try {
    if (
      db.pragma("integrity_check", { simple: true }) !== "ok" ||
      db.pragma("user_version", { simple: true }) !== 1
    )
      throw Error("Invalid backup");
    for (const name of ["events", "memory", "state", "search"])
      db.prepare("SELECT * FROM " + name + " LIMIT 1").get();
  } finally {
    db.close();
  }
}
export async function backup(s: Store) {
  const file = root + "/backups/" + Date.now() + ".db";
  await s.db.backup(file);
  verify(file);
  const password = process.env.HA_BACKUP_PASSWORD;
  if (password) {
    try {
      const encrypted = file + ".enc";
      const original = readFileSync(file);
      writeFileSync(encrypted, seal(original, password), { flag: "wx" });
      if (!unseal(readFileSync(encrypted), password).equals(original))
        throw Error("Encryption check failed");
      return encrypted;
    } finally {
      rmSync(file, { force: true });
    }
  }
  return file;
}
export async function restore(name: string): Promise<void> {
  if (/^\d+\.db\.enc$/.test(name)) {
    const password = process.env.HA_BACKUP_PASSWORD;
    if (!password) throw Error("Set HA_BACKUP_PASSWORD");
    const tmp = Date.now() + "01.db";
    const path = root + "/backups/" + tmp;
    writeFileSync(
      path,
      unseal(readFileSync(root + "/backups/" + name), password),
      { flag: "wx", mode: 0o600 },
    );
    try {
      return await restore(tmp);
    } finally {
      rmSync(path, { force: true });
    }
  }
  if (!/^\d+\.db$/.test(name)) throw Error("Expected trusted backup filename");
  const from = root + "/backups/" + name,
    target = root + "/forex.db";
  verify(from);
  if (existsSync(target)) {
    const current = new Store();
    try {
      await backup(current);
    } finally {
      current.db.close();
    }
  }
  if (existsSync(target + "-wal") || existsSync(target + "-shm"))
    throw Error("Stop server before restoring");
  const db = new Database(from, { readonly: true });
  const tmp = target + "." + Date.now() + ".tmp";
  try {
    await db.backup(tmp);
  } finally {
    db.close();
  }
  verify(tmp);
  renameSync(tmp, target);
}
export function ingest(s: Store, name: string) {
  if (!/^[\w-]+\.(txt|md|csv|json)$/.test(name))
    throw Error("Expected local import filename");
  const file = root + "/imports/" + name;
  if (statSync(file).size > 500000) throw Error("Max 500 KB");
  const raw = readFileSync(file, "utf8").replace(/^\uFEFF/, "");
  const records: unknown = name.endsWith(".json") ? JSON.parse(raw) : [raw];
  const list = Array.isArray(records) ? records : [records];
  return s.db.transaction(() => {
    let n = 0;
    for (const r of list) {
      if (
        name === "memory.json" &&
        r &&
        typeof r === "object" &&
        typeof r.content === "string" &&
        typeof r.id === "string" &&
        /^[a-f0-9-]{36,64}$/.test(r.id)
      ) {
        if (!r.content.trim() || r.content.length > 500000)
          throw Error("Invalid memory");
        const inserted = s.remember(
          "manual",
          "Imported memory",
          r.content,
          name,
          [],
          r.id,
        );
        if (inserted && r.status === "disabled")
          s.db
            .prepare("UPDATE memory SET status='disabled' WHERE id=?")
            .run(r.id);
        n += inserted;
      } else
        n += s.importManual(
          typeof r === "string" ? r : JSON.stringify(r),
          name,
        );
    }
    s.log("import", { name, n });
    return n;
  })();
}
