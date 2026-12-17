import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
const win = process.platform === "win32",
  py = win ? ".venv-mermaid/Scripts/python.exe" : ".venv-mermaid/bin/python";
function run(cmd, ...args) {
  if (
    spawnSync(cmd, args, { stdio: "inherit", windowsHide: true }).status !== 0
  )
    throw Error(
      "Mermaid setup failed. Use a compatible x64 MERMAID_PYTHON and check wheel availability.",
    );
}
if (!existsSync(py))
  run(
    process.env.MERMAID_PYTHON ||
      process.env.PYTHON_PATH ||
      (win ? "python" : "python3"),
    "-m",
    "venv",
    ".venv-mermaid",
  );
run(
  py,
  "-I",
  "-c",
  "import struct,sys; assert struct.calcsize('P')==8; print(sys.version.split()[0])",
);
run(
  py,
  "-I",
  "-m",
  "pip",
  "install",
  "--only-binary=:all:",
  "-r",
  "python/mermaid/requirements.txt",
);
run(py, "-I", "-m", "pip", "check");
run(
  py,
  "-I",
  "-c",
  "import numpy, sklearn, scipy, threadpoolctl;print(numpy.__version__,sklearn.__version__,scipy.__version__)",
);
