# Position management

Choose one policy in Trading → Risk Monitoring while flat. Verify it in simulation before authorizing demo use. Changes apply to future entries. The technical test always retains fixed protection.

| Policy | Rule |
| --- | --- |
| Fixed | Retain initial SL and TP. |
| Break-even | Tighten toward entry at one initial stop distance (1R). Fees can still produce a loss. |
| Trailing | Apply break-even at 1R and follow one initial distance behind after 1.5R. |
| Time | Request exit after 24 hours for paper or three minutes for demo, subject to remaining permission. |
| Invalidation | Exit on an opposite verified setup direction. |

Demo changes require the original five-minute grant, fresh evidence and exact ownership. Pause blocks new entries and retains management until expiry. Stop, Emergency Stop, restart, lost evidence or expiry leaves broker protection in place. No emergency liquidation is authorized. Inspect MT5 immediately when protection is uncertain.

Changes require matching position ticket, identifier, magic, comment, side, volume, entry, attributable opening deals and protection. Mixed netting, reversals and ambiguous ownership are unsupported. Stop changes must improve protection, preserve TP, respect broker distances and pass preflight. A durable request and a 30-second throttle limit changes. Missing readback locks management.

Paper uses sampled executable prices. Missed ticks, gaps and latency affect outcomes. The simulation charges the greater of the legacy fee allowance and configured non-spread costs plus excess assumed spread and a swap allowance of 24 hourly charges or one triple rollover. This reserve is an estimate. Actual broker net uses attributed profit, commission, swap and fees. Closure uses volume-weighted price and deal reasons. Unattributed fees and historical clock changes require independent comparison.
