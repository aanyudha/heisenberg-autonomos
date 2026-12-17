import { createHash, randomUUID } from "node:crypto";
import { initial, mark, validate, type Quote } from "./engine.js";
import { Store } from "./store.js";
import {
  Cycle,
  review,
  evaluate,
  positionStatus,
  type Review,
} from "./workflow.js";
import type { Snapshot } from "./analysis.js";
import { template, frames } from "./template.js";
import { cfg, risk } from "./config.js";
import type { Bridge } from "./bridge.js";
type Order = {
  volume: number;
  stop: number;
  target: number;
  entry: number;
  side: number;
};
type Intent = Order & { id: number; at: number };
export const identity = () =>
  createHash("sha256")
    .update(
      JSON.stringify([
        process.env.MT5_SERVER,
        process.env.MT5_ACCOUNT_LOGIN,
        cfg.symbol,
      ]),
    )
    .digest("hex");
export function matches(intent: Intent, q: Quote) {
  const d = q.demo;
  return (
    d.positions === 1 &&
    d.owned === 1 &&
    d.pending === 0 &&
    d.side === intent.side &&
    Math.abs(d.volume - intent.volume) < 1e-8 &&
    Math.abs(d.stop - intent.stop) < q.tick / 2 &&
    Math.abs(d.target - intent.target) < q.tick / 2 &&
    Math.abs(d.entry - intent.entry) <= 2 * q.tick + 1e-10
  );
}
export class Demo {
  private expires = 0;
  get armed() {
    return this.expires > Date.now();
  }
  set armed(value: boolean) {
    this.expires = value ? Date.now() + 300000 : 0;
  }
  constructor(
    private s: Store,
    private bridge: Pick<Bridge, "call">,
  ) {}
  block(reason: string) {
    this.armed = false;
    this.s.alert(reason);
  }
  async observe(q: Quote, now = Date.now(), approved?: Review) {
    const s = this.s,
      d = q.demo;
    if (
      ![d.balance, d.equity, d.free, d.positions, d.pending, d.owned].every(
        Number.isFinite,
      ) ||
      Math.min(d.equity, d.balance, d.free) <= 0 ||
      q.at > now ||
      now - q.at > 10000
    )
      return this.block("Invalid demo snapshot");
    const key = "demo:" + identity();
    const account = s.get(key, initial(d.equity));
    mark(account, now);
    account.balance = d.balance;
    account.equity = d.equity;
    account.peak = Math.max(account.peak, d.equity);
    s.set(key, account);
    const pending = s.get<Intent | null>("intent", null);
    if (pending) {
      this.armed = false;
      if (d.positions === 1 && d.tag === pending.id && (!d.stop || !d.target)) {
        s.set("control", "paused");
        s.alert(
          "Darurat. SL atau TP tidak terpasang. Periksa posisi sekarang di MT5.",
        );
      }
      if (
        s.get("binding", "") !== identity() ||
        !matches(pending, q) ||
        d.tag !== pending.id
      )
        return this.block("Demo intent unresolved. Inspect broker history.");
      s.db.transaction(() => {
        s.log("demo-verified", {
          id: pending.id,
          d,
          slippage: d.entry - pending.entry,
        });
        s.set("demoFill", {
          price: d.entry,
          volume: d.volume,
          slippage: d.entry - pending.entry,
        });
        s.set("managed", pending);
        s.set("intent", null);
      })();
      return;
    }
    const managed = s.get<Intent | null>("managed", null);
    if (managed) {
      if (s.get("binding", "") !== identity())
        return this.block("Account changed");
      if (!d.positions) {
        if (
          ![d.exitPnl, d.exitPrice, d.exitAt, d.exitReason, d.exitDeal].every(
            Number.isFinite,
          ) ||
          d.exitTag !== managed.id
        )
          return this.block("Verify closing deal manually");
        account.streak = d.exitPnl < 0 ? account.streak + 1 : 0;
        if (d.exitPnl < 0) account.lastLoss = now;
        s.db.transaction(() => {
          s.set(key, account);
          s.log("demo-close", { id: managed.id, pnl: d.exitPnl });
          s.set("managed", null);
          evaluate(
            s,
            "demo",
            d.exitPnl,
            d.exitPrice,
            ({ 4: "SL", 5: "TP" } as Record<number, string>)[d.exitReason] ??
              "MT5 " + d.exitReason,
            d.exitAt,
          );
        })();
        return;
      }
      if (!matches(managed, q) || d.tag !== managed.id) {
        s.set("control", "paused");
        return this.block(
          "Demo protection mismatch. Periksa posisi segera di MT5.",
        );
      }
      const m = s.get("demoMonitor", { peak: 0, mae: 0 }) ?? {
        peak: 0,
        mae: 0,
      };
      s.set(
        "demoMonitor",
        positionStatus(
          q as Snapshot,
          { ...managed, entry: d.entry },
          d.floating,
          m.peak,
          m.mae,
          approved ?? null,
        ),
      );
      return;
    }
    if (d.pending || d.positions) return this.block("Existing broker exposure");
    if (!this.armed || s.get<string>("control", "running") !== "running")
      return;
    if (
      !approved?.validation.approved ||
      !approved.plan.order ||
      approved.conflicts.length
    )
      return;
    const fresh = validate(await this.bridge.call("snapshot")) as Snapshot;
    if (
      !this.armed ||
      s.get<string>("control", "running") !== "running" ||
      s.get("intent", null) ||
      s.get("managed", null)
    )
      return;
    const second = new Cycle(s, "revalidation");
    second.enter("INSPECT_ENVIRONMENT");
    const checked = review(
      s,
      fresh,
      { ...account, balance: fresh.demo.balance, equity: fresh.demo.equity },
      Date.now(),
      second,
      "MT5",
      true,
    );
    const order = checked.validation.proposal;
    if (
      fresh.at < q.at ||
      !order ||
      !checked.validation.approved ||
      checked.action !== approved.action ||
      checked.plan.bar !== approved.plan.bar ||
      order.entry !== approved.plan.order.entry ||
      order.stop !== approved.plan.order.stop ||
      order.target !== approved.plan.order.target ||
      order.volume !== approved.validation.proposal?.volume
    ) {
      s.log("cancel-intent", {
        reason: "Revalidation failed",
        plan: approved.id,
      });
      return this.block("Sinyal berubah. Otorisasi dibatalkan.");
    }
    account.lastBar = checked.plan.bar;
    account.last = fresh.at;
    const intent = {
      ...order,
      side: checked.plan.side,
      template: template.id,
      bar: checked.plan.bar,
      rr: risk.rr,
      equity: fresh.demo.equity,
      evidence: Object.fromEntries(
        frames.map((k) => [k, fresh.inspection.charts![k].values]),
      ),
      lastBars: Object.fromEntries(
        frames.map((k) => [k, fresh.frames[k].at(-1)]),
      ),
      id: parseInt(randomUUID().replaceAll("-", "").slice(0, 12), 16),
      at: fresh.at,
    };
    // A durable intent precedes IPC. A timeout or partial fill stays locked.
    s.db.transaction(() => {
      s.set(key, account);
      s.set("demoEntry", checked);
      s.set("binding", identity());
      s.set("intent", intent);
      s.log("demo-intent", intent);
    })();
    this.armed = false;
    const receipt = await this.bridge.call("demo", intent);
    s.db.transaction(() => {
      s.log("demo-receipt", receipt);
      if (
        receipt &&
        typeof receipt === "object" &&
        "unsent" in receipt &&
        receipt.unsent === true
      ) {
        s.set("intent", null);
        s.set("demoEntry", null);
        this.block("Pemeriksaan akhir gagal. Order tidak dikirim.");
      }
    })();
  }
}
