# Section 60 — Root cause analysis (M1)

Status: M1 complete on 2026-12-19 (session 2). Evidence labels: **VERIFIED-LIVE** (read from the owner's real runtime database, terminal files or a live MT5 read), **VERIFIED-SYNTHETIC** (tests or mocks only), **NOT VERIFIED**.

The owner database and Mermaid files were copied to `backups/section60/20261219-001836/` (SHA256SUMS included) before any change. All database queries below ran read-only against that copy. Line numbers refer to commit `9669c5b` (HEAD) unless marked "working tree".

## Pipeline traced

MT5 terminal → Python SDK (`python/bridge.py` `snapshot`) → HAObserver service mailbox (`python/workspace.py` `exchange`, `mql5/HAWorkspace.mq5` compiled into `HAObserver.ex5`) → clock normalization (`python/market_clock.py`) → Node bridge (`src/bridge.ts`) → feed scheduler (`src/feed.ts`) → `Runtime.observe` → `review()` / `inspect()` (`src/workflow.ts`, `src/analysis.ts`) → persisted state (`inspection`, `quote`, `analysis`) → `/api/state` + WebSocket → dashboard (`web/layout.tsx`, `web/Autonomy.tsx`, `web/pages/Dashboard.tsx`) → Mermaid (`src/mermaid.ts`, `python/mermaid/worker.py`).

`npm run doctor -- --probe` runs `python/diagnostics.py --probe` (`src/diagnostics.ts:45`), a one-shot SDK read with its own tick normalization. It never calls `inspect()`/`review()` and never consumes a quote. **That is why the doctor reported `CURRENT` (824 ms) while the long-running application failed every cycle.**

## Evidence from the owner runtime (VERIFIED-LIVE, from backup copy)

- `.env`: `TRADING_MODE=demo`, `MT5_ENABLED=true`, `MT5_CHARTS=true`, `DEMO_EXECUTION=true`, `MERMAID_SHADOW_MODE=true`, `MERMAID_AUTO_PROMOTION=false`. Credentials were not read into any log.
- `events` failure codes (838 rows, 2026-12-17 11:00 → 2026-12-18 11:37 UTC): `Stale feed` 374, `STALE` 293, `FUTURE` 141, `CLOCK_DRIFT` 8, other ≤ 7. The `Stale feed`/`STALE`/`FUTURE` block predates the Section 59 correction (c8dce90). After the restarts at 11:15–11:24 UTC the incident list shows `UNKNOWN` ×20 + ×20 and feed telemetry `reasons:["UNKNOWN"]` on every poll with `broker, terminal, clock, charts, session = true`, `intervalMs ≈ 60 700`.
- Workflow events stop at `trace:["INSPECT_ENVIRONMENT"]` every cycle.
- Persisted `inspection` = `{"reason":"IPC_FAILURE"}` (all healthy fields erased).
- Persisted quote: `offsetSeconds 7200`, `rawAgeMs −7 195 433`, `tickAgeMs 4567`, `status CURRENT` → normalization itself is correct.
- Mermaid state `ml:observed`: dataset workspace and both candidates (`30734629-…`, `cb416d17-…`) carry the **current** fingerprint `14d1322c…`; candidate 30734629 checked, not promoted; `active` undefined.
- Live terminal `D0E8…/MQL5/Services/HAObserver.ex5` compiled 2026-12-17 01:27 (before the working-tree MQL change). A second terminal profile `AEC9…` belongs to the offline `data/mt5-check` verification.

## Confirmed root causes

### RC1 — Demo trading permission failed the whole observation (M2) · VERIFIED-LIVE
Live read-only probe 2026-12-18 17:46 UTC (`npm run doctor -- --probe`, saved to ignored `data/s60-doctor-probe-before2.log`): pinned demo USD account, tick `CURRENT` 179 ms, offset +7200 s, `tradingPermission = {terminal: false, tradeApi: true, account: true, expert: true}` → `trading: false` (MT5 "Algo Trading" switched off).

`src/analysis.ts:151-152` (HEAD) pushes `"Izin transaksi demo tidak tersedia"` into `inspect()` errors whenever `cfg.mode === "demo"` and `inspection.trading !== true`. `src/workflow.ts:106-107` throws on any inspect error, so every observation aborts in `INSPECT_ENVIRONMENT`: no quote is consumed, `analysis` is cleared and the failure counter grows. The message matched no rule in `src/failure.ts:20-45` (HEAD), so it was recorded as `UNKNOWN`. Trading permission is an execution eligibility property, not a market-evidence property. It is already enforced by `Runtime.ready()` (`src/runtime.ts:132`) and by the Python order path (`python/bridge.py:325`, `:353`).

### RC2 — Failure backoff makes a healthy HAObserver look expired (M2/M8) · VERIFIED-LIVE
`src/runtime.ts:1023-1024` backs off up to 60 s after a non-tick failure. `web/Autonomy.tsx:110` labels the clock "Waiting for HAObserver" whenever the last feed heartbeat is older than 12 s. With RC1 failing every cycle, polls ran every ~60.7 s, so the label stayed on although the service answered every request.

### RC3 — Unrelated failures erased healthy connection state (M2) · VERIFIED-LIVE
`src/runtime.ts:1047` replaces the stored `inspection` with `{ ...(inspected?.inspection ?? {}), reason }`. When the failure happened before a snapshot (e.g. `IPC_FAILURE`) the object became `{reason}`, wiping `connected`, `terminal` and `identity`. `src/runtime.ts:721` similarly overwrote it with `null`. `web/layout.tsx:801` derived the header only from `brokerConnected`, so the dashboard showed "Waiting for MT5" while broker and terminal were healthy. `web/pages/Dashboard.tsx:167` hid the inspection whenever `state.connected` was false.

### RC4 — Zero-tolerance future boundary (M3) · VERIFIED-LIVE (141 `FUTURE`, part of 374 `Stale feed`)
Normalized tick time = broker `time_msc` − measured offset (correct, single normalization in `python/market_clock.py:43-46`). Windows time trails the broker by up to a few hundred ms, so a fresh tick can be a few ms "in the future". HEAD rejects any lead: `python/market_clock.py:46` (`age < 0` → FUTURE), `src/analysis.ts:76` (`tickAgeMs >= 0`), `:93` (`q.at > now`), `:158`, `src/runtime.ts:439` (`now < q.at` → "Stale feed"), `src/engine.ts:234,280`. The raw −7 199 176 ms age is the un-normalized broker wall clock (+7200 s) and is diagnostic only.

### RC5 — Mermaid WORKSPACE_INCOMPATIBLE caused by an operational setting (M4) · VERIFIED-LIVE
`src/mermaid.ts:145` (HEAD) `validConfig()` requires `cfg.mode === "observer"`; `src/mermaid.ts:186` maps `!validConfig()` to `WORKSPACE_INCOMPATIBLE`. `TRADING_MODE=demo` therefore marks every model incompatible, although the workspace fingerprint (`src/mermaid.ts:42-44`, SHA-256 of the strategy template), strategy parameters, dataset workspace and both candidate workspaces all match. `TRADING_MODE` is not part of the template, features, dataset schema or model. History acquisition had the same observer-only gate (`src/history.ts:228,241,281`). Consequences: `trainingReady=false`, `predictionReady=false`, 0 predictions, 0 outcomes.

### RC6 — No approved model and no candidate research path (M7) · VERIFIED-LIVE
`src/mermaid.ts:190-194` requires an **active** (manually promoted) model for readiness and `:641` (`!st.active`) skips prediction work, `:810` stores `model: st.active`. No model was ever promoted (correct: promotion is manual). Even after RC5 there would be no shadow predictions until the owner promotes. The specification asks for candidate research predictions clearly separated from approved production predictions.

### RC7 — "August 2024" chart is the offline historical bundle (M5) · VERIFIED-LIVE
`/api/chart/historical/:key` (`src/server.ts:323-341`) serves `data/mt5-check/MQL5/Files/HA53_*.png`, created on 2026-12-17 from the isolated offline terminal (`data/mt5-check`, terminal profile `AEC9…`). Its bars end 2024-08-21 (`H1.csv` last row 1724209200000). `web/Workspace.tsx:285-303` shows it in the live workspace whenever historical verification exists, without a date range and next to live data. Separately, the live screenshot (`mql5/HAWorkspace.mq5:99`, HEAD) is taken with `ALIGN_RIGHT` but never navigates the chart to the last bar, so a scrolled chart can be captured with old bars (NOT VERIFIED live: the current live PNGs were not inspected visually).

### RC8 — Working-tree regressions found during this audit (M5) · VERIFIED-SYNTHETIC (code reading)
The previous session's uncommitted changes would have created new failures:
- `python/workspace.py` (working tree) requires 10 fields per chart line; the deployed `HAObserver.ex5` (2026-12-17) emits 8. After a restart every chart read would fail.
- `python/workspace.py` and `src/analysis.ts visual()` (working tree) accept the visible bar only at `closed + period`. After a weekend or holiday the current bar opens later, so the first bars of every session would fail chart evidence.
- `src/analysis.ts` (working tree) removed the trading-permission check entirely instead of moving it to execution blocks, dropping one TypeScript gate during demo revalidation (`src/demo.ts:371-392`).

### RC9 — Session gaps counted as missing multi-timeframe bars (M6) · VERIFIED-LIVE (dataset replay)
`python/mermaid/mermaid.py:107` (`t-available[idx]<ms`) and `python/mermaid/worker.py:374-377` (`decision-closed >= period`) measure frame staleness in wall-clock time. Replaying the stored dataset (`3c4cdedd….json`, H1 2026-03-09 → 2026-12-18, 4900 rows):

| Frame | Rejected | Session gap (no H1 traded in the "missing" window) | History depth (frame starts later than H1) | Missing bar during trading |
|---|---|---|---|---|
| D1 | 897 | 897 (Mon 858, Sun 39) | 0 | 0 |
| H4 | 117 | 117 (Mon 78, Sun 39) | 0 | 0 |
| M30 | 731 | 1 | 730 (starts 2026-04-29) | 0 |
| M15 | 716 | 1 | 715 (starts 2026-04-29) | 0 |
| M5 | 520 | 3 | 517 (starts 2026-04-19) | 0 |

Frames overlap, so the union is the 1485 `frames` rejections. D1/H4 rejections are false: on Monday the last closed D1 bar is Friday's and nothing is missing. Lower-frame rejections are legitimate (insufficient history depth) and stay. Prediction-time `usable` (`worker.py:398`, `stamp-opened<2*ms`) has the same weekend flaw (display only).

**4900 vs 4899:** `rows = len(b)` counts all H1 candles; the newest candle has no next-hour target, so `rejected = len(b) − 1 − usable` (`worker.py:401`): 3176 + 1723 = 4899 classified samples.

## Not root causes (checked)

- Offset normalization: one measured offset (`round((trade − gmt)/900)·900`, `market_clock.py:24-25`) applied once in Python; Node never re-applies it. No hardcoded timezone.
- Mermaid predictions are never consumed by runtime, workflow, lifecycle or demo code (only `src/mermaid.ts` and `/api` display routes), so research predictions cannot reach execution.
- Historical DST: history projections use the current offset (documented `barTimeBasis`); consistent across frames, so not a cause of frame rejections. Real DST transitions remain NOT VERIFIED.

## Corrections (working tree, 2026-12-19)

| RC | Correction | Location |
|---|---|---|
| RC1 | Trading permission is an execution block (`tradingPermission`, reason `permission`) instead of an observation error. Still enforced by `Runtime.ready()` and the Python order path. Doctor probe reports the same read-only flags. | `src/workflow.ts:165`, `src/analysis.ts inspect()`, `python/diagnostics.py:51`, `src/failure.ts` (`TRADING_PERMISSION`) |
| RC2 | HAObserver judged by heartbeat age at the poll; delayed polls shown as "Waiting for next MT5 poll". | `web/Autonomy.tsx:110` |
| RC3 | Failure path merges into the previous inspection and changes only the failing component; nine independent health components with persisted last success and 90 s ageing. | `src/runtime.ts:1062`, `src/health.ts:132,325,476`, `src/server.ts:381`, `web/layout.tsx`, `web/pages/Dashboard.tsx` |
| RC4 | One bounded lead tolerance (1000 ms) shared by Python normalization and every Node check; stale and larger leads stay blocked. | `src/time.ts:4`, `python/market_clock.py:6`, `src/analysis.ts:86`, `src/runtime.ts:441`, `src/engine.ts`, `src/demo.ts`, `src/cost-store.ts`, `src/costs.ts` |
| RC5 | `TRADING_MODE` removed from model compatibility and history gating; compatibility report reads model manifests (path, SHA-256, schema, source, Python libraries, features) and lists cosmetic vs model fields. | `src/mermaid.ts:149,178,222`, `src/history.ts:278` |
| RC6 | Checked, compatible candidate produces shadow predictions labelled "Candidate research only" (`stage: candidate`); approved and research tallies derived separately from stored rows. Promotion stays manual. | `src/mermaid.ts:427,1097` |
| RC7 | Historical bundle labelled with its real bar range and "not current market evidence"; live capture navigates to the last bar and reports visible bar and capture time. | `src/server.ts:360`, `web/Workspace.tsx:308`, `mql5/HAWorkspace.mq5:83` |
| RC8 | Legacy 8-field HAObserver lines accepted with viewport `unverified`; visible bar must be ≥ closed + period (gap-safe) and not after the tick; health reports `CHART_VIEWPORT_UNVERIFIED`. | `python/workspace.py:66`, `src/analysis.ts:321`, `src/health.ts:325` |
| RC9 | Frames ≥ H1 are stale only if an H1 bar traded inside a window that had to close by decision time; sub-hour frames unchanged; identical results on continuous data; no look-ahead. | `python/mermaid/mermaid.py:96,132`, `python/mermaid/worker.py:379` |

## Before and after

| Diagnostic | Before (2026-12-18 15:57 UTC doctor, owner DB) | After (2026-12-18 18:10 UTC doctor, live soak) |
|---|---|---|
| Runtime observations | every cycle `UNKNOWN` at `INSPECT_ENVIRONMENT`, poll ≈ 60.7 s | 751/755 verified in 31.4 min, poll p50 2.51 s; 4 genuine quiet-tick `STALE`, recovered next poll — VERIFIED-LIVE (observer mode) |
| Stored inspection | `{"reason":"IPC_FAILURE"}` | full inspection with `observedAt`; failures keep healthy fields |
| Tick | doctor CURRENT 824 ms; dashboard 438 s old | CURRENT, offset +7200 s, raw −7 197 674 ms, normalized p50 1.4 s / p95 6.0 s |
| HAObserver heartbeat | "Waiting for HAObserver" | heartbeat age p95 1.6 s, max 2.0 s |
| MT5 health | not modelled | 8 components ok, chart evidence `stale` (`CHART_VIEWPORT_UNVERIFIED`, legacy service), trading `blocked` (`TRADING_PERMISSION`) |
| Mermaid status (`TRADING_MODE=demo`) | `WORKSPACE_INCOMPATIBLE`, trainingReady false | `CANDIDATE_ONLY`, `compatible: true`, trainingReady true |
| Shadow predictions | 0 | first research prediction 2026-12-18 18:00:06 UTC from candidate 30734629 (stage candidate); automatic candidate `17cd1ca1…` trained 18:00:15, not promoted |
| Dataset (replay of stored dataset) | 3176 eligible, 1723 rejected, frames 1485 (D1 897, H4 117) | 3935 eligible, 964 rejected, frames 726 (D1 0, H4 0; M30/M15/M5 depth unchanged) — VERIFIED-SYNTHETIC replay; the live worker used the old rule during the soak |

## RC10 — Chart evidence conflict on every frame after the new HAObserver (2026-12-19)

Owner installed the recompiled HAObserver. Diagnostics then showed "Chart evidence conflicts" on D1, H4, H1, M30, M15 and M5 while broker, tick (3.5 s), heartbeat and offset were normal.

- Cause: `src/analysis.ts:324-327` checked the chart capture time (`TimeGMT` written while the service answers the poll) against `q.at`, the time of the last tick. The tick is normally a few seconds older than the poll, so whenever tick age exceeded about one second the capture counted as "future" and every frame failed. My earlier test set `capturedAt = q.at - 1000` and did not catch it.
- Secondary: `mql5/HAWorkspace.mq5:107` compared `captured` (TimeGMT) with `started` (TimeCurrent, server time +7200 s), so for the first two hours after a service start the screenshots were retaken on every poll. Harmless for correctness, wasteful.
- Fix: capture time is compared with `inspection.clock.checkedAt`, the local check time of the same poll (`src/analysis.ts`), with the same 1000 ms lead tolerance and period + 300 s age limit. HAObserver/HAWorkspace keep a separate `startedGmt`.
- Evidence: test "judges capture time against the poll check time" — VERIFIED-SYNTHETIC. 30 read-only live polls 2026-12-19 (`data/s60-chartcheck-after-30.json`): new rule 0 conflicts, all six frames values/viewport `verified`; the old rule would have flagged 17 of 30 polls (all six frames whenever tick age > ~1 s) — VERIFIED-LIVE. MQL5 compiles 0 errors / 0 warnings in `data/s60-mql`; the `startedGmt` service change is not installed — NOT VERIFIED.

## RC11 — Candidate 17cd1ca1 loses in walk-forward and holdout (2026-12-19)

Measured by replaying the training-time code (9669c5b) on dataset `e55c94d7…`; reproduction matches the stored report exactly (`data/s60-mermaid-17cd1ca1-diagnosis.json`).

- The owner cost configuration was blocked (`COST_COMMISSION`, `src/cost-store.ts:354`), so the worker used `spec=None` and the default 1.5 pip (`python/mermaid/worker.py:273-274,383`); `benchmark_b` returned None (`python/mermaid/mermaid.py:301`). The SL/TP/timeout trade was never simulated for this candidate.
- Reported PF and pip/signal were the next H1 open→close move minus 1.5 pip (`mermaid.py:150,165`), labels were that move beyond the cost (`mermaid.py:151`). Break-even precision for that metric is 0.52–0.55, not 0.33.
- Precision equalled a random side on the same bars (WF 0.37–0.39 vs 0.37–0.39; holdout 0.39–0.43 vs 0.39–0.41), direction accuracy 0.47–0.51, gross PF 0.92–1.11: no edge; the loss is the cost.
- Costs were deducted once; bid/ask crossing is correct. Ambiguous bars 0–1.1 %, impact ≤ 0.19 pip/trade. In a diagnostic SL/TP simulation 47–59 % of trades timed out; only 15–23 % of one-bar label hits reached the target.

Correction (owner-approved proposals 2 and 3): triple-barrier labels from the simulated trade itself (default contract for observed A), purge horizon 6 H1, `path` rejection reason, trade-based A metrics with random-side baseline, gross PF, SE per signal and side/session/exit breakdowns, explicit legacy and "B not evaluated" notices in Mermaid Logic, shadow outcomes scored by the closed six-bar trade. Tests: `TripleBarrierTests` (5), reconcile test in `tests/section60.test.ts` — VERIFIED-SYNTHETIC.

Isolated retrain on a copy of the owner data (root `data/browser-s60tb`, no bridge): candidate `0d027b39`, 3765 usable samples (path 170), classes sell/neutral/buy 1725/585/1455. Majority walk-forward precision 0.412 vs random 0.419, PF 0.80 vs 0.79, gross PF 1.03 vs 1.02; holdout precision 0.443 vs 0.436, PF 0.93 vs 0.92. Still no edge over a random side. Forest holdout PF 1.20 (+1.31 ± 0.62 pip/signal) contradicts its walk-forward (0.75) and is one of six models: not evidence. Not promoted; not registered in the live database.
