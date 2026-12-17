import { execFileSync } from "node:child_process";
import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { verifiedBackup } from "./database-backup.js";
import { basename, dirname, resolve } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { fileURLToPath } from "node:url";
import { Store } from "./store.js";
import { newOwner, passwordLimits, type Owner } from "./owner-auth.js";
import { root } from "./config.js";

type Input = NodeJS.ReadableStream & {
  isTTY?: boolean;
  setRawMode?: (on: boolean) => void;
};
type Pending = {
  output: NodeJS.WritableStream;
  resolve: (line: string) => void;
  reject: (error: Error) => void;
};

export function validateNewPassword(password: string, confirm: string) {
  if (Array.from(password).length < passwordLimits.minLength)
    throw Error(
      `Password must be at least ${passwordLimits.minLength} characters`,
    );
  if (password.length > passwordLimits.maxLength)
    throw Error(
      `Password must be at most ${passwordLimits.maxLength} characters`,
    );
  if (password !== confirm)
    throw Error("New password and confirmation do not match");
}

export function resetOwnerPassword(
  s: Store,
  password: string,
  confirm: string,
) {
  validateNewPassword(password, confirm);
  if (!s.get<Owner | null>("owner", null))
    throw Error("No owner account exists; complete owner setup first");
  const next = newOwner(password);
  s.db
    .transaction(() => {
      s.set("owner", next);
      s.set("authEpoch", s.get<number>("authEpoch", 0) + 1);
      s.log("auth", { ok: true, action: "owner:reset-password" });
    })
    .immediate();
}

type Reader = {
  read: (question: string, output: NodeJS.WritableStream) => Promise<string>;
  close: () => void;
};

const readers = new WeakMap<NodeJS.ReadableStream, Reader>();

function readerFor(input: Input): Reader {
  const existing = readers.get(input);
  if (existing) return existing;
  let pending = "";
  let skipLf = false;
  let ended = false;
  let failure: Error | null = null;
  let active: Pending | null = null;
  let raw = false;

  const takeLine = (final = false) => {
    if (skipLf && pending.startsWith("\n")) {
      pending = pending.slice(1);
      skipLf = false;
    }
    for (let i = 0; i < pending.length; i++) {
      const ch = pending[i]!;
      if (ch === "\r" || ch === "\n") {
        const line = pending.slice(0, i);
        pending = pending.slice(i + 1);
        skipLf = ch === "\r";
        return line;
      }
    }
    if (final && pending) {
      const line = pending;
      pending = "";
      return line;
    }
    return null;
  };

  const settle = (line: string | null, error?: Error) => {
    const current = active;
    active = null;
    if (!current) return;
    current.output.write("\n");
    if (error) current.reject(error);
    else current.resolve(line!);
  };

  const pump = () => {
    while (active) {
      const line = takeLine();
      if (line === null) return;
      settle(line);
    }
  };

  let escapeState = 0;
  const decoder = new StringDecoder("utf8");
  const onData = (chunk: string | Buffer) => {
    let text = typeof chunk === "string" ? chunk : decoder.write(chunk);
    if (raw) {
      let filtered = "";
      for (const ch of text) {
        if (escapeState === 1) {
          escapeState = ch === "[" || ch === "O" ? 2 : 0;
          continue;
        }
        if (escapeState === 2) {
          if (ch >= "@" && ch <= "~") escapeState = 0;
          continue;
        }
        if (ch === "\u001b") {
          escapeState = 1;
          continue;
        }
        if (ch === "\u0003" || ch === "\u0004") {
          settle(null, new Error("Cancelled"));
          return;
        }
        if (ch === "\u007f" || ch === "\b") {
          const last = Math.max(
            pending.lastIndexOf("\n"),
            pending.lastIndexOf("\r"),
          );
          if (filtered) filtered = Array.from(filtered).slice(0, -1).join("");
          else if (pending.length > last + 1)
            pending = Array.from(pending).slice(0, -1).join("");
          continue;
        }
        if (ch < " " && ch !== "\r" && ch !== "\n") continue;
        filtered += ch;
      }
      text = filtered;
    }
    pending += text;
    pump();
  };
  const onEnd = () => {
    ended = true;
    if (!active) return;
    const line = takeLine(true);
    if (line !== null) settle(line);
    else settle(null, new Error("Input ended before a password was provided"));
  };
  const onError = (error: Error) => {
    failure = error;
    settle(null, error);
  };

  input.on("data", onData);
  input.on("end", onEnd);
  input.on("error", onError);
  if (input.isTTY)
    process.once("exit", () => {
      if (raw && input.setRawMode) input.setRawMode(false);
    });

  const created: Reader = {
    read(question, output) {
      return new Promise((resolve, reject) => {
        if (failure) return reject(failure);
        if (ended) {
          const line = takeLine(true);
          if (line === null)
            return reject(
              new Error("Input ended before a password was provided"),
            );
          output.write(question + "\n");
          return resolve(line);
        }
        output.write(question);
        if (input.isTTY && input.setRawMode && !raw) {
          input.setRawMode(true);
          raw = true;
        }
        input.resume();
        active = { output, resolve, reject };
        pump();
      });
    },
    close() {
      if (active) {
        const current = active;
        active = null;
        current.reject(new Error("Password input closed"));
      }
      if (raw && input.setRawMode) input.setRawMode(false);
      raw = false;
      input.removeListener("data", onData);
      input.removeListener("end", onEnd);
      input.removeListener("error", onError);
      input.pause();
    },
  };
  readers.set(input, created);
  return created;
}

