import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
function run(cmd, ...args) {
  const r = spawnSync(cmd, args, { stdio: "inherit" });
  if (r.status !== 0)
    throw Error("Check 64-bit Python installation and network access: " + cmd);
}
const win = process.platform === "win32";
const python = win ? ".venv/Scripts/python.exe" : ".venv/bin/python";
if (!existsSync(python))
  run(
    process.env.PYTHON_PATH || (win ? "python" : "python3"),
    "-m",
    "venv",
    ".venv",
  );
run(python, "-c", 'import struct; assert struct.calcsize("P")==8');
run(python, "-m", "pip", "install", "-r", "python/requirements.txt");
run(python, "-m", "pip", "check");
if (process.env.MERMAID_ENABLED !== "false")
  await import("./setup-mermaid.mjs");
