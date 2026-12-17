import { resolve } from "node:path";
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
  if (password.length < passwordLimits.minLength)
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

export function resetOwnerPassword(s: Store, password: string, confirm: string) {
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
          if (pending.length > last + 1) pending = pending.slice(0, -1);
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

async function main() {
  const store = new Store(process.env.HA_DB ?? root + "/forex.db");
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
  main().catch((error: unknown) => {
    console.error(
      "Owner password reset failed:",
      error instanceof Error ? error.message : String(error),
    );
    process.exitCode = 1;
  });
}
