# Operational recovery

1. Check the dashboard stream separately from MT5. Inspect incident source, first and last time and reason. Acknowledging does not remove a lock.
2. Check Windows time, one HAObserver or workspace manager, terminal, symbol and USD demo pin. After slow chart processing the worker can request a new clock nonce. It checks transport, server offset, raw seconds, milliseconds and projected bars. Quotes expire at ten seconds. Poll failures back off up to 60 seconds. Two valid advancing observations with the same measured offset restore monitoring. No fixed timezone or historical DST correction is assumed.
3. Bid, ask, live spread, timestamp and age use the existing WebSocket refresh and local age timer. Settings → Broker & Transaction Costs retains separate sample windows for average, median and percentiles.
4. Mermaid Logic → Data & Indicators retains checkpoint, last error, retry count and times. Verified reconnect can resume the interrupted window. Delays are 2, 4, 8, 16, 32 and 60 seconds subject to an observer poll. Stored candles have a unique frame and raw timestamp. Conflicting overlaps fail closed. After exhaustion investigate and resume manually. Account changes, incompatible offsets and invalid data require review. Owner pause and cancellation take precedence.
5. Inspect existing protection and unresolved requests after restart. Reconciliation is read-only. Emergency Stop requires reset to paused and a separate resume. Windows reboot, historical DST and actual terminal reconnect remain unverified.

## Measure a running feed

Use the updated local server in Observer with Mermaid Shadow and the existing pinned demo **data feed**. Leave execution disabled. Use one server only. If the running server predates this change, stop it normally when safe, then run these commands from the repository root.

```powershell
npm run build
npm start
```

In a second terminal at the same repository root, run the following during an open EURUSD session.

```powershell
npm run feed:monitor
```

The monitor reads new rows from the existing private SQLite database in read-only, query-only mode. It has no SDK, Python, credential, network or order path. It skips rows present at launch. It prints cumulative JSON each minute and at 900 seconds. For a short command check use `npm run feed:monitor -- --seconds 30`. Keep output under ignored data/ if saved. Avoid simultaneous doctor probes because they compete for the same terminal mailbox.

- Compare polls, verified, pending, failed, consecutive failures and recoveries. A poll can have several causes. The monitor includes chart conflicts, whereas the dashboard's daily runtime incident count spans the local day and tracks chart incidents separately. A fresh unchanged tick can be valid. Repeated evidence alone cannot finish recovery.
- Check p50, p95, p99 and maximum milliseconds. durationMs covers the operational cycle through validation and processing, excluding telemetry persistence and dashboard delivery. intervalMs measures start spacing. lateMs measures drift past the scheduled start. bridgeMs includes IPC and worker startup when applicable. workerMs and stage distributions use available Python measurements only. A missing metric is unavailable. Compare history, research and workerStarts groups for correlation. These describe activity at poll start or worker launch and cannot establish causation.
- Look for NO_NEW_TICK or STALE during quiet markets, SESSION for an inactive session, NO_CLOCK or HEARTBEAT_EXPIRED for observer evidence, CLOCK_DRIFT for invalid timing and POLL_DELAY for application delays. Check each alongside broker, chart and terminal evidence. NOT_CONNECTED requires a disconnected terminal broker link. IPC errors and worker timeouts can leave broker health unknown.
- Inspect maxObservedSilenceMs, secondsSinceUpdate, missingRows and poll counts. Silence is measured by the reader at about one-second resolution. No new rows, omitted IDs or a final gap over ten seconds produce an incomplete result. Exit success describes collection only. Zero failures with poor coverage proves nothing about stability. If waiting, check server version, feed enablement and Emergency Stop. Never bypass a lock for this check.
- Open Feed diagnostics / Diagnostik data pasar in the autonomous panel or connection reliability settings. Compare WebSocket delivery, dashboard request latency and evidence age against server timings. A missing live quote hides live prices. Two advancing valid ticks restore an interrupted Paper session without another Start action. Quiet quote retries back off to five seconds, other failures up to sixty. Restarting the app returns to Observer.

The historical 520 failures cannot be attributed from a single healthy doctor snapshot. Check an uninterrupted 15-minute window and compare a second window during normal background activity. Verify recovery after a naturally occurring quiet interval or reconnect. Record observed results separately from synthetic tests.

Section 60. Dashboard → System status shows broker, terminal, IPC, tick, HAObserver, chart, clock, account and trading eligibility separately with the last successful time. A failure changes only its own component. Evidence older than 90 seconds is shown as stale. "Waiting for next MT5 poll" means a delayed or backed-off poll; "Waiting for HAObserver" means the service heartbeat itself was older than 12 seconds at the poll. A tick up to one second ahead of Windows time is treated as clock skew; larger leads and ticks older than ten seconds stay blocked.
