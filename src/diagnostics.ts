import { check } from "./mermaid.js";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { statfsSync, existsSync } from "node:fs";
import { cpus, totalmem, freemem } from "node:os";
import { cfg, root } from "./config.js";
import { Bridge } from "./bridge.js";
import { native, frames } from "./template.js";
import type { Store } from "./store.js";
import { mt5Health } from "./health.js";
export async function diagnostics(s: Store, probe = false) {
  const lastFeed = s.db
    .prepare("SELECT body FROM feed_samples ORDER BY id DESC LIMIT 1")
    .get() as { body: string } | undefined;
  const persistedHealth = mt5Health({
    inspection: s.get("inspection", null),
    feed: {
      last: lastFeed ? JSON.parse(lastFeed.body) : null,
      lastVerified: s.get<number | null>("lastVerifiedFeed", null),
    },
    clockRecovery: s.get("clockRecovery", null),
    control: s.get<string>("control", "running"),
    analysis: s.get("analysis", null),
    frames,
  }, { ...s.get<Record<string, number>>("mt5HealthLastOk", {}) });
  const disk = statfsSync(root);
  const win = process.platform === "win32";
  const python = win ? ".venv/Scripts/python.exe" : ".venv/bin/python";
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
  let worker: Record<string, unknown>;
  try {
    const { stdout } = await promisify(execFile)(
      python,
      ["python/diagnostics.py", ...(probe ? ["--probe"] : [])],
      {
        windowsHide: true,
        timeout: 20000,
        env: {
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
          DEFAULT_SYMBOL: cfg.symbol,
        },
      },
    );
    worker = JSON.parse(stdout);
  } catch {
    worker = {
      error: "Python unavailable. Run npm run setup with 64-bit Python.",
    };
  }
  if (win && worker.sdk) {
    const child = new Bridge();
    try {
      worker.ipcHeartbeat =
        (await child.call("ping")) === "pong" &&
        (await child.call("ping")) === "pong";
    } catch {
      worker.ipcHeartbeat = false;
    } finally {
      child.stop();
    }
  }
  const ms = await check(s);
  const result = {
    provider: cfg.provider,
    openai: cfg.openai,
    chat: cfg.chat,
    mermaid: {
      enabled: ms.enabled,
      installed: ms.installed,
      status: ms.status,
      compatibility: ms.compatibility,
      blockers: ms.blockers,
      health: ms.health,
      python: ms.health?.python,
      dependencies: ms.health?.libraries,
      source: ms.source,
      historyUnavailable: ms.historyUnavailable,
      history: ms.history && {
        status: ms.history.status,
        counts: ms.history.counts,
        targets: ms.history.targets,
        exhausted: ms.history.exhausted,
        error: ms.history.error,
        hint: ms.history.hint,
        lastSync: ms.history.lastSync,
        nextSync: ms.history.nextSync,
      },
      rejected: ms.info?.reasons,
      datasetReady: !!ms.info?.ready,
      trainingReady: ms.trainingReady,
      active: !!ms.active,
      validated: !!ms.versions[0]?.checked,
      integrity: ms.integrity ?? null,
      candidate: !!ms.candidate,
      predictionReady: ms.predictionReady,
      productionPredictionReady: ms.productionPredictionReady,
      researchPredictionReady: ms.researchPredictionReady,
      researchCounts: ms.researchCounts,
      auto: ms.auto,
      retrain: ms.retrain,
      paused: ms.paused,
      memory: ms.counts,
      shadow: true,
      execution: false,
    },
    at: new Date().toISOString(),
    node: process.version,
    cpu: cpus().length,
    ramFreeMB: Math.floor(freemem() / 1048576),
    ramTotalMB: Math.floor(totalmem() / 1048576),
    diskFreeGB: Math.floor((disk.bavail * disk.bsize) / 1073741824),
    database: s.db.pragma("quick_check", { simple: true }),
    journal: s.db.pragma("journal_mode", { simple: true }),
    mode: cfg.mode,
    mt5: cfg.mt5,
    symbol: cfg.symbol,
    frames,
    native,
    ai: cfg.ai,
    aiIssue: cfg.aiIssue || null,
    mt5Issue: cfg.mt5Issue || null,
    keyConfigured:
      !!process.env.OPENAI_API_KEY || existsSync(root + "/openai.enc"),
    modelConfigured: !!cfg.model,
    worker,
    mt5Health: persistedHealth,
  };
  if (probe) s.set("lastProbe", result);
  return result;
}
