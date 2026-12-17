import { it, expect, vi } from "vitest";
import { spawn } from "node:child_process";
import { PassThrough, Writable } from "node:stream";
import { existsSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Store } from "../src/store.js";
import {
  matchesOwner,
  newOwner,
  sessionValid,
  type Owner,
  type Session,
} from "../src/owner-auth.js";
import {
  readHidden,
  releaseInput,
  resetOwnerPassword,
  validateNewPassword,
} from "../src/reset-cli.js";

const NEW = "brand new owner password 456";
const OLD = "old owner password 123";

function ownerRow(s: Store) {
  return s.get<Owner | null>("owner", null);
}

it("validates password strength and confirmation", () => {
  expect(() => validateNewPassword("short", "short")).toThrow(/at least 14/);
  expect(() => validateNewPassword("x".repeat(161), "x".repeat(161))).toThrow(
    /at most 160/,
  );
  expect(() => validateNewPassword(NEW, OLD)).toThrow(/do not match/);
  expect(() => validateNewPassword(NEW, NEW)).not.toThrow();
});

it("resets only the existing owner atomically and logs without secrets", () => {
  const s = new Store(":memory:");
  const previous = newOwner(OLD);
  s.set("owner", previous);
  s.set("authEpoch", 4);
  s.set("riskConfig", { note: "preserved" });
  s.remember("manual", "Keep", "preserved evidence", "owner");
  resetOwnerPassword(s, NEW, NEW);
  const owner = ownerRow(s);
  expect(owner).not.toBeNull();
  expect(owner!.salt).not.toBe(previous.salt);
  expect(matchesOwner(NEW, owner!)).toBe(true);
  expect(matchesOwner(OLD, owner!)).toBe(false);
  expect(
    s.db.prepare("SELECT COUNT(*) AS c FROM state WHERE k='owner'").get(),
  ).toEqual({ c: 1 });
  expect(s.get("authEpoch", 0)).toBe(5);
  expect(s.get("riskConfig", null)).toEqual({ note: "preserved" });
  expect(s.find("preserved evidence")).toHaveLength(1);
  const reset = s
    .recent("auth")
    .find(
      (e) => (e.body as { action?: string }).action === "owner:reset-password",
    );
  expect(reset).toBeTruthy();
  const dump = JSON.stringify(s.recent());
  expect(dump).not.toContain(NEW);
  expect(dump).not.toContain(OLD);
  expect(dump).not.toContain(owner!.salt);
  expect(dump).not.toContain(owner!.hash);
  s.db.close();
});

it("refuses to create an owner when none exists", () => {
  const s = new Store(":memory:");
  expect(() => resetOwnerPassword(s, NEW, NEW)).toThrow(/No owner account/);
  expect(ownerRow(s)).toBeNull();
  expect(s.get("authEpoch", 0)).toBe(0);
  expect(s.recent("auth")).toHaveLength(0);
  s.db.close();
});

it("rolls back every write when the audit record fails", () => {
  const s = new Store(":memory:");
  s.set("owner", newOwner(OLD));
  const before = JSON.stringify(ownerRow(s));
  const log = vi.spyOn(s, "log").mockImplementation(() => {
    throw new Error("audit unavailable");
  });
  expect(() => resetOwnerPassword(s, NEW, NEW)).toThrow(/audit unavailable/);
  log.mockRestore();
  expect(JSON.stringify(ownerRow(s))).toBe(before);
  expect(s.get("authEpoch", 0)).toBe(0);
  expect(matchesOwner(OLD, ownerRow(s)!)).toBe(true);
  s.db.close();
});

it("invalidates existing sessions through the auth epoch", () => {
  const s = new Store(":memory:");
  s.set("owner", newOwner(OLD));
  const sessions = new Map<string, Session>();
  sessions.set("sid-old", {
    exp: Date.now() + 60000,
    epoch: s.get("authEpoch", 0),
  });
  expect(sessionValid(sessions, "sid-old", s.get("authEpoch", 0))).toBe(true);
  resetOwnerPassword(s, NEW, NEW);
  expect(sessionValid(sessions, "sid-old", s.get("authEpoch", 0))).toBe(false);
  sessions.set("sid-new", {
    exp: Date.now() + 60000,
    epoch: s.get("authEpoch", 0),
  });
  expect(sessionValid(sessions, "sid-new", s.get("authEpoch", 0))).toBe(true);
  sessions.set("sid-expired", {
    exp: Date.now() - 1,
    epoch: s.get("authEpoch", 0),
  });
  expect(sessionValid(sessions, "sid-expired", s.get("authEpoch", 0))).toBe(
    false,
  );
  expect(sessionValid(sessions, "missing", 0)).toBe(false);
  s.db.close();
});

