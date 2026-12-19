# Section 60 — Progress

Specification: private owner copy at ignored `data/SECTION_60.md` (pasted 2026-12-19). Root causes, corrections and before/after: [section60-root-cause.md](section60-root-cause.md). Backup before changes: `backups/section60/20261219-001836/` (forex.db, Mermaid datasets and models, reports, SHA256SUMS). Live evidence: ignored `data/s60-soak/` (`summary.json`, monitor logs, mid-soak probe), `data/s60-doctor-probe-before2.log`, `data/s60-doctor-after.log`.

Labels: **VERIFIED-LIVE** = real MT5 demo terminal or owner runtime data · **VERIFIED-SYNTHETIC** = tests/mocks only · **NOT VERIFIED**.

## Starting point (session 2, 2026-12-19)

The previous session left about 600 uncommitted lines (health model, time constants, Mermaid compatibility report, UI) with no tests, no handoff entry and three regressions (RC8). Nothing was reverted; the partial work was completed and corrected in place.

## Status

| Item | Status | Evidence | Remaining work |
|---|---|---|---|
| M1 Root cause | DONE | RC1–RC9 with file:line. RC1 VERIFIED-LIVE (probe: `tradingPermission.terminal=false`); RC2–RC7, RC9 VERIFIED-LIVE from owner DB, terminal files and dataset replay; RC8 code reading | — |
| M2 Unified MT5 health | DONE | `src/health.ts` nine components, persisted last success, ageing, correct reasons; permission as execution block; failure path keeps healthy fields. Tests "M2 …", "RC1/RC3 runtime" — VERIFIED-SYNTHETIC. Live soak observer mode 31.4 min, 751/755 verified, poll p50 2.51 s, heartbeat p95 1.6 s — VERIFIED-LIVE | Demo-mode runtime soak NOT VERIFIED (auto mode refused starting the server with `DEMO_EXECUTION=true`); dashboard `/api/state` live view needs owner sign-in — NOT VERIFIED |
| M3 Timestamp reconciliation | DONE | One measured offset in Python, one 1000 ms lead tolerance everywhere. Tests `test_section60_observed_plus_7200_offset`, "M3 canonical timestamps" — VERIFIED-SYNTHETIC. Live offset +7200 s on all 755 polls, normalized CURRENT — VERIFIED-LIVE | Real DST transition NOT VERIFIED |
| M4 Workspace compatibility | DONE | Manifest-based report, exact blockers, `TRADING_MODE` operational. Tests "M4/M7 …" — VERIFIED-SYNTHETIC. Live CLI under `TRADING_MODE=demo`: `CANDIDATE_ONLY`, `compatible: true`, trainingReady true — VERIFIED-LIVE | Owner decision on cosmetic fields inside the fingerprint |
| M5 Chart evidence | DONE (software) | Legacy/new HAObserver lines, gap-safe viewport rule, historical bundle labelled; capture time judged against the poll check time (RC10). Tests — VERIFIED-SYNTHETIC. New service 2026-12-19: 30 live polls, viewport verified, 0 conflicts — VERIFIED-LIVE. Live: six frames verified values on every poll; viewport `unverified` (deployed service from 2026-12-17) — VERIFIED-LIVE. MQL5 compiles 0 errors / 0 warnings | Owner installs the recompiled HAObserver; viewport and capture time live — NOT VERIFIED |
| M6 Dataset audit | DONE | Session-aware staleness for frames ≥ H1. Tests `Section60FrameTests` (continuous equivalence, weekend vs real gap, no look-ahead) — VERIFIED-SYNTHETIC. Replay of the owner dataset: eligible 3176 → 3935, D1/H4 false rejections 1014 → 0 — VERIFIED-SYNTHETIC (replay) | Live worker run with the new rule after restart — NOT VERIFIED; M30/M15/M5 depth rejections (≈725) remain by design (history caps) |
| M7 Shadow lifecycle | DONE | Candidate research predictions labelled and tallied separately; manual promotion. Triple-barrier labels and trade-scored outcomes (RC11). Test — VERIFIED-SYNTHETIC. Live: first research prediction 18:00:06 UTC, automatic candidate 18:00:15 UTC (not promoted) — VERIFIED-LIVE | Outcome of that prediction matures at 19:00 UTC (after the soak) — NOT VERIFIED; approved production predictions need an owner promotion |
| M8 Dashboard | DONE | Independent health rows with last success, blockers, evidence age, recovery; header partial states; Mermaid compatibility table and counts; empty states; bilingual. 6/6 Playwright scenarios on isolated profile — VERIFIED-SYNTHETIC | Owner visual review on the live profile |
| RC12 Demo readiness | DONE (software) | Cost evidence collected in demo deployment; misleading Observer and model labels fixed. 132 Vitest, typecheck, lint, build — VERIFIED-SYNTHETIC | Owner restart, owner cost fallbacks, market open — NOT VERIFIED |
| Signal source | DONE (software) | A/B/C selector, Mermaid execution gate, pending-bar handling. 141 Vitest, 6 Playwright, typecheck, lint, build — VERIFIED-SYNTHETIC | No model passes the gate; live demo entry NOT VERIFIED |
| M9 Runtime verification | DONE (within limits) | 130 Vitest, 23 Python bridge, 34 Mermaid, typecheck, lint, build, 6 Playwright, `git diff --check`, live probes before/mid/after, 31.4 min live soak — see root-cause doc | Demo-mode soak, automatic reconnect after a real outage, owner dashboard view, outcome evaluation — NOT VERIFIED |
