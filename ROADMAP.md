# Heisenberg Autonomos implementation checklist

All phases remain open until their full scope and acceptance gates are verified. See [local evidence](docs/ACCEPTANCE.md). The next priority is demo recovery and supervised testing on a dedicated account.

- [ ] Phase 1: Core infrastructure, database, configuration, authentication, dashboard, WebSocket, security, persistent memory schema and event/decision journal foundations.
- [ ] Phase 2: MetaTrader integration, Python bridge, market data, account synchronization, paper trading.
- [ ] Phase 3: Quantitative analysis, strategy engine, deterministic risk engine, position sizing.
- [ ] Phase 4: AI reasoning, tool calling, hierarchical memory retrieval and consolidation, historical imports, proactive communication, capital management.
- [ ] Phase 5: Computer vision, desktop automation, Windows session management, visual verification.
- [ ] Phase 6: Autonomous demo execution, position management, trailing protection, emergency controls.
- [ ] Phase 7: Backtesting, analytics, continuous evaluation, counterfactual evaluation, strategy evolution and degradation detection, experimental learning, generated reports.
- [ ] Phase 8: Reliability, security hardening, Windows deployment, resource optimization, live readiness assessment.

## Working increments and remaining tasks

- [x] 1. Authenticated Fastify, React, WAL migration, event journal, FTS5, WebSocket and persistent controls.
- [ ] 1. Complete page coverage, localization, authorization review and remote HTTPS configuration.
- [x] 2. Worker IPC, demo snapshot contract, M5 validation, isolated paper account and mock history import.
- [ ] 2. Verify terminal sync, add multi-timeframe caching, gap detection, sessions, richer order history and other instruments.
- [x] 3. Moving averages, RSI, ATR, MACD line, bands, four signals, deterministic sizing and persistent limits.
- [ ] 3. Add market structure, multi-timeframe confirmation, news blackout, currency conversion, correlation limits and cash-flow adjustments.
- [x] 4. Advisory structured request path, persistent preferences, FTS, message alerts, simple consolidation, reservations and capital review.
- [ ] 4. Verify model integration, add read-only tools, multimodal input, AI and hybrid engines, licensed news, full historical formats, evidence scoring, contradiction handling and actual cost estimation.
- [x] 5. Desktop availability probe and restricted MT5 focus and crop code.
- [ ] 5. Verify rendering, implement redaction, RDP transition monitoring, safe element-level action plans and visual feedback.
- [x] 6. Simulated trailing, break-even, protective exits and emergency latch. Mocked one-entry demo locks and reconciliation.
- [ ] 6. Validate real demo operation, automatic management and closure, manual reconciliation workflow, pending orders, partial fills, account types and adaptive position management.
- [x] 7. Replay, chronological holdout, next-bar counterfactual, aggregate performance, degradation alert and eight report views.
- [ ] 7. Walk-forward research, statistical uncertainty, execution quality, shadow candidates, long-term experiments, approval and rollback lifecycle.
- [x] 8. Windows setup, doctor, optional logon task script, verified backup and restore, CI configuration, secret scanning workflow and audit.
- [ ] 8. Verify Windows reboot, VPS recovery, scheduled task, hosted CI, encrypted migration, resource limits, retention and watchdog behavior. Live trading stays unavailable.
