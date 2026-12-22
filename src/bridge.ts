import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { template, native } from "./template.js";
import { verifiedClock, type Snapshot } from "./analysis.js";
import type { Store } from "./store.js";
import { cfg } from "./config.js";
const evidenceErrors = new Set([
  "NO_CLOCK",
  "NO_TICK",
  "CLOCK_DRIFT",
  "TICK_MISMATCH",
  "FUTURE",
  "STALE",
  "HEARTBEAT_EXPIRED",
  "NO_NEW_TICK",
  "BARS_UNAVAILABLE",
  "CHART_UNAVAILABLE",
]);
export class FeedError extends Error {
  constructor(
    code: string,
    readonly connected: boolean,
    readonly heartbeatAt?: number,
    readonly session?: boolean,
    readonly workerMs?: number,
  ) {
    super(code);
  }
}
export class Bridge {
  child?: ChildProcessWithoutNullStreams;
  busy = false;
  seq = 0;
  starts = 0;
  // Account type MT5 reported last: the pinned demo, or why it was refused.
  accountKind: "demo" | "real" | "other" | "unknown" | null = null;
  // The history worker reads candles only. It never gets execution rights,
  // also when the application itself runs in demo mode.
  constructor(readonly ratesOnly = false) {}
  stop() {
    this.child?.kill();
    this.child = undefined;
  }
  historyOffset(s: Store) {
    if (!cfg.mt5 || !["observer", "demo"].includes(cfg.mode))
      throw Error("NOT_CONNECTED");
    const inspection = s.get<
      (Snapshot["inspection"] & { reason?: string }) | null
    >("inspection", null);
    const c = inspection?.clock;
    if (s.get("clockBlocked", false)) throw Error("NO_CLOCK");
    if (inspection?.reason) throw Error(inspection.reason);
    if (
      !inspection?.identity ||
      !inspection.connected ||
      inspection.classification !== "demo" ||
      inspection.symbol !== cfg.symbol
    )
      throw Error("ACCOUNT_CHANGED");
    if (!c || !verifiedClock({ inspection, at: c.at }, Date.now()))
      throw Error("NO_CLOCK");
    return c.offsetSeconds * 1000;
  }
  async call(
    op:
      | "ping"
      | "chart"
      | "snapshot"
      | "capture"
      | "demo"
      | "protect"
      | "exit"
      | "history"
      | "focus"
      | "costHistory"
      | "trades"
      | "rates",
    intent?: unknown,
  ): Promise<unknown> {
    if (
      (this.ratesOnly && op !== "rates" && op !== "trades") ||
      (op === "trades" && !this.ratesOnly) ||
      (["demo", "protect", "exit"].includes(op) && cfg.mode !== "demo") ||
      (op === "costHistory" && cfg.mode !== "observer") ||
      this.busy ||
      (!cfg.mt5 && op !== "ping") ||
      process.platform !== "win32" ||
      (["capture", "focus"].includes(op) && !cfg.desktop)
    )
      throw Error("Unavailable");
    this.busy = true;
    try {
      if (!this.child) {
        const {
          PATH,
          SystemRoot,
          TEMP,
          TMP,
          USERPROFILE,
          APPDATA,
          LOCALAPPDATA,
          MT5_ACCOUNT_LOGIN,
          MT5_SERVER,
          MT5_TERMINAL_PATH,
        } = process.env;
        this.starts++;
        this.child = spawn(
          ".venv/Scripts/python.exe",
          ["-u", "python/bridge.py"],
          {
            windowsHide: true,
            env: {
              DEMO_EXECUTION:
                cfg.mode === "demo" && !this.ratesOnly ? "true" : "false",
              PATH,
              SystemRoot,
              TEMP,
              TMP,
              USERPROFILE,
              APPDATA,
              LOCALAPPDATA,
              MT5_ACCOUNT_LOGIN,
              MT5_SERVER,
              MT5_TERMINAL_PATH,
            },
          },
        );
        this.child.stderr.resume();
        const worker = this.child;
        worker.once("exit", () => {
          if (this.child === worker) this.child = undefined;
        });
        worker.stdin.on("error", () => {
          if (this.child === worker) this.stop();
        });
      }
      const child = this.child,
        id = ++this.seq;
      return await new Promise((resolve, reject) => {
        const lines = createInterface({ input: child.stdout });
        const fail = (reason?: unknown) => {
          clean();
          this.stop();
          reject(
            Error(
              typeof reason === "string"
                ? reason
                : "Worker failure. Run npm run doctor.",
            ),
          );
        };
        const timer = setTimeout(
          () =>
            fail(
              "Python timeout. Check MT5 and run npm run doctor -- --probe.",
            ),
          18000,
        );
        function clean() {
          clearTimeout(timer);
          lines.close();
          child.off("error", fail);
          child.off("exit", fail);
        }
        child.once("error", fail);
        child.once("exit", fail);
        lines.once("line", (line) => {
          try {
            const data = JSON.parse(line);
            if (data.id !== id) return fail("OUT_OF_ORDER");
            if (!Number.isSafeInteger(data.at)) return fail("IPC_FAILURE");
            if (data.at > Date.now() + 2) return fail("CLOCK_DRIFT");
            if (Date.now() - data.at > 3000) return fail("POLL_DELAY");
            if (
              data.error &&
              (evidenceErrors.has(data.code) ||
                [
                  "ACCOUNT_CHANGED",
                  "NOT_CONNECTED",
                  "TERMINAL_REQUIRED",
                  "IPC_TIMEOUT",
                  "IPC_FAILURE",
                  "INVALID_RATES",
                  "HISTORY_UNAVAILABLE",
                ].includes(data.code))
            ) {
              // Preserve a healthy pipe when the market evidence was rejected.
              if (op === "snapshot" && evidenceErrors.has(data.code)) {
                clean();
                const e = data.evidence;
                reject(
                  new FeedError(
                    data.code,
                    e?.connected === true,
                    Number.isSafeInteger(e?.heartbeatAt)
                      ? e.heartbeatAt
                      : undefined,
                    typeof e?.session === "boolean" ? e.session : undefined,
                    Number.isFinite(data.workerMs) ? data.workerMs : undefined,
                  ),
                );
                return;
              }
              if (data.code === "ACCOUNT_CHANGED") {
                const k = data.evidence?.accountKind;
                this.accountKind = ["demo", "real", "other"].includes(k)
                  ? k
                  : "unknown";
              }
              return fail(data.code);
            }
            if (data.error) return fail("IPC_FAILURE");
            if (op === "snapshot") this.accountKind = "demo";
            clean();
            resolve(data.result);
          } catch {
            fail();
          }
        });
        child.stdin.write(
          JSON.stringify({
            id,
            op,
            intent,
            symbol: cfg.symbol,
            template,
            native,
          }) + "\n",
        );
      });
    } finally {
      this.busy = false;
    }
  }
}
