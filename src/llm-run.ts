// Starts one full training round of Large Language Mermaid from the dashboard,
// in its own low-priority process. Shadow only: it reads history files, has no
// broker access and receives no provider or account variables.
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { setPriority, constants } from "node:os";
import { join, resolve } from "node:path";
import { root } from "./config.js";
import { llmActivity, llmLearn } from "./llm.js";

const python = resolve(".venv-mermaid/Scripts/python.exe");
const keep = /^(SYSTEMROOT|WINDIR|PATH|TEMP|TMP|USERPROFILE|LOCALAPPDATA)$/i;
let child: ChildProcess | null = null;

function publish(state: string, detail: string) {
  const dir = join(root, "mermaid_py");
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, "learn." + process.pid + ".tmp");
  writeFileSync(tmp, JSON.stringify({ state, detail, heartbeat: Date.now() }));
  renameSync(tmp, join(dir, "learn.json"));
}

export function startLearning(
  file = python,
  args = ["-m", "mermaid_py", "learn", "--source", "history"],
) {
  const act = llmActivity();
  if (child || (act?.alive && (act as { state?: string }).state === "training"))
    return false;
  if (!existsSync(file)) throw Error("Mermaid Python unavailable");
  publish("starting", "");
  const p = spawn(file, args, {
    env: {
      ...Object.fromEntries(
        Object.entries(process.env).filter(([k]) => keep.test(k)),
      ),
      MERMAID_PY_DATA: join(root, "mermaid_py"),
      MERMAID_PY_SIGNALS: join(root, "backtests", "signals.json"),
    },
    stdio: "ignore",
    windowsHide: true,
  });
  child = p;
  const finish = () => {
    if (child !== p) return;
    child = null;
    const state = llmLearn()?.state;
    if (state !== "done" && state !== "error") publish("error", "INTERRUPTED");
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
export function stopLearning() {
  child?.kill();
}
