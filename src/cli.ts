import { writeFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { root, cfg } from "./config.js";
import { simulate } from "./experiments.js";
import { Store } from "./store.js";
import { backup, restore, ingest, reports } from "./files.js";
const [cmd, arg, confirm] = process.argv.slice(2);
if (cmd === "restore") {
  if (confirm !== "--confirm")
    throw Error("Stop server, supply trusted backup filename and --confirm");
  await restore(arg);
} else {
  const s = new Store();
  try {
    switch (cmd) {
      case "backtest":
        console.log(simulate(s, arg ?? "synthetic"));
        break;
      case "backup":
        console.log(await backup(s));
        break;
      case "reports:generate":
        reports(s);
        break;
      case "memory:import":
        if (confirm !== "--confirm")
          throw Error("Supply filename in data/imports and --confirm");
        console.log("Imported", ingest(s, arg));
        break;
      case "memory:export":
        writeFileSync(
          root + "/exports/memory.json",
          JSON.stringify(s.db.prepare("SELECT * FROM memory").all()),
        );
        break;
      case "journal:export":
        writeFileSync(
          root + "/exports/journal.json",
          JSON.stringify(s.db.prepare("SELECT * FROM events").all()),
        );
        break;
      case "memory:consolidate":
        s.consolidate();
        break;
      case "doctor": {
        const py = spawnSync(
          process.platform === "win32"
            ? ".venv/Scripts/python.exe"
            : ".venv/bin/python",
          ["python/bridge.py", "doctor"],
          { encoding: "utf8", timeout: 15000 },
        );
        console.log({
          node: process.version,
          database: s.db.pragma("quick_check"),
          mode: cfg.mode,
          ai: cfg.ai,
          mt5: cfg.mt5,
          terminal: existsSync(
            process.env.MT5_TERMINAL_PATH ||
              "C:/Program Files/MetaTrader 5/terminal64.exe",
          ),
          worker: py.stdout || "Run npm run setup and check Python",
        });
        break;
      }
      default:
        throw Error("Unknown command");
    }
  } finally {
    s.db.close();
  }
}
