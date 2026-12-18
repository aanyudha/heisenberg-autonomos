import { legacy } from "./messages.js";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { desc, eq } from "drizzle-orm";
import { createHash, randomUUID } from "node:crypto";
import { root } from "./config.js";
const events = sqliteTable("events", {
  id: integer().primaryKey(),
  at: integer().notNull(),
  kind: text().notNull(),
  body: text({ mode: "json" }).notNull(),
});
export class Store {
  db: Database.Database;
  orm: ReturnType<typeof drizzle>;
  constructor(file = root + "/forex.db", recovery = false) {
    const db = (this.db = new Database(
      file,
      recovery ? { fileMustExist: true, timeout: 0 } : {},
    ));
    if (recovery) {
      try {
        db.pragma("locking_mode=EXCLUSIVE");
        db.exec("BEGIN EXCLUSIVE; COMMIT");
        if (db.pragma("user_version", { simple: true }) !== 1)
          throw Error("Invalid database");
      } catch {
        db.close();
        throw Error("Stop the server and check the database");
      }
    }
    this.orm = drizzle(db);
    if (recovery) return;
    db.pragma("journal_mode=WAL");
    db.pragma("synchronous=FULL");
    const v = db.pragma("user_version", { simple: true });
    if (v === 0)
      db.transaction(() =>
        db.exec(`
 CREATE TABLE state(k TEXT PRIMARY KEY, v TEXT NOT NULL);
 CREATE TABLE events(id INTEGER PRIMARY KEY,at INTEGER NOT NULL,kind TEXT NOT NULL,body TEXT NOT NULL);
 CREATE INDEX timeline ON events(kind,at);
 CREATE TABLE memory(id TEXT PRIMARY KEY,category TEXT,title TEXT,content TEXT,source TEXT,evidence TEXT,created INTEGER,updated INTEGER,retrieved INTEGER,instrument TEXT,strategy TEXT,regime TEXT,trades TEXT,quality TEXT,status TEXT,contradiction TEXT,hits INTEGER DEFAULT 0,retention TEXT,version INTEGER DEFAULT 1);
 CREATE INDEX relevance ON memory(instrument,category,updated);
 CREATE VIRTUAL TABLE search USING fts5(id UNINDEXED,title,content);
 CREATE TRIGGER add_memory AFTER INSERT ON memory BEGIN INSERT INTO search VALUES(new.id,new.title,new.content); END;
 CREATE TRIGGER forget AFTER DELETE ON memory BEGIN DELETE FROM search WHERE id=old.id; END;
 PRAGMA user_version=1;`),
      )();
    else if (v !== 1) throw Error("Unsupported schema");
    db.exec(`CREATE TABLE IF NOT EXISTS cost_config(context TEXT,version INTEGER,at INTEGER NOT NULL,body TEXT NOT NULL,PRIMARY KEY(context,version)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS cost_quotes(context TEXT,at INTEGER,bid REAL NOT NULL,ask REAL NOT NULL,session INTEGER NOT NULL,PRIMARY KEY(context,at)) WITHOUT ROWID;`);
  }
  get<T>(key: string, fallback: T): T {
    const row = this.db.prepare("SELECT v FROM state WHERE k=?").get(key) as
      { v: string } | undefined;
    return row ? JSON.parse(row.v) : fallback;
  }
  set(key: string, value: unknown) {
    this.db
      .prepare("INSERT OR REPLACE INTO state VALUES(?,?)")
      .run(key, JSON.stringify(value));
  }
  log(kind: string, body: unknown) {
    return Number(
      this.orm.insert(events).values({ kind, body, at: Date.now() }).run()
        .lastInsertRowid,
    );
  }
  recent(kind?: string, n = 60) {
    return this.orm
      .select()
      .from(events)
      .where(kind ? eq(events.kind, kind) : undefined)
      .orderBy(desc(events.id))
      .limit(n)
      .all();
  }
  remember(
    category: string,
    title: string,
    content: string,
    source: string,
    evidence: number[] = [],
    id: string = randomUUID(),
  ) {
    const now = Date.now();
    return this.db
      .prepare(
        "INSERT OR IGNORE INTO memory(id,category,title,content,source,evidence,created,updated,quality,status,retention) VALUES(?,?,?,?,?,?,?,?,?,'unverified','owner')",
      )
      .run(
        id,
        category,
        title,
        content,
        source,
        JSON.stringify(evidence),
        now,
        now,
        source === "owner" || category === "manual"
          ? "reported"
          : "interpretation",
      ).changes;
  }
  importManual(content: string, source: string) {
    if (!content.trim() || content.length > 500000 || content.includes("\0"))
      throw Error("Invalid input");
    return this.remember(
      "manual",
      "Manual · " + source,
      content,
      source,
      [],
      createHash("sha256").update(content.trim()).digest("hex"),
    );
  }
  find(q = "", track = false) {
    const terms = q.match(/[\p{L}\p{N}]+/gu)?.slice(0, 8);
    const rows = this.db
      .prepare(
        "SELECT m.* FROM memory m " +
          (terms
            ? "JOIN search s ON s.id=m.id WHERE search MATCH ? AND "
            : "WHERE ") +
          "status!='disabled' ORDER BY " +
          (terms ? "rank," : "") +
          " updated DESC LIMIT 20",
      )
      .all(
        ...(terms ? [terms.map((t) => '"' + t + '"*').join(" OR ")] : []),
      ) as {
      id: string;
      category: string;
      content: string;
      source: string;
      status: string;
    }[];
    if (track)
      for (const r of rows)
        this.db
          .prepare("UPDATE memory SET hits=hits+1,retrieved=? WHERE id=?")
          .run(Date.now(), r.id);
    return rows;
  }
  consolidate() {
    const rows = this.db
      .prepare(
        "SELECT id,kind FROM events WHERE id>? AND kind IN ('decision','close','alert') ORDER BY id LIMIT 500",
      )
      .all(this.get("consolidated", 0)) as { id: number; kind: string }[];
    if (!rows.length) return;
    this.db.transaction(() => {
      const counts: Record<string, number> = {};
      for (const r of rows) counts[r.kind] = (counts[r.kind] ?? 0) + 1;
      this.remember(
        "semantic",
        "Ringkasan jurnal",
        JSON.stringify(counts),
        "journal",
        rows.map((r) => r.id),
      );
      this.set("consolidated", rows.at(-1)!.id);
    })();
  }
  alert(message: string) {
    const key = "alert:" + message;
    if (Date.now() - this.get(key, 0) > 3600000) {
      this.set(key, Date.now());
      this.log("alert", { ...legacy(message), message });
    }
  }
}
