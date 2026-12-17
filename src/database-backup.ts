import Database from "better-sqlite3";
import { randomInt } from "node:crypto";
import { closeSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { seal, unseal } from "./crypto.js";

export function verify(path: string, expectedOwner?: string) {
  const db = new Database(path, { readonly: true, fileMustExist: true });
  try {
    if (
      db.pragma("integrity_check", { simple: true }) !== "ok" ||
      db.pragma("user_version", { simple: true }) !== 1
    )
      throw Error("Invalid backup");
    for (const name of ["events", "memory", "state", "search"])
      db.prepare("SELECT * FROM " + name + " LIMIT 1").get();
    if (expectedOwner !== undefined &&
        db.prepare("SELECT v FROM state WHERE k='owner'").pluck().get() !== expectedOwner)
      throw Error("Backup owner verification failed");
  } finally {
    db.close();
  }
}

export async function verifiedBackup(
  db: Database.Database,
  directory: string,
  password?: string,
  expectedOwner?: string,
) {
  // Reserve a new, restore-compatible filename without overwriting existing backups.
  const file = join(directory, String(Date.now()) + randomInt(100000,1000000) + ".db");
  closeSync(openSync(file, "wx", 0o600));
  let keep = false;
  try {
    await db.backup(file);
    verify(file, expectedOwner);
    if (password) {
      const encrypted = file + ".enc";
      const original = readFileSync(file);
      writeFileSync(encrypted, seal(original, password), { flag: "wx", mode: 0o600 });
      if (!unseal(readFileSync(encrypted), password).equals(original))
        throw Error("Encryption check failed");
      return encrypted;
    }
    keep = true;
    return file;
  } finally {
    if (!keep) rmSync(file, { force: true });
  }
}
