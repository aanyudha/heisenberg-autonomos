import { reliability, acknowledge } from "./incidents.js";
import Fastify from "fastify";
import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import websocket from "@fastify/websocket";
import rate from "@fastify/rate-limit";
import { Type as T } from "@sinclair/typebox";
import { createHash, randomBytes } from "node:crypto";
import {
  type Owner,
  type Session,
  matchesOwner,
  newOwner,
  passwordLimits,
  sessionValid,
} from "./owner-auth.js";
import {
  readFileSync,
  readdirSync,
  writeFileSync,
  rmSync,
  statfsSync,
} from "node:fs";
import { freemem, totalmem, cpus } from "node:os";
import { preview } from "./illustration.js";
import { native, frames } from "./template.js";
import { simulate } from "./experiments.js";
import { Store } from "./store.js";
import { root, cfg, risk, ml, symbolFile } from "./config.js";
import { backup, reports } from "./files.js";
import { diagnostics } from "./diagnostics.js";
import { Runtime } from "./runtime.js";
const s = new Store();
const app = Fastify({
  logger: {
    name: "Heisenberg Autonomos",
    redact: ["req.headers.cookie", "body"],
  },
  logController: new Fastify.LogController({ disableRequestLogging: true }),
  bodyLimit: 8192,
  ajv: { customOptions: { removeAdditional: false, coerceTypes: false } },
});
const host = "127.0.0.1:" + cfg.port;
// With REMOTE_ACCESS=tailscale the owner's own devices may open the dashboard
// through `tailscale serve`, which forwards tailnet requests to this loopback
// listener. Only Tailscale addresses (100.64.0.0/10) and *.ts.net names are
// accepted, so DNS rebinding from other sites stays refused. The server still
// listens on 127.0.0.1 only and every API call still needs the owner login.
const tailnet = (h = "") =>
  process.env.REMOTE_ACCESS === "tailscale" &&
  (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}(:\d{1,5})?$/.test(
    h,
  ) ||
    /^[a-z0-9-]{1,63}\.[a-z0-9-]{1,63}\.ts\.net(:\d{1,5})?$/i.test(h));
const allowedHost = (h = "") => h === host || tailnet(h);
const sameOrigin = (h = "", origin = "") =>
  origin === "http://" + h || (tailnet(h) && origin === "https://" + h);
