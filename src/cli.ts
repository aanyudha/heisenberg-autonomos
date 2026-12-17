import { writeFileSync } from "node:fs";
import { Mermaid, summary, sources, type Source } from "./mermaid.js";
import { randomUUID } from "node:crypto";
import { diagnostics } from "./diagnostics.js";
import { root } from "./config.js";
import { simulate } from "./experiments.js";
import { verifyHistory } from "./verification.js";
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
      case "verify:history":
        console.log(verifyHistory(s));
        break;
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
      case "mermaid:train":
      case "mermaid:compare": {
        const service = new Mermaid(s, () => {}, false);
        if (arg) {
          if (!sources.includes(arg as Source)) throw Error("Invalid source");
          service.control({
            request: randomUUID(),
            action: "source",
            source: arg as Source,
          });
        }
        service.control({
          request: randomUUID(),
          action: cmd === "mermaid:train" ? "train" : "compare",
        });
        await service.running;
        const state = summary(s);
        console.log({
          source: state.source,
          status: state.status,
          samples: state.info?.usable,
          job: state.job,
          metrics:
            cmd === "mermaid:compare" && state.versions[0]
              ? service.report(state.versions[0].id)?.holdout.scores
              : undefined,
        });
        if (state.job?.error) process.exitCode = 1;
        break;
      }
      case "doctor": {
        console.log(await diagnostics(s, arg === "--probe"));
        break;
      }
      default:
        throw Error("Unknown command");
    }
  } finally {
    s.db.close();
  }
}
