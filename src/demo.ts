import { isFuture } from "./time.js";
import { createHash, randomUUID } from "node:crypto";
import { move, decision, closed } from "./lifecycle.js";
import { type Policy, tighter } from "./engine.js";
import { failed, verified } from "./incidents.js";
import { classify } from "./failure.js";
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
import { askManager, isManagerPolicy, managerGate } from "./llm-exec.js";
type Order = {
  volume: number;
  stop: number;
  target: number;
  entry: number;
  side: number;
};
type Intent = Order & {
  id: number;
  at: number;
  policy?: Policy;
  source?: string;
  ticket?: number;
  identifier?: number;
  initial?: number;
};
// Tick-rounded SL from Mermaid advice, accepted only when it is tighter than
// the current SL and both SL and TP stay beyond the broker's stop distance.
export function mermaidStop(
  p: { side: number; stop: number; target: number },
  q: { bid: number; ask: number; tick: number; distance: number },
  advised: number,
) {
  const price = p.side === 1 ? q.bid : q.ask;
  const stop =
    (p.side === 1
      ? Math.floor(advised / q.tick)
      : Math.ceil(advised / q.tick)) * q.tick;
  if (
    Number.isFinite(stop) &&
    (stop - p.stop) * p.side >= q.tick * 0.99 &&
    (price - stop) * p.side > q.distance &&
    (p.target - price) * p.side > q.distance
  )
    return stop;
}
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
  private managementUntil = 0;
  private lastManagerAsk = 0;
  get managementExpiry() {
    return this.managementUntil > Date.now() ? this.managementUntil : null;
  }
  revokeManagement() {
    this.managementUntil = 0;
  }
  // A standing owner session keeps policy changes authorized for its position.
  extendManagement(until: number) {
    this.managementUntil = Math.max(this.managementUntil, until);
  }
  authorize(expires: number) {
    this.expires = expires;
  }
  get expiry() {
    return this.armed ? this.expires : null;
  }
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
  critical(reason: string) {
    this.armed = false;
    this.revokeManagement();
    failed(this.s, "execution", {
      ...classify("ACCOUNT_CHANGED"),
      reason,
      message: "Periksa posisi dan perlindungan di MT5.",
    });
  }
  async observe(q: Quote, now = Date.now(), approved?: Review) {
    const s = this.s,
      d = q.demo;
    if (
      ![d.balance, d.equity, d.free, d.positions, d.pending, d.owned].every(
        Number.isFinite,
      ) ||
      Math.min(d.equity, d.balance, d.free) <= 0 ||
      isFuture(q.at, now) ||
      now - q.at > 10000
    )
      return this.block("Invalid demo snapshot");
    const key = "demo:" + identity();
    const account = s.get(key, initial(d.equity));
    account.balance = d.balance;
    account.equity = d.equity;
    mark(account, now);
    account.peak = Math.max(account.peak, d.equity);
    s.set(key, account);
    const pending = s.get<Intent | null>("intent", null);
    const completed =
      pending &&
      !d.positions &&
      !d.pending &&
      d.exitTag === pending.id &&
      s.get("binding", "") === identity();
    if (pending && !completed) {
      this.armed = false;
      if (d.positions === 1 && d.tag === pending.id && (!d.stop || !d.target))
        s.set("control", "paused");
      if (
        s.get("binding", "") !== identity() ||
        (cfg.mt5 &&
          (!Number.isSafeInteger(d.ticket) ||
            !Number.isSafeInteger(d.identifier))) ||
        !matches(pending, q) ||
        d.tag !== pending.id
      ) {
        if (s.get("lifecycle", { state: "" }).state !== "ENTRY_UNCERTAIN")
          move(s, "ENTRY_UNCERTAIN", "unknown");
        this.critical(
          d.owned && (!d.stop || !d.target) ? "PROTECTION" : "UNCERTAIN",
        );
        return;
      }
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
        verified(s, "execution");
        move(s, "POSITION_OPEN", "protected");
        s.set("managed", {
          ...pending,
          ticket: d.ticket,
          identifier: d.identifier,
          entry: d.entry,
          initial: Math.abs(d.entry - d.stop),
          at: d.opened ?? pending.at,
        });
        s.set("intent", null);
      })();
      return;
    }
    const managed = completed ? pending : s.get<Intent | null>("managed", null);
    if (managed) {
      if (s.get("binding", "") !== identity())
        return this.critical("ACCOUNT_CHANGED");
      if (!d.positions) {
        if (s.get("lifecycle", { state: "" }).state === "ENTRY_SUBMITTED")
          move(s, "ENTRY_UNCERTAIN", "unknown");
        move(s, "RECONCILING", "history");
        if (
          ![d.exitPnl, d.exitPrice, d.exitAt, d.exitReason, d.exitDeal].every(
            Number.isFinite,
          ) ||
          d.pending ||
          d.exitTag !== managed.id
        )
          return this.critical("DELAYED_HISTORY");
        account.streak = d.exitPnl < 0 ? account.streak + 1 : 0;
        if (d.exitPnl < 0) account.lastLoss = now;
        s.db.transaction(() => {
          s.set(key, account);
          const adjustment = s.get<{ reason?: string } | null>(
            "adjustment",
            null,
          );
          const reason =
            d.exitReason === 3 &&
            d.exitMagic === managed.id &&
            adjustment?.reason
              ? adjustment.reason
              : ((
                  {
                    0: "manual",
                    1: "mobile",
                    2: "web",
                    3: "application",
                    4: "SL",
                    5: "TP",
                    6: "stopOut",
                  } as Record<number, string>
                )[d.exitReason] ?? "external");
          const technical = managed.source === "technical";
          const outcome = {
            id: managed.id,
            pnl: d.exitPnl,
            at: d.exitAt,
            symbol: cfg.symbol,
            reason,
            strategy: technical
              ? "technical/1"
              : (s.get<{ plan?: { strategy?: string } } | null>(
                  "demoEntry",
                  null,
                )?.plan?.strategy ?? "trend/2." + template.version),
            costs: [d.commission, d.swap, d.fee].every(Number.isFinite)
              ? -(d.commission + d.swap + d.fee)
              : null,
            details: d,
            final: managed,
          };
          s.log(technical ? "technical-close" : "demo-close", outcome);
          s.set("adjustment", null);
          s.set("intent", null);
          this.revokeManagement();
          verified(s, "execution");
          closed(s, reason);
          s.set("managed", null);
          evaluate(
            s,
            "demo",
            d.exitPnl,
            d.exitPrice,
            reason,
            d.exitAt,
            outcome,
          );
        })();
        return;
      }
      const adjustment = s.get<{ stop?: number; reason?: string } | null>(
        "adjustment",
        null,
      );
      if (
        adjustment?.stop &&
        matches({ ...managed, stop: adjustment.stop }, q) &&
        d.tag === managed.id &&
        managed.ticket === d.ticket &&
        managed.identifier === d.identifier
      ) {
        managed.stop = adjustment.stop;
        s.db.transaction(() => {
          s.set("managed", managed);
          s.set("adjustment", null);
          s.log("protection-verified", {
            id: managed.id,
            stop: d.stop,
            target: d.target,
          });
          verified(s, "execution");
        })();
      }
      if (
        !matches(managed, q) ||
        d.tag !== managed.id ||
        managed.ticket !== d.ticket ||
        managed.identifier !== d.identifier ||
        s.get("adjustment", null)
      ) {
        this.critical(!d.stop || !d.target ? "PROTECTION" : "MISMATCH");
        s.set("control", "paused");
        return;
      }
      if (s.get("lifecycle", { state: "" }).state !== "MONITORING_POSITION")
        move(s, "MONITORING_POSITION", "protected");
      verified(s, "execution");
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
      if (
        !approved ||
        approved.conflicts.length ||
        now >= this.managementUntil ||
        !managed.policy ||
        managed.policy === "fixed" ||
        !managed.initial ||
        !managed.ticket ||
        !managed.identifier ||
        now - s.get("lastAdjustment", 0) < 30000
      )
        return;
      let stop = tighter(
        { ...managed, initial: managed.initial },
        q,
        managed.policy,
      );
      let reason: string | undefined =
        managed.policy === "time" && now - managed.at >= 180000
          ? "time"
          : managed.policy === "invalidation" &&
              approved.views.find((v) => v.key === template.setup)
                ?.direction === -managed.side
            ? "invalidation"
            : undefined;
      if (isManagerPolicy(managed.policy)) {
        // Mermaid weighs the position once per closed H1. A style that no
        // longer passes its test leaves broker SL/TP as they are (Fixed).
        if (
          !managerGate(managed.policy).eligible ||
          now - this.lastManagerAsk < 60000
        )
          return;
        this.lastManagerAsk = now;
        const advice = await askManager(
          { ...managed, initial: managed.initial },
          managed.policy,
        );
        if (!advice || advice.bar <= s.get("managerBar", 0)) return;
        s.set("managerBar", advice.bar);
        s.log("mermaid-manage", { id: managed.id, ...advice });
        if (advice.action === "close") reason = "mermaid";
        else if (advice.action === "tighten" && advice.stop !== null)
          stop = mermaidStop(managed, q, advice.stop);
      }
      if (!stop && !reason) return;
      const change = {
        position: managed,
        stop,
        reason,
        expires: Math.min(this.managementUntil, q.at + 8000),
      };
      if (change.expires <= Date.now()) return;
      s.db.transaction(() => {
        s.set("adjustment", change);
        s.set("lastAdjustment", now);
        s.log("management-intent", change);
        if (reason) move(s, "EXIT_PENDING", reason);
      })();
      try {
        const receipt = await this.bridge.call(
          reason ? "exit" : "protect",
          change,
        );
        s.log("management-receipt", receipt);
      } catch (err) {
        this.critical("PROTECTION");
        throw err;
      }
      return;
    }
    // Any open position or order holds new entries (one position at most),
    // but the session stays armed and resumes when the account is flat.
    if (d.pending || d.positions) {
      if (this.armed && !s.get("exposureHeld", false)) {
        s.set("exposureHeld", true);
        s.alert("Existing broker exposure: new entries wait until it closes");
      }
      return;
    }
    if (s.get("exposureHeld", false)) s.set("exposureHeld", false);
    if (!this.armed || s.get<string>("control", "running") !== "running")
      return;
    if (
      !approved?.validation.approved ||
      !approved.plan.order ||
      approved.conflicts.length
    )
      return;
    if (
      s.get("decided:demo:" + approved.source, 0) >=
      (q as Snapshot).frames.H1.at(-1)![0]
    )
      return;
    const expiry = this.expires;
    const fresh = validate(await this.bridge.call("snapshot")) as Snapshot;
    if (
      this.expires !== expiry ||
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
      approved.source === "technical",
    );
    const order = checked.validation.proposal;
    if (
      fresh.at < q.at ||
      Date.now() > approved.execution.expires ||
      Date.now() > checked.execution.expires ||
      checked.execution.version !== approved.execution.version ||
      checked.execution.costFloor !== approved.execution.costFloor ||
      (cfg.mt5 &&
        fresh.inspection.clock?.offsetSeconds !==
          (q as Snapshot).inspection.clock?.offsetSeconds) ||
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
      source: checked.source,
      expires: Math.min(
        expiry,
        checked.execution.expires,
        approved.execution.expires,
      ),
      policy:
        checked.source === "technical"
          ? "fixed"
          : s.get<Policy>("management", "fixed"),
      costFloor: checked.execution.costFloor,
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
    if (!this.armed || Date.now() >= intent.expires) return;
    const saved = s.db
      .transaction(() => {
        if (
          s.get("intent", null) ||
          s.get("managed", null) ||
          !decision(s, checked, "demo", fresh.frames.H1.at(-1)![0], true)
        )
          return false;
        s.set(key, account);
        s.set("demoEntry", checked);
        s.set("demoFill", null);
        s.set("demoMonitor", null);
        s.set("binding", identity());
        s.set("intent", intent);
        s.log("demo-intent", intent);
        move(s, "ENTRY_SUBMITTED", "demo");
        return true;
      })
      .immediate();
    if (!saved) return;
    this.armed = false;
    this.managementUntil = checked.source === "technical" ? 0 : expiry;
    let receipt;
    try {
      receipt = await this.bridge.call("demo", intent);
    } catch (err) {
      if (s.get<string>("control", "running") !== "stopped")
        move(s, "ENTRY_UNCERTAIN", "unknown");
      this.critical("UNCERTAIN");
      throw err;
    }
    s.db.transaction(() => {
      s.log("demo-receipt", receipt);
      const code = (receipt as { retcode?: number } | null)?.retcode;
      const rejected =
        code !== undefined &&
        [
          10004, 10006, 10013, 10014, 10015, 10016, 10017, 10018, 10019, 10020,
          10021, 10030,
        ].includes(code) &&
        (receipt as { deal?: number }).deal === 0 &&
        (receipt as { order?: number }).order === 0;
      if (
        rejected ||
        (receipt &&
          typeof receipt === "object" &&
          "unsent" in receipt &&
          receipt.unsent === true)
      ) {
        if (s.get<string>("control", "running") === "running")
          move(s, "ENTRY_BLOCKED", rejected ? "rejected" : "preflight");
        this.revokeManagement();
        s.set("intent", null);
        s.set("demoEntry", null);
        this.block(
          rejected
            ? "Order ditolak MT5."
            : "Pemeriksaan akhir gagal. Order tidak dikirim.",
        );
      } else if (code !== 10009) {
        if (s.get<string>("control", "running") !== "stopped")
          move(s, "ENTRY_UNCERTAIN", "unknown");
        this.critical("UNCERTAIN");
      }
    })();
  }
}
