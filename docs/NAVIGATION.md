# Navigation and feature migration

Compared with web/main.tsx at 0781ed1. Checkmarks indicate interface paths present in the redesign. They do not certify a broker connection. The first subpage is the default. Browser Back and Forward follow hash history.

| Prior capability | Destination | Route or control |
| --- | --- | --- |
| [x] Setup, login, language and logout | Session and top bar | Owner menu, EN / ID |
| [x] Stream, alerts and acknowledgement | Top bar | Bell, mark read, related module |
| [x] Pause, resume, emergency stop, reset | Top bar | Reset returns to paused |
| [x] Account, price trace, health, capital, activity | Dashboard | #/dashboard/home |
| [x] Six frames, indicators, synthetic example, native and historical evidence, observed prediction shortcut | Trading | #/trading/chart |
| [x] Market summary, deterministic review, authorized chat and visual evidence | Trading | market, analysis |
| [x] Plan, sizing and risk validation | Trading | plan |
| [x] Demo monitoring and gated single demo authorization | Trading | positions, pending |
| [x] Paper ledger, position close and history | Trading | paper |
| [x] Engine checks and scheduler | Mermaid Logic | #/mermaid/overview |
| [x] Source selection, archive, import, history, validation and recovery | Mermaid Logic | data |
| [x] Challenger, comparison, evaluation, synthetic clock, promotion and rollback | Mermaid Logic | training, comparison, evaluation, history |
| [x] Demo history import, note search, preference, disable and delete | Mermaid Logic | memory |
| [x] Journal, activity, raw events and capital alerts | Laporan | journal, activity |
| [x] M5 replay, synthetic experiments and statistics | Laporan | backtesting |
| [x] Close summaries and CSV | Laporan | performance, transactions, calendar, strategies, export |
| [x] Risk limits, provider usage and diagnostics | Pengaturan | risk, advanced, diagnostics |
| [x] MT5 focus, capture and timestamp | Pengaturan | desktop |
| [x] Backup and server report generation | Pengaturan | backup |
| [x] Security, local configuration and preferences | Pengaturan | account, mt5, strategy, mermaid, notifications, appearance |

The additional route names follow their section root, e.g. #/reports/journal and #/settings/diagnostics. Restore and password recovery remain local maintenance procedures. No order-related control is available in Observer mode.

Section 56 M1–M3 retains the five destinations. Mermaid Logic → Data & Indikator shows the H1 audit and broker inputs. Perbandingan Model → Bandingkan replays the newest observed candidate and displays B below feature influence.

### Section 55.2

Use the bell for Active, Unread, Resolved or All and Open module for the corresponding operational view. Settings → MetaTrader 5 Connection, Notifications and System & Diagnostics show connection reliability. Acknowledgment preserves safety controls.

## M3.1

Settings → Broker & Transaction Costs / Pengaturan → Broker & Biaya Transaksi uses `#/settings/costs`. Mermaid Logic Overview, Data & Indicators and Model Comparison link to this settings page. Edit assumptions and Review & save jump within the page. The five primary destinations are unchanged.

## Autonomous controls

Dashboard → Autonomous trading shows the operating state, live quote, entry controls and timeline. Trading adds Autonomous Trading, Execution History, Risk Monitoring and Demo Execution Test alongside Trading Plan, Open Positions and Paper Trading. Settings → Broker & Transaction Costs separates live and sampled spreads. See [owner guide](AUTONOMOUS_TRADING.md).

## Large Language Mermaid

Mermaid Logic → Large Language Mermaid (`#/mermaid/llm`) is a read-only monitor of the standalone `mermaid_py` transformer: manifest from `<root>/mermaid_py/models`, loopback shadow API via `GET /api/llm/status` (LLM_PORT, default 8765). It has no execution, risk or account controls and shows "API not running" when Python is stopped.