export function readHidden(
  question: string,
  input: Input,
  output: NodeJS.WritableStream,
) {
  return readerFor(input).read(question, output);
}

export function releaseInput(input: NodeJS.ReadableStream) {
  readers.get(input)?.close();
}

function requireOwner(file: string) {
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.nlink !== 1 || realpathSync.native(file) !== file)
    throw Error("Unsafe storage");
  if (process.platform !== "win32") {
    if (process.getuid?.() !== stat.uid) throw Error("Owner required");
    return;
  }
  const system = process.env.SystemRoot;
  if (!system) throw Error("Missing system");
  execFileSync(
    resolve(system, "System32/WindowsPowerShell/v1.0/powershell.exe"),
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `
    $ErrorActionPreference='Stop'
    $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
    $owner=(Get-Acl -LiteralPath $env:OWNER_DB).GetOwner([Security.Principal.SecurityIdentifier]).Value
    $principal=[Security.Principal.WindowsPrincipal]::new($identity)
    if ($owner -ne $identity.User.Value -and !($owner -eq 'S-1-5-32-544' -and $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator))) { exit 1 }
  `,
    ],
    {
      windowsHide: true,
      stdio: "ignore",
      env: { SystemRoot: system, OWNER_DB: file },
    },
  );
}

async function main() {
  const test = process.env.HA_TEST === "1";
  const file = resolve(test ? (process.env.HA_DB ?? "") : root + "/forex.db");
  const dir = dirname(file);
  if (
    test &&
    (dirname(dir) !== resolve(tmpdir()) ||
      !/^ha-owner-reset-[a-z0-9-]+$/i.test(basename(dir)) ||
      basename(file) !== "forex.db")
  )
    throw Error("Invalid fixture");
  if (
    process.argv.length !== 2 ||
    (!test &&
      (!process.stdin.isTTY ||
        !process.stdout.isTTY ||
        !process.stdin.setRawMode ||
        process.env.HA_DB))
  )
    throw Error("Local terminal required");
  requireOwner(file);
  const backups = resolve(dir, "backups");
  mkdirSync(backups, { recursive: true, mode: 0o700 });
  if (realpathSync.native(backups) !== backups) throw Error("Unsafe storage");
  const store = new Store(file, true);
  const input = process.stdin as Input;
  try {
    if (!store.get<Owner | null>("owner", null))
      throw Error("No owner account exists; complete owner setup first");
    let password = "";
    let confirm = "";
    for (;;) {
      password = await readHidden("New password: ", input, process.stdout);
      confirm = await readHidden(
        "Confirm new password: ",
        input,
        process.stdout,
      );
      try {
        validateNewPassword(password, confirm);
        break;
      } catch (error) {
        process.stdout.write((error as Error).message + "\n");
      }
    }
    const original = store.db
      .prepare("SELECT v FROM state WHERE k='owner'")
      .pluck()
      .get();
    if (typeof original !== "string") throw Error("Missing owner");
    await verifiedBackup(
      store.db,
      backups,
      process.env.HA_BACKUP_PASSWORD,
      original,
    );
    resetOwnerPassword(store, password, confirm);
    process.stdout.write(
      "Owner password updated. All existing sessions were invalidated. Sign in with the new password.\n",
    );
  } finally {
    releaseInput(input);
    store.db.close();
  }
}

const entry = process.argv[1] ? resolve(process.argv[1]) : "";
const self = fileURLToPath(import.meta.url);
if (
  entry &&
  (process.platform === "win32"
    ? entry.toLowerCase() === self.toLowerCase()
    : entry === self)
) {
  const emergency = () => {
    releaseInput(process.stdin);
    process.exit(1);
  };
  process.once("SIGINT", emergency);
  process.once("SIGTERM", emergency);
  main().catch(() => {
    console.error(
      "Owner password reset failed:",
      "Use a local terminal as database owner, stop the server and verify storage and backup permissions.",
    );
    process.exitCode = 1;
  });
}
