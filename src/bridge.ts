import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { template, native } from "./template.js";
import { cfg } from "./config.js";
export class Bridge {
  child?: ChildProcessWithoutNullStreams;
  busy = false;
  seq = 0;
  stop() {
    this.child?.kill();
    this.child = undefined;
  }
  async call(
    op:
      "ping" | "chart" | "snapshot" | "capture" | "demo" | "history" | "focus",
    intent?: unknown,
  ): Promise<unknown> {
    if (
      (op === "demo" && cfg.mode !== "demo") ||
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
        this.child = spawn(
          ".venv/Scripts/python.exe",
          ["-u", "python/bridge.py"],
          {
            windowsHide: true,
            env: {
              DEMO_EXECUTION: cfg.mode === "demo" ? "true" : "false",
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
            if (
              data.error &&
              [
                "ACCOUNT_CHANGED",
                "NOT_CONNECTED",
                "TERMINAL_REQUIRED",
                "CHART_UNAVAILABLE",
                "IPC_TIMEOUT",
                "NO_CLOCK",
                "NO_TICK",
                "CLOCK_DRIFT",
                "TICK_MISMATCH",
              ].includes(data.code)
            )
              return fail(data.code);
            if (
              data.id !== id ||
              data.error ||
              // Windows Node and Python wall reads can differ by 1 ms on IPC.
              // This allowance is only for transport. Quotes reject any future tick.
              data.at > Date.now() + 2 ||
              Date.now() - data.at > 3000 ||
              !Number.isFinite(data.at)
            )
              return fail();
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