it("prompts without echoing the password", async () => {
  const input = new PassThrough();
  const chunks: string[] = [];
  const output = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(String(chunk));
      callback();
    },
  });
  const first = readHidden("New password: ", input, output);
  input.write("first hidden password 11\n");
  await expect(first).resolves.toBe("first hidden password 11");
  const second = readHidden("Confirm new password: ", input, output);
  input.write("second hidden password 22\n");
  await expect(second).resolves.toBe("second hidden password 22");
  releaseInput(input);
  const printed = chunks.join("");
  expect(printed).toContain("New password: ");
  expect(printed).toContain("Confirm new password: ");
  expect(printed).not.toContain("first hidden password 11");
  expect(printed).not.toContain("second hidden password 22");
  input.destroy();
});

const repo = fileURLToPath(new URL("../", import.meta.url));
const cli = ["--import", "tsx", "src/reset-cli.ts"];

function seed(dir: string) {
  const file = join(dir, "forex.db");
  const s = new Store(file);
  s.set("owner", newOwner(OLD));
  s.set("authEpoch", 2);
  s.remember("manual", "Keep", "preserved evidence", "owner");
  s.db.close();
  return file;
}

function run(file: string, lines: string, backupPassword = "") {
  const child = spawn(process.execPath, cli, {
    cwd: repo,
    env: {
      ...process.env,
      HA_TEST: "1",
      HA_BACKUP_PASSWORD: backupPassword,
      HA_DB: file,
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (d: string) => (stdout += d));
  child.stderr.on("data", (d: string) => (stderr += d));
  child.stdin.write(lines);
  child.stdin.end();
  return new Promise<{ code: number; stdout: string; stderr: string }>(
    (resolve, reject) => {
      child.on("error", reject);
      child.on("close", (code) =>
        resolve({ code: code ?? -1, stdout, stderr }),
      );
    },
  );
}

it("runs the owner:reset-password command end to end", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ha-owner-reset-"));
  const file = seed(dir);
  try {
    const result = await run(file, NEW + "\n" + NEW + "\n");
    expect(result.code).toBe(0);
    const backup = join(dir, "backups");
    const copy = new Store(join(backup, readdirSync(backup)[0]), true);
    expect(matchesOwner(OLD, ownerRow(copy)!)).toBe(true);
    copy.db.close();
    expect(result.stdout).toContain("Owner password updated");
    expect(result.stdout).not.toContain(NEW);
    expect(result.stderr).not.toContain("reset failed");
    const s = new Store(file);
    const owner = ownerRow(s);
    expect(owner).not.toBeNull();
    expect(matchesOwner(NEW, owner!)).toBe(true);
    expect(matchesOwner(OLD, owner!)).toBe(false);
    expect(s.get("authEpoch", 0)).toBe(3);
    expect(
      s.db.prepare("SELECT COUNT(*) AS c FROM state WHERE k='owner'").get(),
    ).toEqual({ c: 1 });
    expect(
      s
        .recent("auth")
        .some(
          (e) =>
            (e.body as { action?: string }).action === "owner:reset-password",
        ),
    ).toBe(true);
    expect(JSON.stringify(s.recent())).not.toContain(NEW);
    expect(s.find("preserved evidence")).toHaveLength(1);
    s.db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 60000);

it("rejects an invalid password without changing the database", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ha-owner-reset-bad-"));
  const file = seed(dir);
  try {
    const result = await run(file, "short\nshort\n");
    expect(result.code).not.toBe(0);
    expect(result.stdout).toContain("at least 14 characters");
    expect(result.stdout).not.toContain("Owner password updated");
    const s = new Store(file);
    const owner = ownerRow(s);
    expect(matchesOwner(OLD, owner!)).toBe(true);
    expect(matchesOwner(NEW, owner!)).toBe(false);
    expect(s.get("authEpoch", 0)).toBe(2);
    expect(
      s
        .recent("auth")
        .some(
          (e) =>
            (e.body as { action?: string }).action === "owner:reset-password",
        ),
    ).toBe(false);
    s.db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 60000);
it("refuses concurrent recovery while the server holds its WAL connection", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ha-owner-reset-lock-"));
  const file = seed(dir),
    active = new Store(file);
  try {
    expect((await run(file, NEW + "\n" + NEW + "\n")).code).not.toBe(0);
    expect(matchesOwner(OLD, ownerRow(active)!)).toBe(true);
  } finally {
    active.db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);
it("fails closed on missing database and on backup encryption failure", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ha-owner-reset-backup-"));
  try {
    const file = join(dir, "forex.db"),
      input = NEW + "\n" + NEW + "\n";
    expect((await run(file, input)).code).not.toBe(0);
    expect(existsSync(file)).toBe(false);
    seed(dir);
    const failed = await run(file, input, "short");
    expect(failed.code).not.toBe(0);
    expect(failed.stderr + failed.stdout).not.toContain(NEW);
    const s = new Store(file);
    try {
      expect(matchesOwner(OLD, ownerRow(s)!)).toBe(true);
      expect(s.get("authEpoch", 0)).toBe(2);
      expect(s.recent("auth")).toHaveLength(0);
    } finally {
      s.db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);
