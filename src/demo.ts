import { createHash, randomUUID } from "node:crypto";
import { initial, mark, step, type Quote } from "./engine.js";
import { Store } from "./store.js";
import { cfg } from "./config.js";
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
  async observe(q: Quote, now = Date.now()) {
    const s = this.s,
      d = q.demo;
    if (
      ![d.balance, d.equity, d.free, d.positions, d.pending, d.owned].every(
        Number.isFinite,
      ) ||
      Math.min(d.equity, d.balance, d.free) <= 0 ||
      Math.abs(now - q.at) > 10000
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
      if (
        s.get("binding", "") !== identity() ||
        !matches(pending, q) ||
        d.tag !== pending.id
      )
        return this.block("Demo intent unresolved. Inspect broker history.");
      s.db.transaction(() => {
        s.log("demo-verified", { id: pending.id, d });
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
        if (!Number.isFinite(d.exitPnl) || d.exitTag !== managed.id)
          return this.block("Verify closing deal manually");
        account.streak = d.exitPnl < 0 ? account.streak + 1 : 0;
        if (d.exitPnl < 0) account.lastLoss = now;
        s.db.transaction(() => {
          s.set(key, account);
          s.log("demo-close", { id: managed.id, pnl: d.exitPnl });
          s.set("managed", null);
        })();
        return;
      }
      if (!matches(managed, q) || d.tag !== managed.id)
        return this.block("Demo protection mismatch");
      return;
    }
    if (d.pending || d.positions) return this.block("Existing broker exposure");
    if (!this.armed || s.get<string>("control", "running") !== "running")
      return;
    const result = step(account, q, now, true);
    const order = account.position;
    account.position = null;
    s.set(key, account);
    if (!order) {
      if (result.action !== "WAIT") s.log("demo-review", result);
      return;
    }
    if (order.volume * q.margin * 2 > d.free)
      return this.block("Insufficient demo margin");
    const intent = {
      ...order,
      id: parseInt(randomUUID().replaceAll("-", "").slice(0, 12), 16),
      at: q.at,
    };
    // A durable intent precedes IPC. A timeout or partial fill stays locked.
    s.db.transaction(() => {
      s.set("binding", identity());
      s.set("intent", intent);
      s.log("demo-intent", intent);
    })();
    this.armed = false;
    const receipt = await this.bridge.call("demo", intent);
    s.log("demo-receipt", receipt);
  }
}
