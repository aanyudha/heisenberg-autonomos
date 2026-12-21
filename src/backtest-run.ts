// Starts the strategy A backtest from the dashboard in its own low-priority
// process. It has no broker access and shares no state with a demo session.
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { setPriority, constants } from "node:os";
import { fileURLToPath } from "node:url";
import { backtestStatus, publish } from "./backtest.js";

const script = fileURLToPath(new URL("./backtest-cli.js", import.meta.url));
// The child reads files only, so provider or account variables are not passed on.
const keep =
  /^(HA_\w+|NODE_OPTIONS|SYSTEMROOT|WINDIR|PATH|TEMP|TMP|MT5_ENABLED)$/i;
let child: ChildProcess | null = null;

export function startBacktest(entry = script) {
  if (child || backtestStatus().status?.state === "running") return false;
  if (!existsSync(entry)) throw Error("Backtest unavailable");
  const started = Date.now();
  const base = { started, stage: "load" as const, progress: 0 };
  publish({ ...base, state: "running", heartbeat: started });
  const p = spawn(process.execPath, [entry], {
    env: Object.fromEntries(
      Object.entries(process.env).filter(([k]) => keep.test(k)),
    ),
    stdio: "ignore",
    windowsHide: true,
  });
  child = p;
  const timer = setTimeout(() => p.kill(), 300000);
  let ended = false;
  const finish = () => {
    if (ended) return;
    ended = true;
    clearTimeout(timer);
    child = null;
    if (backtestStatus().status?.state === "running")
      publish({
        ...base,
        state: "error",
        heartbeat: Date.now(),
        error: "INTERRUPTED",
      });
  };
  p.once("error", finish);
  p.once("exit", finish);
  try {
    if (p.pid) setPriority(p.pid, constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    // Priority is a courtesy to the running app, not a requirement.
  }
  return true;
}
export function stopBacktest() {
  child?.kill();
}