const token = () => randomBytes(32).toString("hex");
const setup = root + "/setup.token";
const bootstrap = s.get("owner", null) ? "" : token();
if (bootstrap) writeFileSync(setup, bootstrap, { mode: 0o600 });
const sessions = new Map<string, Session>();
const authEpoch = () => s.get<number>("authEpoch", 0);
const valid = (id = "") => sessionValid(sessions, id, authEpoch());
const refresh = () => {
  for (const socket of app.websocketServer.clients)
    if (socket.readyState === 1) socket.send("refresh " + Date.now());
};
await app.register(cookie);
await app.register(helmet, {
  contentSecurityPolicy: {
    directives: {
      "upgrade-insecure-requests": null,
      "connect-src": [
        "'self'",
        (req) => {
          const h = req.headers.host ?? "";
          return allowedHost(h) ? "ws://" + h + " wss://" + h : "ws://" + host;
        },
      ],
    },
  },
});
await app.register(rate, { max: 240, timeWindow: 60000 });
await app.register(websocket, { options: { maxPayload: 256 } });
app.addHook("onRequest", async (req, res) => {
  if (
    !allowedHost(req.headers.host) ||
    ((req.method === "POST" || req.headers.upgrade) &&
      !sameOrigin(req.headers.host, req.headers.origin))
  )
    return res.code(403).send();
  res.header("Cache-Control", "no-store");
  if (req.routeOptions.url?.startsWith("/api/") && !valid(req.cookies.sid))
    return res.code(401).send();
});
app.setErrorHandler((err: Error & { statusCode?: number }, _, res) => {
  res.code(err.statusCode ?? 500).send({ error: "Request failed" });
});
for (const name of [
  "index.html",
  ...readdirSync("web/dist/assets")
    .filter((x) => /^[\w.-]+\.(css|js)$/.test(x))
    .map((x) => "assets/" + x),
]) {
  const bytes = readFileSync("web/dist/" + name);
  app.get(name === "index.html" ? "/" : "/" + name, (_, r) =>
    r
      .type(
        name.endsWith("js")
          ? "text/javascript"
          : name.endsWith("css")
            ? "text/css"
            : "text/html",
      )
      .send(bytes),
  );
}
app.get("/setup", () => ({ needed: !s.get("owner", null) }));
app.post<{ Body: { password: string; code: string } }>(
  "/login",
  {
    config: { rateLimit: { max: 6, timeWindow: 60000 } },
    schema: {
      body: T.Object(
        {
          password: T.String(passwordLimits),
          code: T.String({ maxLength: 64 }),
        },
        { additionalProperties: false },
      ),
    },
  },
  async (req, res) => {
    const owner = s.get<Owner | null>("owner", null);
    if (
      owner
        ? !matchesOwner(req.body.password, owner)
        : !bootstrap || req.body.code !== bootstrap
    ) {
      s.log("auth", { ok: false });
      return res.code(401).send();
    }
    if (!owner) {
      s.set("owner", newOwner(req.body.password));
      rmSync(setup, { force: true });
    }
    for (const id of sessions.keys()) if (!valid(id)) sessions.delete(id);
    const sid = token();
    sessions.set(sid, {
      exp: Date.now() + 8 * 3600000,
      epoch: authEpoch(),
    });
    s.log("auth", { ok: true });
    return res
      .setCookie("sid", sid, {
        httpOnly: true,
        sameSite: "strict",
        path: "/",
        maxAge: 28800,
      })
      .send({ ok: true });
  },
);
app.post("/api/logout", (req, res) => {
  sessions.delete(req.cookies.sid!);
  res.clearCookie("sid", { path: "/" }).send({ ok: true });
});
app.get("/api/ws", { websocket: true }, (ws, req) => {
  const timer = setInterval(() => {
    if (!valid(req.cookies.sid)) ws.close(1008);
    else ws.ping();
  }, 15000);
  ws.on("message", () => ws.close(1008));
  ws.on("close", () => clearInterval(timer));
  ws.send("connected");
});
import { Mermaid, summary, actions, sources } from "./mermaid.js";
import { History } from "./history.js";
import { reportSummary, paperRealized } from "./reports.js";
import { configView } from "./config-view.js";
import { mt5Health, type HealthMemory } from "./health.js";
const mermaid = new Mermaid(s, refresh);
const runtime = new Runtime(s, refresh, mermaid);
import { Bridge } from "./bridge.js";
import { refreshTrades, tradeReview } from "./trade-review.js";
if (ml.enabled) {
  try {
    mermaid.history = new History(
      s,
      new Bridge(true),
      refresh,
      () => mermaid.historyReady(),
      () => runtime.priority,
    );
    s.set("ml:historyUnavailable", false);
  } catch {
    s.set("ml:historyUnavailable", true);
    s.alert(
      "Histori · STORAGE · Periksa izin, ruang dan integritas history.db lalu mulai ulang.",
    );
  }
}
import { view, save, observeCosts, historyResult } from "./cost-store.js";
import type { Settings, HistoryEvidence } from "./costs.js";
import type { Snapshot } from "./analysis.js";
import { llmExplain, llmStatus } from "./llm.js";
import { backtestStatus } from "./backtest.js";
import { overview } from "./overview.js";
import { startBacktest, stopBacktest } from "./backtest-run.js";
import { startLearning, stopLearning } from "./llm-run.js";
import { ensureServe, pollLlm, stopServe } from "./llm-exec.js";
import { selectedSource } from "./signal.js";
import { newsStatus, refresh as refreshNews } from "./news.js";
import { updateReleases } from "./releases.js";
app.get("/api/costs", () => view(s));
app.post<{ Body: { action: string; version: number; settings?: Settings } }>(
  "/api/costs",
  { config: { rateLimit: { max: 30, timeWindow: 60000 } } },
  async (req, res) => {
    try {
      const { action, version, settings } = req.body;
      if (
        Object.keys(req.body).some(
          (k) => !["action", "settings", "version"].includes(k),
        ) ||
        !Number.isSafeInteger(version)
      )
        return res.code(400).send();
      let result;
      if (action === "validate" && settings) {
        result = view(s, settings);
        if (result.saved.version !== version) throw Error("CONFLICT");
      } else if (action === "save" && settings)
        result = save(s, version, settings);
      else if (action === "restore") result = save(s, version);
      else if (
        (action === "discover" || action === "history") &&
        (cfg.mode === "observer" || (cfg.mode === "demo" && !runtime.armed)) &&
        cfg.mt5 &&
        !runtime.bridge.busy &&
        s.get<string>("control", "running") !== "stopped"
      ) {
        if (action === "history") {
          const data = (await runtime.bridge.call(
            "costHistory",
          )) as HistoryEvidence;
          result = historyResult(s, data);
        } else {
          const q = (await runtime.bridge.call("snapshot")) as Snapshot;
          if (!observeCosts(s, q, Date.now(), true)) throw Error();
          result = view(s);
        }
      } else return res.code(422).send();
      if (action !== "validate") {
        runtime.disarm();
        refresh();
      }
      return result;
    } catch (e) {
      return res
        .code(e instanceof Error && e.message === "CONFLICT" ? 409 : 422)
        .send();
    }
  },
);
app.get("/api/mermaid/status", () => summary(s));
// Large Language Mermaid monitor: read-only, loopback API, no execution path.
app.get("/api/llm/status", () => llmStatus());
// Display only: neuron values of the active model for the animation, never used to trade.
app.get("/api/llm/explain", () => llmExplain());
// Read-only facts behind the system summary on the trading page.
app.get("/api/overview", () => overview(s));
// Read-only: results of a backtest that runs in its own process.
app.get("/api/backtest/status", () => backtestStatus());
app.post(
  "/api/backtest/run",
  { config: { rateLimit: { max: 10, timeWindow: 60000 } } },
  (_, res) =>
    startBacktest()
      ? res.code(202).send({ ok: true })
      : res.code(409).send({ error: "Backtest already running" }),
);
// The economic calendar is information only. It never holds or sends orders.
app.get("/api/news", () => newsStatus());
// Closed demo orders next to Mermaid's prediction for the same hour.
let tradesBusy = false;
app.get("/api/trades", () => tradeReview(s));
app.post(
  "/api/trades/refresh",
  { config: { rateLimit: { max: 4, timeWindow: 60000 } } },
  async (_, res) => {
    if (tradesBusy || !cfg.mt5) return res.code(409).send();
    tradesBusy = true;
    try {
      await refreshTrades(s, new Bridge(true));
    } catch {
      return res.code(503).send({ error: "MT5 history unavailable" });
    } finally {
      tradesBusy = false;
    }
    return tradeReview(s);
  },
);
app.post(
  "/api/news/refresh",
  { config: { rateLimit: { max: 4, timeWindow: 60000 } } },
  async () => {
    await refreshNews();
    return newsStatus();
  },
);
app.post(
  "/api/llm/learn",
  { config: { rateLimit: { max: 10, timeWindow: 60000 } } },
  (_, res) =>
    startLearning()
      ? res.code(202).send({ ok: true })
      : res.code(409).send({ error: "Training already running" }),
);
app.get("/api/mermaid/jobs", () =>
  s.db
    .prepare("SELECT body FROM mermaid_jobs ORDER BY start DESC LIMIT 20")
    .all()
    .map((row) => JSON.parse((row as { body: string }).body)),
);
app.get("/api/mermaid/predictions", () => mermaid.decisions());
app.get("/api/mermaid/registry", () => summary(s).versions);
app.get<{ Params: { id: string } }>(
  "/api/mermaid/comparison/:id",
  (req, res) => mermaid.report(req.params.id) ?? res.code(404).send(),
);
app.post<{ Body: Parameters<Mermaid["control"]>[0] }>(
  "/api/mermaid/control",
  {
    config: { rateLimit: { max: 30, timeWindow: 60000 } },
    schema: {
      body: T.Object(
        {
          request: T.String({ format: "uuid" }),
          action: T.Union(actions.map((x) => T.Literal(x))),
          source: T.Optional(T.Union(sources.map((x) => T.Literal(x)))),
          from: T.Optional(T.Integer()),
          to: T.Optional(T.Integer()),
          version: T.Optional(T.String({ format: "uuid" })),
          confirm: T.Optional(T.Boolean()),
          hours: T.Optional(T.Union([T.Literal(1), T.Literal(24)])),
        },
        { additionalProperties: false },
      ),
    },
  },
  (req, res) => {
    try {
      mermaid.control(req.body);
      return res.code(202).send({ ok: true });
    } catch {
      return res.code(409).send({ error: "Mermaid unavailable or busy" });
    }
  },
);
app.get("/api/illustration", () => preview());
app.get<{ Querystring: { lang?: string } }>("/api/config", (req) =>
  configView(req.query.lang === "en"),
);
app.get<{
  Querystring: {
    from?: string;
    to?: string;
    channel?: string;
    symbol?: string;
  };
}>(
  "/api/reports",
  {
    schema: {
      querystring: T.Object({
        from: T.Optional(T.String({ maxLength: 20 })),
        to: T.Optional(T.String({ maxLength: 20 })),
        channel: T.Optional(
          T.Union([T.Literal("demo"), T.Literal("paper"), T.Literal("all")]),
        ),
        symbol: T.Optional(T.String({ maxLength: 30 })),
      }),
    },
  },
  (req) => {
    const from = req.query.from ? Number(req.query.from) : undefined;
    const to = req.query.to ? Number(req.query.to) : undefined;
    return reportSummary(s, {
      from: Number.isFinite(from) ? from : undefined,
      to: Number.isFinite(to) ? to : undefined,
      channel: req.query.channel,
      symbol: req.query.symbol,
    });
  },
);
app.get(
  "/api/diagnostics",
  { config: { rateLimit: { max: 8, timeWindow: 60000 } } },
  async () => ({
    ...(await diagnostics(s)),
    lastProbe: s.get("lastProbe", null),
  }),
);
app.get<{ Params: { kind: string; key: string } }>(
  "/api/chart/:kind/:key",
  async (req, res) => {
    const { kind, key } = req.params;
    if (!frames.includes(key)) return res.code(404).send();
    const historical = s.get<{
      verified: boolean;
      images?: Record<string, string>;
    } | null>("historicalVerification", null);
    if (kind === "historical" && historical?.verified) {
      const png = readFileSync(
        root + "/mt5-check/MQL5/Files/HA53_" + key + ".png",
      );
      if (
        createHash("sha256").update(png).digest("hex") !==
        historical.images?.[key]
      )
        return res.code(409).send();
      return res.type("image/png").send(png);
    }
    if (
      kind !== "native" ||
      !native ||
      !runtime.connected ||
      runtime.armed ||
      runtime.bridge.busy
    )
      return res.code(409).send();
    const image = await runtime.bridge.call("chart", key);
    if (typeof image !== "string" || !image.startsWith("iVBOR"))
      return res.code(422).send();
    return res.type("image/png").send(Buffer.from(image, "base64"));
  },
);
// Section 60 RC7: the offline historical bundle (data/mt5-check) is not
// current market evidence. Expose its real bar range so the UI can say so.
let historicalBars: { from: number; to: number } | null | undefined;
function historicalRange() {
  if (historicalBars !== undefined) return historicalBars;
  try {
    const rows = readFileSync(root + "/mt5-check/MQL5/Files/H1.csv", "utf8")
      .trim()
      .split(/\r?\n/);
    const from = Number(rows[0].split(",")[0]),
      to = Number(rows.at(-1)!.split(",")[0]);
    historicalBars =
      Number.isSafeInteger(from) && Number.isSafeInteger(to) && from <= to
        ? { from, to }
        : null;
  } catch {
    historicalBars = null;
  }
  return historicalBars;
}
// Section 60 M2: last successful time per MT5 component, persisted so a
// restart or a later failure never hides when a component was last healthy.
const healthMemory = s.get<HealthMemory>("mt5HealthLastOk", {});
let savedHealthMemory = JSON.stringify(healthMemory);
function health() {
  const h = mt5Health(
    {
      inspection: s.get("inspection", null),
      feed: runtime.feed.status(),
      clockRecovery: s.get("clockRecovery", null),
      control: s.get<string>("control", "running"),
      analysis: s.get("analysis", null),
      frames,
      now: Date.now(),
    },
    healthMemory,
  );
  const next = JSON.stringify(healthMemory);
  if (next !== savedHealthMemory) {
    savedHealthMemory = next;
    s.set("mt5HealthLastOk", healthMemory);
  }
  return h;
}
function nextSymbol() {
  try {
    const v = (
      JSON.parse(readFileSync(symbolFile, "utf8")) as { symbol?: unknown }
    ).symbol;
    return typeof v === "string" ? v : cfg.symbol;
  } catch {
    return cfg.symbol;
  }
}
app.get("/api/state", () => {
  const disk = statfsSync(root);
  return {
    feed: runtime.feed.status(),
    mt5Health: health(),
    mermaid: summary(s),
    observedMermaid: s.get("ml:latest:observed", null),
    workspace: {
      template: s.get("workspace", null),
      native,
      historical: s.get<{ message: string } | null>(
        "historicalVerification",
        null,
      )?.message,
      historicalRange: historicalRange(),
      inspection: s.get("inspection", null),
      analysis: s.get("analysis", null),
      failure: s.get("failure", null),
      recovered: s.get("lastRecovered", null),
      vision: s.get("vision", null),
      workflow: s.get("workflow", null),
      post: s.get("postTrade", null),
      monitor: s.get(
        s.get("managed", null) ? "demoMonitor" : "paperMonitor",
        null,
      ),
    },
    mode: runtime.mode,
    autonomy: runtime.panel(),
    symbol: cfg.symbol,
    // Takes effect at the next start of the app.
    nextSymbol: nextSymbol(),
    risk,
    ai: cfg.ai,
    chat: cfg.chat,
    control: s.get("control", "running"),
    reliability: reliability(s),
    ack: s.get("ack", 0),
    events: s.recent(undefined, 80),
    clockRecovery: s.get("clockRecovery", null),
    market: s.get("market", null),
    realized: paperRealized(s),
    paper: s.get("paper", null),
    stats: s.get("stats", null),
    demo: runtime.connected ? s.get("demo", null) : null,
    armed: runtime.armed,
    connected: runtime.connected,
    usage: s.get("usage", null),
    health: {
      cpu: cpus().length,
      ram: Math.round(100 * (1 - freemem() / totalmem())),
      diskGB: Math.round((disk.bavail * disk.bsize) / 1e9),
      uptime: Math.round(process.uptime()),
    },
  };
});
app.get<{ Querystring: { q?: string } }>(
  "/api/memory",
  {
    schema: {
      querystring: T.Object({ q: T.Optional(T.String({ maxLength: 80 })) }),
    },
  },
  (req) => s.find(req.query.q),
);
app.post<{ Body: { action: string; value?: string } }>(
  "/api/action",
  {
    schema: {
      body: T.Object(
        {
          action: T.String({ maxLength: 30 }),
          value: T.Optional(T.String({ maxLength: 4000 })),
        },
        { additionalProperties: false },
      ),
    },
  },
  async (req, res) => {
    const { action, value = "" } = req.body;
    switch (action) {
      case "start-paper":
      case "start-observer":
      case "stop-demo":
        runtime.select(action === "start-paper" ? "paper" : "observer");
        if (action === "stop-demo") runtime.demo.revokeManagement();
        break;
      case "management":
        runtime.setPolicy(value);
        break;
      case "signal-source":
        runtime.setSignalSource(value);
        break;
      case "instrument":
        runtime.setInstrument(value);
        break;
      case "signal-override":
        runtime.setSignalOverride(value);
        break;
      case "prepare-demo":
      case "arm-demo":
      case "start-demo":
      case "preview-test":
      case "confirm-test":
        await runtime.authorize(action, value);
        break;
      case "pause":
      case "resume":
      case "stop":
      case "reset":
      case "close":
        runtime.control(action);
        break;
      case "chat":
      case "preference":
      case "manual":
        if (action === "chat" && !cfg.chat) return res.code(403).send();
        if (!value.trim() || /sk-[\w-]{16,}|password\s*[:=]/i.test(value))
          return res.code(400).send();
        if (action === "manual") s.importManual(value, "dashboard");
        else {
          s.remember(action, "Owner", value, "owner");
          s.log(action, { message: value });
          if (action === "chat") void runtime.reason();
        }
        break;
      case "disable":
        s.db
          .prepare(
            "UPDATE memory SET status='disabled', updated=?,version=version+1 WHERE id=?",
          )
          .run(Date.now(), value);
        break;
      case "delete":
        s.db.prepare("DELETE FROM memory WHERE id=?").run(value);
        break;
      case "ack":
        acknowledge(s);
        break;
      case "backup":
        await backup(s);
        break;
      case "reports":
        reports(s);
        break;
      case "history":
        await runtime.history();
        break;
      case "focus":
      case "capture":
        return {
          image: await runtime.capture(action === "focus"),
          at: Date.now(),
        };
      case "synthetic":
        simulate(s, "synthetic");
        break;
      case "backtest":
        runtime.replay();
        break;
      default:
        return res.code(400).send();
    }
    s.log("audit", { action });
    refresh();
    return { ok: true };
  },
);
await app.listen({ host: "127.0.0.1", port: cfg.port });
runtime.start();
const newsTimer =
  process.env.HA_TEST === "1"
    ? undefined
    : setInterval(
        () => void refreshNews().finally(() => void updateReleases()),
        6 * 3600000,
      );
// US first-release values for the judge follow the schedule (owner approved, 1 Jan 2027).
if (newsTimer) void refreshNews().finally(() => void updateReleases());
// Large Language Mermaid runs beside the app; its prediction is read only
// while B or C is selected.
const llmTimer =
  process.env.HA_TEST === "1" || !ml.enabled
    ? undefined
    : setInterval(() => {
        if (selectedSource(s) !== "trend")
          void ensureServe().then(() => pollLlm(s));
      }, 15000);
if (llmTimer) void ensureServe();
async function shutdown() {
  clearInterval(newsTimer);
  clearInterval(llmTimer);
  stopServe();
  stopLearning();
  stopBacktest();
  runtime.stop();
  mermaid.stop();
  await runtime.maintenance;
  await mermaid.running;
  await mermaid.history?.stop();
  for (const ws of app.websocketServer.clients) ws.terminate();
  await app.close();
  s.db.close();
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
