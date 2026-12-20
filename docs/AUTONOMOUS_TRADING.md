# Autonomous trading

Run npm run doctor, npm run build and npm start. Sign in at http://127.0.0.1:3000. Choose EN for English. Startup selects Observer. Emergency Stop survives restart.

1. Verify the [pinned USD demo and HAObserver](WORKSPACE.md) under TRADING_MODE=observer. Check the exact EURUSD symbol, session and two advancing verified ticks.
2. Open Settings → Broker & Transaction Costs. Check contract, source priority and [assumptions](BROKER_COSTS.md). Supply fees and slippage or use qualifying matched history. Check swap, latency, spread and lot. Validate and save. Research capital is separate from the USD 10,000 initial paper balance and actual demo equity. Gross Diagnostic cannot authorize execution.
3. Review Trading → Risk Monitoring. Check the one-position cap and start with [fixed protection](POSITION_MANAGEMENT.md).
4. Choose Start Paper Trading while running. Leave the backend running. Follow Trading → Open Positions and Execution History. Review outcomes before Resume. A loss still triggers cooldown. Start Observer stops entries.
5. Reports separates paper and demo. Mermaid Logic → Memory includes strategy outcomes. Technical tests bypass strategy performance and learning. See [demo checklist](DEMO_EXECUTION.md).

## Reading WAIT

D1/H4 give context, H1 supplies the setup, M30/M15 provide supporting evidence and the workspace timing frame confirms direction and momentum. M5 supplies the operational bar. Contextual dissent is visible. One decision per closed H1 and mode/source limits entries. Monitoring continues on verified snapshots.

WAIT can mean no alignment, exhaustion, chart conflict, insufficient structure, stale data, duplicate decisions, insufficient budget, existing exposure or paused controls. Check Trading Plan, Risk Monitoring and the incident center. Do not loosen limits or add capital to force a trade.

Signal source (Trading → Autonomous Trading): A · trend strategy only (default), B · trend and the approved Mermaid model must agree, C · the approved Mermaid model chooses the side with its scored contract (stop 1.5 × H1 ATR, target at least 2R; the six-bar timeout is not applied, fixed SL/TP stay). B and C stay locked until a manually promoted model passes the gate in `executionModel()` (`src/mermaid.ts`): triple-barrier labels, majority profit factor above 1 with at least 100 walk-forward and 30 holdout trades, precision above a random side. While the approved prediction for a closed H1 is missing the bar is not decided and the plan waits. Mermaid keeps learning in shadow under every source. A shadow prediction or profitable transaction cannot promote a candidate.

### Owner override (2026-12-20)

When a manually promoted, intact, trade-labelled Mermaid model fails only the performance part of the gate (trade counts, profit factor, random-side comparison), Trading → Autonomous Trading shows **Unlock B/C anyway (owner override)**. It displays the last walk-forward and holdout PF and the failed checks, then asks the owner to type UNLOCK / BUKA. The override is stored as `signalOverride` bound to that model id, logged as a `signal-override` event, disarms the demo, and stops applying as soon as another model is promoted. **Lock again** clears it and returns the source to A. Structural blocks (no approved model, integrity, workspace, degraded, legacy labels, disabled Mermaid) cannot be overridden. Risk limits, SL/TP, costs and account pinning are unchanged. B and C use the in-app Mermaid (`python/mermaid`) predictions, not the standalone Large Language Mermaid API.
