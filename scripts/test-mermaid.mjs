import { spawnSync } from "node:child_process";
const py =
  process.platform === "win32"
    ? ".venv-mermaid/Scripts/python.exe"
    : ".venv-mermaid/bin/python";
const result = spawnSync(
  py,
  ["-m", "unittest", "discover", "-s", "python/mermaid", "-v"],
  { stdio: "inherit", windowsHide: true },
);
process.exitCode = result.status ?? 1;
