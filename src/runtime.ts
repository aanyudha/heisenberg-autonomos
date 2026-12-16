import { simulate } from "./experiments.js";
import { Demo } from "./demo.js";
import { Store } from "./store.js";
import { cfg, risk } from "./config.js";
import { Bridge } from "./bridge.js";
import {
  type Quote,
  initial,
  step,
  metrics,
  indicators,
  validate,
} from "./engine.js";
import { advise } from "./ai.js";
import { backup, reports } from "./files.js";
export class Runtime {
  bridge = new Bridge();
  connected = false;
  timer?: NodeJS.Timeout;
  request?: AbortController;
  ended = false;
  lastAI = 0;
  demo: Demo;
  get armed() {
    return this.demo.armed;
  }
  arm() {
    if (
      !this.connected ||
      cfg.mode !== "demo" ||
      this.s.get<string>("control", "running") !== "running" ||
      this.s.get("intent", null) ||
      this.s.get("managed", null)
    )
      throw Error("Unavailable");
    this.demo.armed = true;
  }
  constructor(
    public s: Store,
    public refresh: () => void,
  ) {
    this.demo = new Demo(s, this.bridge);
  }
  start() {
    const s = this.s;
    s.db.transaction(() => {
      s.set("policy", {
        risk,
        mode: cfg.mode,
        symbol: cfg.symbol,
        strategy: "trend/v1",
      });
      s.set("paper", s.get("paper", initial()));
      s.log("startup", { mode: cfg.mode });
      s.log("decision", { action: "WAIT", reason: "Awaiting verified quote" });
      if (!cfg.mt5) s.alert("MT5 belum terhubung. Entri dinonaktifkan.");
    })();
    void this.poll();
  }
  stop() {
    this.ended = true;
    clearTimeout(this.timer);
    this.request?.abort();
    this.bridge.stop();
  }
  control(action: string) {
    const s = this.s;
    if (action === "close") {
      if (!this.connected) throw Error("Missing feed");
      this.consume(validate(s.get("quote", null)), true);
      return;
    }
    this.demo.armed = false;
    const old = s.get<string>("control", "running");
    const next =
      action === "stop"
        ? "stopped"
        : action === "reset" && old === "stopped"
          ? "paused"
          : old === "stopped"
            ? old
            : action === "resume"
              ? "running"
              : "paused";
    s.db.transaction(() => {
      s.set("control", next);
      s.log("control", { action, old, next });
    })();
    if (next === "stopped") {
      this.connected = false;
      this.request?.abort();
      this.bridge.stop();
    }
  }
  async history() {
    if (!this.connected || this.armed) throw Error("Unavailable");
    const rows = await this.bridge.call("history");
    if (!Array.isArray(rows) || rows.length > 4000)
      throw Error("Invalid history");
    this.s.db.transaction(() => {
      let added = 0;
      for (const row of rows) {
        if (
          !["deal", "order"].includes(row?.kind) ||
          row.symbol !== cfg.symbol ||
          !Number.isSafeInteger(row.ticket)
        )
          throw Error("Invalid history");
        added += this.s.importManual(JSON.stringify(row), "MT5-" + row.kind);
      }
      this.s.log("import", { source: "MT5", added });
    })();
  }
  async capture(focus = false) {
    if (!this.connected || !cfg.desktop) throw Error("Desktop disabled");
    this.s.log("desktop", { action: focus ? "focus" : "capture" });
    const image = await this.bridge.call(focus ? "focus" : "capture");
    if (
      typeof image !== "string" ||
      !image.startsWith("iVBOR") ||
      image.length > 5000000
    )
      throw Error("Invalid capture");
    this.s.log("capture", { source: "MT5" });
    return image;
  }
  async reason() {
    if (
      this.request ||
      this.ended ||
      this.s.get<string>("control", "running") === "stopped"
    )
      return;
    if (!cfg.ai) {
      this.s.alert("AI tidak aktif. Pesan tersimpan secara lokal.");
      return;
    }
    this.request = new AbortController();
    this.lastAI = Date.now();
    try {
      await advise(this.s, this.request.signal);
    } catch {
      if (!this.ended) this.s.alert("AI tidak tersedia. Tidak ada eksekusi.");
    } finally {
      this.request = undefined;
      if (!this.ended) this.refresh();
    }
  }
  consume(q: Quote, force = false, now = Date.now()) {
    const s = this.s;
    if (now - q.at > 15000 || now < q.at) throw Error("Stale feed");
    s.db.transaction(() => {
      const a = s.get("paper", initial());
      const prior = s.get<Quote | null>("quote", null);
      if (prior && prior.at > q.at) throw Error("Out of order");
      const bar = q.bars.at(-1)![0];
      const changed = prior?.bars.at(-1)?.[0] !== bar;
      const result = step(
        a,
        q,
        now,
        cfg.mode === "paper" &&
          s.get<string>("control", "running") === "running" &&
          !force,
        force,
      );
      s.set("paper", a);
      s.set("quote", q);
      s.set("demo", q.demo);
      const market = {
        at: q.at,
        bid: q.bid,
        ask: q.ask,
        closes: q.bars.slice(-120).map((b) => b[4]),
        indicators: indicators(q.bars),
      };
      s.set("market", market);
      if (changed || !["WAIT", "HOLD"].includes(result.action)) {
        const prev = s.recent("decision", 1)[0];
        const priorBody = prev?.body as
          { ask?: number; bid?: number; action: string } | undefined;
        if (
          changed &&
          priorBody?.action === "WAIT" &&
          priorBody.ask &&
          priorBody.bid
        )
          s.log("evaluation", {
            source: prev.id,
            hypothetical: true,
            horizonMs: now - prev.at,
            buyPerLot:
              ((q.bid - priorBody.ask) / q.tick) * q.value - 7 - 2 * q.value,
            sellPerLot:
              ((priorBody.bid - q.ask) / q.tick) * q.value - 7 - 2 * q.value,
          });
        s.log("decision", {
          ...result,
          strategy: "trend/v1",
          mode: cfg.mode,
          bid: q.bid,
          ask: q.ask,
          bar,
          indicators: market.indicators,
          equity: a.equity,
        });
      }
      if (result.action === "CLOSE") {
        s.log("close", result);
        const values = s
          .recent("close", 100)
          .reverse()
          .map((x) => (x.body as { pnl: number }).pnl);
        const stats = metrics(values);
        s.set("stats", stats);
        s.log("performance", { paper: stats });
        if (values.length >= 5 && metrics(values.slice(-5)).net < 0) {
          s.alert(
            "Tinjau strategi. Lima transaksi kertas terakhir merugi secara agregat.",
          );
          s.set("control", "paused");
        }
        s.consolidate();
      }
      if (result.proposal?.reason === "capital") {
        s.log("capital", {
          required: result.proposal.required,
          equity: a.equity,
          shortfall: Math.max(0, result.proposal.required - a.equity),
          method: "max(minimum lot loss / risk fraction, twice minimum margin)",
        });
        s.alert(
          "Modal simulasi tidak mencukupi. Tunggu atau tinjau ukuran kontrak.",
        );
      }
    })();
  }
  replay() {
    const q = validate(this.s.get("quote", null));
    simulate(this.s, "MT5", q);
  }
  async poll() {
    const s = this.s;
    try {
      if (
        cfg.mt5 &&
        s.get<string>("control", "running") !== "stopped" &&
        !this.bridge.busy
      ) {
        const q = validate(await this.bridge.call("snapshot"));
        if (this.ended) return;
        if (s.get<string>("control", "running") === "stopped") return;
        this.consume(q);
        this.connected = true;
        if (cfg.mode === "demo") await this.demo.observe(q);
        if (cfg.ai && Date.now() - this.lastAI > 600000) void this.reason();
      }
      const today = new Date().toISOString().slice(0, 10);
      if (s.get("maintenance", "") !== today) {
        s.consolidate();
        reports(s);
        await backup(s);
        if (!this.ended) s.set("maintenance", today);
      }
    } catch {
      this.connected = false;
      this.demo.armed = false;
      if (!this.ended) s.alert("Pemeriksaan sistem gagal. Entri diblokir.");
    } finally {
      if (!this.ended) {
        this.refresh();
        this.timer = setTimeout(
          () => void this.poll(),
          this.connected ? (cfg.low ? 5000 : 1500) : 15000,
        );
      }
    }
  }
}
