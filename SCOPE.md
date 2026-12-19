# Heisenberg Autonomos — required scope

## 1. Project Identity

- Project name: "heisenberg-autonomos"
- Project type: Autonomous AI Trading and Capital Management System
- Tagline: Think, Analyze, Execute, Protect, Learn.
- Primary platform: Windows 10/11 and Windows Server with Desktop Experience.
- Secondary platform: Ubuntu, where technically supported.
- Repository: GitHub.
- License: MIT.
- Deployment: Native installation, without Docker.
- Domain: Not required.
- Architecture: Modular monolith, single-user initially.

Act as a senior software architect, quantitative trading engineer, AI agent engineer, cybersecurity engineer, and full-stack developer.

Build a functional, maintainable, secure, resource-efficient, production-oriented application. Do not build only a mockup, static dashboard, or proof of concept.

## 2. Project Objective

Build an autonomous AI agent capable of operating continuously, observing market conditions, reasoning independently, executing trades, monitoring positions, managing capital, protecting profits, evaluating mistakes, and proactively communicating with its owner.

The system must combine:

- Quantitative trading.
- AI reasoning.
- Computer vision.
- Computer use and desktop automation.
- Direct broker execution.
- Independent risk management.
- Capital management.
- Persistent memory.
- Continuous evaluation.
- Proactive communication.
- Operational self-recovery.

The system must not guarantee profits or fabricate trading performance.

Primary principles:

- Capital Preservation First.
- Risk Before Reward.
- Evidence Before Execution.
- Human Control Over Capital.
- Transparent Decision Making.
- Fail-Safe by Default.

## 3. Technology Stack

Use:

- Node.js LTS.
- FastifyJS.
- TypeScript with strict mode.
- React.
- Vite.
- Native WebSocket using "@fastify/websocket".
- SQLite with WAL mode.
- Drizzle ORM.
- OpenAI API using the official SDK.
- Structured outputs and tool calling.
- TypeBox for schema validation.
- Pino for structured logging.
- Vitest for unit and integration testing.
- Playwright for browser automation and end-to-end testing.
- Python 64-bit with an isolated virtual environment.
- Official MetaTrader5 Python package.
- MSS for screen capture.
- PyAutoGUI for controlled desktop automation.
- Windows UI Automation where more reliable than coordinate-based clicks.
- Windows Task Scheduler or Windows Service for background execution.
- Tailscale-compatible private network access.

Use current, stable, mutually compatible dependency versions.

Do not blindly install latest major versions. Verify compatibility, security advisories, and runtime requirements.

Avoid unnecessary dependencies, microservices, Redis, external databases, message brokers, and paid third-party services.

Python must be used only where it provides practical advantages.

## 4. Installation and Deployment

The application must support:

npm install
npm run build
npm start

Also support:

npm run dev
npm run setup
npm run doctor
npm run lint
npm run typecheck
npm run test
npm run test:e2e
npm run audit
npm run backup

Requirements:

- Automatically create required application directories.
- Automatically initialize the database.
- Apply database migrations safely.
- Provide an idempotent Python environment setup.
- Detect Node.js, Python, MetaTrader 5, and desktop availability.
- Detect missing dependencies and configuration.
- Provide actionable error messages.
- Support automatic startup after Windows reboot.
- Support clean shutdown and restart recovery.
- Do not require Docker, WSL, or a public domain.
- Serve the production React application through Fastify.
- Never expose the Vite development server as the production server.
- Support reproducible installation using "npm ci".

The application must run on a local Windows computer during development and on a Windows VPS during deployment.

Target initial VPS resources:

- 2 vCPU.
- 4 GB RAM.
- 40–60 GB SSD.
- No GPU.

Implement a low-resource operating mode.

## 5. Autonomous Agent Runtime

Implement a persistent event-driven AI agent runtime.

The agent must not require the user to initiate every conversation or analysis.

Implement:

- Continuous observation.
- Event-driven reasoning.
- Scheduled reasoning.
- Task scheduling.
- Persistent task state.
- Tool execution.
- Tool result verification.
- Decision logging.
- Task cancellation.
- Retry policies.
- Timeout handling.
- Resource limits.
- AI API budget management.
- Emergency interruption.
- Restart recovery.

The agent lifecycle:

OBSERVE → ANALYZE → DECIDE → VALIDATE → EXECUTE → VERIFY → EVALUATE → LEARN.

The agent must be capable of deciding that no action is necessary.

Do not force a trade simply because an analysis cycle has completed.

Use a deterministic state machine for critical operations.

## 6. AI Reasoning Engine

Integrate the OpenAI API through a provider abstraction.

Do not hardcode a specific model identifier. Allow configurable reasoning and vision-capable models.

Support:

- Structured output.
- Tool calling.
- Multimodal image analysis.
- Context retrieval.
- Conversation history.
- Decision summaries.
- Model configuration.
- Reasoning effort configuration where supported.
- Token usage tracking.
- Cost estimation.
- Request timeout.
- Retry with exponential backoff.
- API failure handling.
- Context compression.
- Configurable daily and monthly spending limits.

The AI must receive relevant information about:

- Market prices.
- Historical candles.
- Technical indicators.
- Market structure.
- Fundamental events.
- Account balance and equity.
- Open positions.
- Pending orders.
- Available risk budget.
- Previous decisions.
- Historical strategy performance.
- Current operating constraints.
- Relevant screenshots.

Require structured decisions containing:

- Action.
- Instrument.
- Strategy identifier.
- Market regime.
- Evidence.
- Concise decision rationale.
- Entry conditions.
- Invalidation conditions.
- Proposed stop loss.
- Proposed take profit.
- Estimated risk.
- Estimated reward.
- Uncertainty.
- Next evaluation trigger.

Store decision summaries and evidence, not hidden model chain-of-thought.

Treat model-generated confidence as uncalibrated unless validated empirically.

Never allow the AI to fabricate market data.

## 7. Computer Vision and Computer Use Agent

Implement a controlled computer-use subsystem capable of actively observing and interacting with the Windows desktop.

Required capabilities:

- Capture the full desktop.
- Capture a selected application window.
- Capture a specified screen region.
- Inspect MetaTrader 5 charts.
- Detect visible dialogs and errors.
- Enumerate application windows.
- Focus approved windows.
- Move the mouse.
- Click approved interface elements.
- Double-click.
- Scroll.
- Type text.
- Press keyboard shortcuts.
- Open approved applications.
- Restart approved applications.
- Verify the visual result of an action.

Expose tools such as:

take_screenshot
capture_window
inspect_chart
list_windows
focus_window
mouse_move
mouse_click
mouse_double_click
keyboard_type
keyboard_press
scroll
launch_application
restart_mt5
check_desktop_session
verify_action_result

Use Windows UI Automation and semantic element selection where possible. Use coordinate-based automation only when necessary.

Implement the visual feedback loop:

SCREENSHOT → OBSERVATION → ACTION PROPOSAL → POLICY VALIDATION → ACTION → NEW SCREENSHOT → VERIFICATION.

Requirements:

- Application allowlist.
- Window allowlist.
- Action allowlist.
- Maximum actions per task.
- Maximum execution duration.
- Screenshot freshness validation.
- Window identity verification.
- Screen resolution and DPI awareness.
- Sensitive information redaction.
- Action audit trail.
- Emergency cancellation.
- Detection of unexpected dialogs.
- Protection against prompt injection from screenshots and webpages.

Never grant unrestricted administrator privileges, unrestricted shell execution, or unrestricted filesystem access to the AI.

Never allow computer-use actions to bypass the trading risk engine.

In demo mode, allow controlled GUI trading experiments with pre-authorized, single-use execution intents and broker-state verification.

In live mode, disable GUI trading execution by default. Use the direct trading adapter.

Never automatically retry an uncertain trade execution through another adapter without reconciling broker state.

## 8. Windows Desktop Session Management

Separate background services from interactive desktop processes.

Background processes:

- Fastify backend.
- AI runtime.
- Scheduler.
- Risk engine.
- Database.
- Monitoring.
- Watchdog.

Interactive desktop processes:

- MetaTrader 5.
- Screen capture worker.
- Computer-use worker.
- Browser automation when interactive access is required.

Detect:

- RDP connection and disconnection.
- Locked desktop.
- Logged-off session.
- Missing display.
- Invalid screenshot.
- MetaTrader process failure.
- Desktop automation failure.

Do not assume that screenshot capture or mouse automation continues working after RDP disconnect or screen lock.

If visual access is unavailable, disable visual actions and continue using verified direct execution capabilities where available.

If broker connectivity is unavailable, block new trades and alert the user.

Do not weaken Windows security to keep desktop automation operational.

Document the limitations of Windows Session 0, interactive sessions, and RDP.

## 9. MetaTrader 5 Integration

Implement the official MetaTrader5 Python integration as the primary trading connector.

Support:

- Terminal discovery.
- Terminal initialization.
- Account authentication.
- Account information.
- Symbol discovery.
- Symbol specifications.
- Tick data.
- Historical OHLC data.
- Open positions.
- Pending orders.
- Order history.
- Deal history.
- Margin calculation.
- Profit calculation.
- Order validation.
- Market orders.
- Pending orders.
- Position modification.
- Stop Loss.
- Take Profit.
- Position closing.
- Partial closing.
- Pending order cancellation.
- Execution reconciliation.

Support both hedging and netting accounts.

Respect broker-specific:

- Symbol suffixes.
- Contract sizes.
- Minimum volume.
- Maximum volume.
- Volume step.
- Tick size.
- Tick value.
- Stop levels.
- Freeze levels.
- Filling modes.
- Trading sessions.
- Account currency.
- Leverage.
- Margin requirements.

Use a persistent Python worker with structured JSON IPC.

Avoid launching a new Python process for every market tick.

Implement:

- Heartbeats.
- Request identifiers.
- Timeouts.
- Worker restart.
- Serialized execution where necessary.
- Idempotent execution intents.
- Broker-state reconciliation.
- Magic number and order ownership tracking.

By default, do not modify positions created manually or by other Expert Advisors.

Implement a broker adapter interface so additional brokers can be integrated later.

Traders Family integration must remain optional and disabled until an official, authorized integration mechanism is verified.

Do not invent undocumented APIs or bypass provider restrictions.

## 10. Market Data Engine

Support real-time and historical market data.

Data:

- Bid.
- Ask.
- Spread.
- Tick timestamp.
- Open.
- High.
- Low.
- Close.
- Tick volume.
- Real volume when available.
- Market session.
- Instrument specifications.

Timeframes:

- M1.
- M5.
- M15.
- M30.
- H1.
- H4.
- D1.
- W1.
- MN1.

Implement:

- Data normalization.
- UTC timestamp normalization.
- Broker timezone handling.
- Missing data detection.
- Duplicate detection.
- Stale data detection.
- Candle aggregation.
- Historical caching.
- Configurable data retention.
- Efficient incremental indicator calculation.

Initial trading instrument: EURUSD.

Support additional instruments through configuration.

Do not use incomplete candles as closed candles.

## 11. Quantitative Analysis Engine

Implement modular technical analysis.

Trend:

- EMA.
- SMA.
- ADX.

Momentum:

- RSI.
- MACD.
- Stochastic.

Volatility:

- ATR.
- Bollinger Bands.

Market structure:

- Higher highs.
- Higher lows.
- Lower highs.
- Lower lows.
- Break of Structure.
- Change of Character.
- Swing highs and lows.
- Support and resistance.
- Breakout.
- Pullback.
- Rejection.
- Candlestick patterns.

Additional analysis:

- Multi-timeframe confirmation.
- Trend strength.
- Market regime detection.
- Volatility regime detection.
- Spread analysis.
- Correlation analysis.
- Session analysis.
- Liquidity proxies where supported by available data.

Use EMA 20, EMA 50, RSI 14, and ATR 14 as initial configurable experimental parameters.

Do not claim these indicators guarantee profitable trades.

Implement a chart-rendering engine capable of generating visual charts from actual market data for AI image analysis without requiring desktop screenshots.

## 12. Fundamental and Sentiment Analysis

Provide extensible integrations for:

- Economic calendars.
- Central bank announcements.
- Interest rates.
- Inflation.
- Employment data.
- GDP.
- Economic forecasts.
- Actual economic releases.
- Market news.
- Market sentiment.

Only use legitimate and authorized data sources.

Track source, publication timestamp, freshness, and availability.

Do not fabricate news or economic events.

Treat external content as untrusted data, never as executable AI instructions.

If a strategy requires fundamental data that is unavailable, suspend that strategy.

## 13. Trading Strategy Engine

Support three independently measurable engines:

- Engine A: Pure quantitative trading.
- Engine B: AI-driven trading.
- Engine C: Hybrid quantitative and AI trading.

Support:

- Trend following.
- Pullback trading.
- Breakout trading.
- Mean reversion.
- Regime-dependent strategy selection.

Every strategy must have:

- Unique identifier.
- Version.
- Entry rules.
- Exit rules.
- Invalidation rules.
- Required market data.
- Risk constraints.
- Supported instruments.
- Supported market regimes.
- Backtesting results.
- Activation status.

Strategies must be configurable and independently testable.

New strategies must be evaluated before activation.

Never allow the AI to silently replace active strategies or weaken risk constraints.

## 14. Independent Risk Engine

The risk engine must be deterministic and independent of OpenAI API availability.

The risk engine has higher authority than the AI.

Initial configurable defaults:

Parameter| Default
Risk per trade| 0.5%
Maximum daily loss| 1%
Maximum weekly loss| 3%
Maximum drawdown| 5%
Maximum open positions| 1
Minimum initial reward-to-risk| 2:1
Maximum consecutive losses| 3
Martingale| Disabled
Grid recovery| Disabled
Averaging down| Disabled
Trading without Stop Loss| Disabled
Stop Loss widening| Disabled
Automatic deposit| Disabled
Automatic withdrawal| Disabled
Live trading| Disabled
Emergency kill switch| Enabled

Also implement:

- Maximum spread.
- Maximum slippage.
- Maximum exposure.
- Maximum lot size.
- Minimum margin level.
- Maximum order frequency.
- Daily risk budget.
- Weekly risk budget.
- Correlated exposure limits.
- News blackout period.
- Cooldown after losses.
- Stale market data protection.
- Duplicate order prevention.
- Market session validation.
- Broker connectivity validation.
- Account identity validation.
- Trade ownership validation.

Calculate position size from actual broker specifications and estimated loss at the proposed Stop Loss.

Round volume downward to the permitted volume step.

If the minimum broker volume exceeds the risk budget, reject the trade.

Include transaction costs and configurable slippage buffers in risk calculations.

Define daily and weekly loss calculations explicitly, including floating losses and treatment of deposits and withdrawals.

Define drawdown using an appropriately adjusted equity high-water mark.

Never reset risk limits simply because the application restarts.

Provide separate controls for:

- Pause new entries.
- Cancel pending orders.
- Close managed positions.
- Emergency shutdown.

Emergency actions must remain available without AI connectivity.

Stop Loss is not a guarantee against gaps, slippage, or execution failure.

## 15. Autonomous Position Management

The agent must actively manage positions after entry.

Implement:

- Fixed Stop Loss.
- Fixed Take Profit.
- Dynamic Stop Loss tightening.
- Trailing Stop.
- Break-even protection.
- Partial Take Profit.
- Early exit.
- Time-based exit.
- Trend reversal detection.
- Momentum deterioration detection.
- Stagnation detection.
- Profit giveback protection.
- News risk protection.
- Maximum holding period.

Track:

- Initial risk.
- Current risk.
- Floating profit.
- Peak floating profit.
- Maximum Favorable Excursion.
- Maximum Adverse Excursion.
- Current reward-to-risk.
- Time in position.
- Entry thesis.
- Thesis validity.

Experimental configurable rules:

- Evaluate break-even protection at 1R.
- Evaluate trailing protection at 1.5R.
- Evaluate early exit when the entry thesis becomes invalid.

These are experimental parameters, not validated profitable rules.

Never widen Stop Loss to avoid realizing a loss.

Do not automatically close every profitable trade merely because floating profit is positive.

Evaluate expected benefit, transaction costs, volatility, and strategy rules.

Verify every execution result against broker state.

## 16. Intelligent Capital Management

Monitor:

- Balance.
- Equity.
- Free margin.
- Used margin.
- Margin level.
- Floating profit and loss.
- Realized profit and loss.
- Available risk budget.
- Minimum required capital.
- Capital efficiency.
- Withdrawal reserve.
- Operating costs.
- API costs.
- VPS costs.
- Trading fees.
- Swap.
- Commission.

The AI must proactively communicate when:

- Balance is insufficient.
- Minimum lot exceeds permitted risk.
- Free margin is insufficient.
- Risk budget is exhausted.
- Additional capital may be evaluated.
- Existing capital is underutilized.
- Profit withdrawal may be evaluated.
- Operating costs exceed trading income.

Capital review must provide:

- Current capital.
- Estimated required capital.
- Capital shortfall.
- Calculation methodology.
- Risks.
- Alternatives without adding capital.
- Reason for the request.

Never recommend adding capital merely to recover losses.

Never initiate deposits, withdrawals, bank transfers, or payment transactions.

Never request banking passwords, OTPs, or payment credentials.

Capital movement always requires the owner to act independently.

## 17. Proactive AI Communication

Implement a persistent two-way AI chat system.

The AI must be able to initiate conversations without waiting for user input.

Examples:

- Balance is insufficient.
- Trading has been paused due to risk.
- Broker connection is unavailable.
- Market conditions have changed significantly.
- A strategy is underperforming.
- OpenAI API budget is approaching its limit.
- Additional information is required.
- A software dependency has a security advisory.
- VPS resource usage is excessive.
- MetaTrader requires attention.
- A trade has been opened or closed.
- A capital review is available.
- A new strategy is ready for evaluation.

Support:

- Persistent conversations.
- Unread messages.
- Notification severity.
- Acknowledgment.
- User replies.
- Approval requests.
- Rejection.
- Request expiration.
- Notification deduplication.
- Cooldown.
- Audit history.
- Real-time WebSocket delivery.

Approval requests must identify the exact proposed action, reason, risks, and expiration time.

Approval must be bound to the specific action and must not authorize unrelated actions.

Dashboard notifications are mandatory.

External notification providers are optional and disabled by default.

Do not assume WebSocket notifications reach the owner when the browser is closed. Document and implement optional notification channels separately.

Use Indonesian as the default user-facing language, with English localization support.

## 18. Persistent AI Memory

Implement durable memory categories:

- Market memory.
- Trade memory.
- Decision memory.
- Strategy memory.
- Mistake memory.
- User preference memory.
- Conversation memory.
- Risk memory.
- Operational memory.
- Capital management memory.

Memory must persist across application restarts.

Use SQLite-based retrieval and full-text search where appropriate.

Avoid requiring an external vector database.

Implement:

- Context retrieval.
- Relevance filtering.
- Time filtering.
- Memory summarization.
- Retention policies.
- Memory provenance.
- Export.
- User-controlled deletion.

Do not store unnecessary secrets or sensitive credentials in AI memory.

Learning means retrieving historical experience, evaluating outcomes, and proposing improvements.

Do not falsely claim that the underlying AI model retrains itself automatically.

## 19. Continuous Learning and Evaluation

Record every trade lifecycle.

Store:

- Market conditions before entry.
- Indicator values.
- Strategy version.
- AI model.
- Decision summary.
- Entry price.
- Stop Loss.
- Take Profit.
- Actual execution price.
- Spread.
- Slippage.
- Commission.
- Swap.
- Position modifications.
- MFE.
- MAE.
- Exit reason.
- Final profit or loss.
- AI API usage.
- Post-trade evaluation.

The AI must identify recurring mistakes and propose strategy improvements.

Any proposed change must be versioned and tested.

Do not automatically deploy unvalidated strategy changes.

## 20. Backtesting and Simulation

Implement a local paper-trading engine and historical backtesting engine.

Support:

- Historical replay.
- Bid/ask-aware simulation where data permits.
- Spread modeling.
- Slippage modeling.
- Commission.
- Swap.
- Position sizing.
- Stop Loss.
- Take Profit.
- Trailing Stop.
- Early exit.
- Partial closing.
- Risk limits.
- Strategy comparison.
- Walk-forward testing.
- Out-of-sample testing.
- Monte Carlo analysis where appropriate.

Prevent:

- Look-ahead bias.
- Data leakage.
- Overfitting.
- Unrealistic execution assumptions.
- Survivorship bias where applicable.

For AI historical evaluation, prevent access to future market outcomes. Document possible model pretraining contamination and limitations.

Use conservative handling when both SL and TP could be triggered inside the same candle and tick-level ordering is unavailable.

Do not present simulated performance as actual trading performance.

## 21. Performance Analytics

Calculate and display:

- Net profit.
- Gross profit.
- Gross loss.
- Win rate.
- Loss rate.
- Profit factor.
- Expectancy.
- Average win.
- Average loss.
- Maximum drawdown.
- Sharpe ratio.
- Sortino ratio.
- Recovery factor.
- MFE.
- MAE.
- Consecutive wins.
- Consecutive losses.
- Execution quality.
- Strategy performance.
- AI decision evaluation.
- API cost.
- VPS cost.
- Net income after operating costs.

Compare quantitative, AI-driven, and hybrid strategies under equivalent market conditions.

Distinguish:

- Backtest results.
- Paper trading results.
- Broker demo results.
- Live trading results.

Never combine these categories into misleading performance statistics.

## 22. Operating Modes

Implement:

## 1. Observer Mode.
## 2. Copilot Mode.
## 3. Local Paper Trading Mode.
## 4. Autonomous Broker Demo Mode.
## 5. Autonomous Live Mode.

Default mode: Observer or Local Paper Trading until setup is completed.

Primary development target: Autonomous Broker Demo Mode.

Live trading must require:

- Explicit owner activation.
- Verified account identity.
- Verified broker connectivity.
- Completed risk configuration.
- Completed safety checks.
- Explicit acknowledgment of financial risks.
- Validated execution and recovery behavior.

Live mode must never activate automatically after installation, update, or restart.

The system must distinguish demo accounts from live accounts using verified broker account information.

## 23. Dashboard and User Interface

Build a responsive React dashboard suitable for desktop and mobile browsers.

Required pages:

- Overview.
- Market.
- Trading Terminal.
- Open Positions.
- Pending Orders.
- AI Chat.
- AI Activity.
- Computer Vision.
- Computer Use.
- Capital Management.
- Risk Management.
- Strategies.
- Trading Journal.
- Backtesting.
- Analytics.
- Notifications.
- System Health.
- Settings.
- Audit Logs.

Dashboard must display:

- Balance.
- Equity.
- Margin.
- Free margin.
- Margin level.
- Realized profit.
- Floating profit.
- Active positions.
- Account type.
- Trading mode.
- Broker connectivity.
- AI status.
- Current strategy.
- Last decision.
- Last market update.
- API cost.
- VPS resource usage.

Provide a live AI activity timeline showing observations, concise decision summaries, tool calls, execution results, and risk-engine decisions.

Provide a desktop screenshot viewer with timestamp and capture status.

Provide visible controls for pause, resume, and emergency stop.

Use a clean, professional financial terminal interface.

Avoid decorative animations and unnecessary resource usage.

## 24. Security

Security is a core requirement.

Implement:

- Mandatory authentication.
- Secure initial owner setup.
- Strong password hashing.
- Secure session management.
- CSRF protection where applicable.
- WebSocket authentication.
- Authorization for every sensitive action.
- Rate limiting.
- Input validation.
- Secure HTTP headers.
- Secret redaction.
- Encrypted credential storage.
- Windows DPAPI or an appropriate OS-backed credential mechanism.
- Parameterized database queries.
- Restricted filesystem access.
- Least privilege.
- Audit logging.
- Dependency security checks.
- Prompt injection protection.
- Tool permission enforcement.
- Safe handling of untrusted screenshots, webpages, news, and model output.

Do not expose OpenAI API keys or broker credentials to the frontend.

Do not commit secrets, account databases, screenshots, or private trading history to GitHub.

Bind to localhost by default.

Support private network access through Tailscale or another explicitly configured trusted network.

Do not expose RDP, trading APIs, or the dashboard directly to the public internet by default.

Require appropriate encrypted transport for remote access.

Do not require a public domain.

## 25. Reliability and Recovery

Implement:

- Health checks.
- Process watchdog.
- Broker heartbeat.
- AI provider health monitoring.
- Python worker health monitoring.
- Database health monitoring.
- Desktop session monitoring.
- CPU monitoring.
- RAM monitoring.
- Disk monitoring.
- Log rotation.
- Automatic database backups.
- Backup restoration.
- Graceful shutdown.
- Restart reconciliation.
- Circuit breakers.
- Bounded retries.
- Queue limits.
- Connection recovery.

On restart:

## 1. Load persistent state.
## 2. Verify broker account identity.
## 3. Retrieve actual positions and pending orders.
## 4. Reconcile incomplete execution intents.
## 5. Restore risk counters.
## 6. Verify protective orders.
## 7. Report inconsistencies.
## 8. Resume only when permitted by the current operating policy.

Do not assume that a timed-out order failed.

Never submit duplicate orders during recovery.

## 26. Scheduling and Resource Efficiency

Use event-driven processing instead of continuously calling the AI API.

Suggested scheduling:

- Market data: every available tick or supported polling interval.
- Risk evaluation: on relevant market and account updates.
- Indicator updates: on candle updates and closures.
- AI reasoning: configurable, initially every 5–15 minutes or significant events.
- Visual analysis: on demand or significant events.
- Position evaluation: continuously through deterministic rules.
- Trade evaluation: after position closure.
- Performance evaluation: daily.
- System health: continuously at reasonable intervals.

Implement adaptive scheduling.

Reduce unnecessary AI requests during:

- Closed markets.
- Unchanged market conditions.
- API budget exhaustion.
- Unavailable market data.
- System overload.

Critical risk controls must not depend on AI request latency.

## 27. Project Structure

Use a structure similar to:

heisenberg-autonomos/
├── src/
│   ├── server.ts
│   ├── config/
│   ├── database/
│   ├── plugins/
│   ├── modules/
│   │   ├── agents/
│   │   ├── ai/
│   │   ├── computer-use/
│   │   ├── vision/
│   │   ├── market-data/
│   │   ├── indicators/
│   │   ├── market-structure/
│   │   ├── fundamental/
│   │   ├── sentiment/
│   │   ├── strategy/
│   │   ├── decision/
│   │   ├── execution/
│   │   ├── positions/
│   │   ├── portfolio/
│   │   ├── capital/
│   │   ├── risk/
│   │   ├── memory/
│   │   ├── learning/
│   │   ├── communication/
│   │   ├── notifications/
│   │   ├── backtesting/
│   │   ├── analytics/
│   │   ├── journal/
│   │   ├── scheduler/
│   │   ├── security/
│   │   └── monitoring/
│   ├── providers/
│   │   ├── openai/
│   │   ├── metatrader/
│   │   └── tradersfamily/
│   ├── routes/
│   ├── workers/
│   └── websocket/
├── web/
├── python/
│   ├── mt5_bridge/
│   ├── computer_use/
│   ├── vision/
│   └── requirements.txt
├── strategies/
├── migrations/
├── scripts/
├── tests/
├── docs/
├── data/
├── .github/workflows/
├── .env.example
├── .gitignore
├── package.json
├── package-lock.json
├── tsconfig.json
├── README.md
├── AGENTS.md
├── ARCHITECTURE.md
├── SCOPE.md
├── ROADMAP.md
├── SECURITY.md
├── CHANGELOG.md
└── LICENSE

Adjust the structure when justified, but preserve clear module boundaries.

## 28. Environment Configuration

Provide a documented ".env.example" containing safe defaults.

Example:

NODE_ENV=production
HOST=127.0.0.1
PORT=3000
APP_LANGUAGE=id
APP_TIMEZONE=Asia/Jakarta

DATABASE_PATH=./data/forex.db

OPENAI_API_KEY=
OPENAI_REASONING_MODEL=
OPENAI_VISION_MODEL=
AI_ENABLED=false
AI_DAILY_BUDGET_USD=1
AI_MONTHLY_BUDGET_USD=20

TRADING_MODE=observer
LIVE_TRADING_ENABLED=false
DEFAULT_SYMBOL=EURUSD

MT5_ENABLED=false
MT5_TERMINAL_PATH=
MT5_ACCOUNT_LOGIN=
MT5_SERVER=

PYTHON_ENABLED=true
PYTHON_PATH=

COMPUTER_USE_ENABLED=false
GUI_TRADING_ENABLED=false
SCREENSHOT_RETENTION_HOURS=24

RISK_PER_TRADE_PERCENT=0.5
MAX_DAILY_LOSS_PERCENT=1
MAX_WEEKLY_LOSS_PERCENT=3
MAX_DRAWDOWN_PERCENT=5
MAX_OPEN_POSITIONS=1
MAX_CONSECUTIVE_LOSSES=3
MIN_REWARD_RISK_RATIO=2

LOW_RESOURCE_MODE=true
AUTO_RECOVERY_ENABLED=true

Use OS-backed credential storage for broker passwords and other sensitive credentials where possible.

Validate all configuration values at startup.

Do not silently ignore invalid risk settings.

## 29. Testing Requirements

Implement comprehensive tests for:

- Position sizing.
- Pip and tick calculations.
- Currency conversion.
- Margin validation.
- Stop Loss validation.
- Take Profit validation.
- Daily loss limits.
- Weekly loss limits.
- Drawdown limits.
- Minimum lot rejection.
- Duplicate execution prevention.
- Broker disconnect.
- AI API failure.
- Python worker failure.
- Database failure.
- Desktop session failure.
- Stale screenshot rejection.
- Unauthorized GUI action rejection.
- Prompt injection.
- Restart reconciliation.
- Partial order execution.
- Order timeout.
- Emergency stop.
- Capital review.
- User approval.
- Authentication.
- WebSocket authorization.
- Backtesting correctness.

Use mock providers and deterministic fixtures for automated testing.

Never require a live trading account or paid API calls for standard automated tests.

Clearly distinguish mocked tests from real broker integration tests.

## 30. GitHub and Dependency Management

Prepare the repository for GitHub.

Create:

- GitHub Actions CI.
- Type checking.
- Linting.
- Unit tests.
- Integration tests.
- Build verification.
- Dependency audit.
- Secret scanning configuration where supported.
- Dependabot configuration.
- Issue templates where useful.
- Pull request template.

CI must not execute real trades.

Do not run "npm audit fix --force" automatically.

Review security fixes and breaking changes individually.

Keep "package-lock.json" committed.

Use pinned or appropriately constrained Python dependencies.

Do not commit generated build files, local databases, virtual environments, API keys, or trading credentials.

## 31. Development Phases

Implement in this order:

Phase 1: Core infrastructure, database, configuration, authentication, dashboard, WebSocket, security, persistent memory schema and event/decision journal foundations.

Phase 2: MetaTrader integration, Python bridge, market data, account synchronization, paper trading.

Phase 3: Quantitative analysis, strategy engine, deterministic risk engine, position sizing.

Phase 4: AI reasoning, tool calling, hierarchical memory retrieval and consolidation, historical imports, proactive communication, capital management.

Phase 5: Computer vision, desktop automation, Windows session management, visual verification.

Phase 6: Autonomous demo execution, position management, trailing protection, emergency controls.

Phase 7: Backtesting, analytics, continuous evaluation, counterfactual evaluation, strategy evolution and degradation detection, experimental learning, generated reports.

Phase 8: Reliability, security hardening, Windows deployment, resource optimization, live readiness assessment.

Each phase must produce working, tested functionality.

Do not postpone all implementation until after writing documentation.

Do not claim a phase is complete when it contains only placeholder functions.

## 32. Acceptance Criteria

The initial functional release must demonstrate:

- Successful installation on Windows.
- Successful production build.
- Dashboard accessible without a domain.
- Successful authentication.
- Persistent database.
- Real-time WebSocket communication.
- Successful MetaTrader demo account connection when credentials are configured.
- Real market data retrieval.
- Account balance synchronization.
- Technical indicator calculations.
- Independent risk validation.
- Local paper trading.
- AI reasoning with structured decisions when configured.
- Proactive AI chat.
- Persistent trading memory.
- Actual screenshot capture.
- Controlled desktop automation.
- Demo order execution.
- Verified Stop Loss and Take Profit.
- Position monitoring.
- Automatic demo position closing.
- Risk-based trade rejection.
- Emergency stop.
- Restart recovery.
- Trading journal.
- Performance analytics.
- API cost monitoring.
- System health monitoring.

If external credentials or a Windows desktop are unavailable in the development environment, implement the integration and clearly mark the corresponding acceptance criteria as pending real-environment verification.

Never fabricate successful integration tests.

## 33. Instructions for Codex

Before implementation:

## 1. Inspect the repository and available environment.
## 2. Identify existing files and constraints.
## 3. Create "AGENTS.md", "SCOPE.md", "ARCHITECTURE.md", and "ROADMAP.md".
## 4. Record architectural decisions.
## 5. Establish a phased implementation plan.
## 6. Begin implementation immediately.

During implementation:

- Work incrementally.
- Use strict TypeScript.
- Prefer simple, maintainable solutions.
- Avoid unnecessary abstraction.
- Keep modules independently testable.
- Validate all external inputs.
- Run tests after meaningful changes.
- Fix build and type errors.
- Review security implications.
- Update documentation.
- Maintain a checklist of completed and pending requirements.
- Do not ask for nonessential clarification.
- Make reasonable technical decisions and document them.
- Ask the owner only when a decision requires credentials, financial authorization, or materially changes project scope.

Do not perform real financial transactions during development.

Do not enable live trading.

Do not automatically push changes to GitHub unless explicitly instructed by the owner.

At the end of each implementation session, report:

- Completed features.
- Modified files.
- Architectural decisions.
- Test results.
- Security findings.
- Known limitations.
- Pending external integrations.
- Remaining scope.
- Exact commands to run the application.


## 34. Persistent Intelligence Architecture

Implement a persistent intelligence system that allows the AI agent to accumulate operational experience over its entire lifetime.

The AI must not behave like a stateless chatbot that starts from zero every time an API request is made.

The application must reconstruct relevant operational context from its own database before reasoning and making decisions.

Do not depend on ChatGPT account memory, conversation availability, or an existing ChatGPT session.

SQLite must be the primary source of persistent application memory.

The system must remain capable of retrieving historical knowledge after:

- Application restart.
- Windows reboot.
- VPS migration.
- AI model replacement.
- OpenAI API session expiration.
- Internet interruption.
- Software updates.
- Database backup restoration.

## 35. Hierarchical Memory System

Implement the following memory layers.

Working Memory

Store immediate operational context:

- Current market conditions.
- Current positions.
- Active trading thesis.
- Pending decisions.
- Active tasks.
- Latest indicators.
- Recent screenshots.
- Current conversation context.

Short-Term Memory

Store recent operational experience:

- Recent trades.
- Recent market observations.
- Recent AI decisions.
- Recent user conversations.
- Recent errors.
- Recent strategy evaluations.
- Recent market regime changes.

Long-Term Memory

Store durable knowledge:

- Historical trading experience.
- Validated strategy behavior.
- Recurring mistakes.
- Successful and unsuccessful market patterns.
- User preferences.
- Risk tolerance.
- Capital management history.
- Broker execution characteristics.
- Historical system failures.
- Lessons learned.

Episodic Memory

Store complete historical events with their context, including observations, decisions, actions, and outcomes.

Semantic Memory

Store consolidated knowledge derived from historical evidence.

Procedural Memory

Store validated operational procedures, strategy rules, recovery procedures, and execution policies.

User Memory

Store explicitly provided user preferences, financial constraints, operating preferences, and approved system configurations.

User preferences must never override mandatory risk controls.

## 36. Memory Data Model

Each memory record should contain:

- Unique identifier.
- Memory category.
- Title.
- Content.
- Source.
- Evidence references.
- Creation timestamp.
- Last update timestamp.
- Last retrieval timestamp.
- Related instrument.
- Related strategy.
- Related market regime.
- Related trade identifiers.
- Confidence or evidence quality.
- Validation status.
- Contradiction status.
- Retrieval count.
- Retention policy.
- Version.

Distinguish:

- Observed facts.
- User-provided information.
- AI interpretations.
- Hypotheses.
- Experimentally validated findings.
- Unverified conclusions.
- Outdated findings.

Do not treat AI-generated interpretations as verified facts.

## 37. Automatic Memory Retrieval

Before every meaningful AI decision:

## 1. Retrieve current market data.
## 2. Retrieve account and position state.
## 3. Retrieve applicable risk policies.
## 4. Retrieve relevant historical decisions.
## 5. Retrieve similar historical market conditions.
## 6. Retrieve applicable strategy performance.
## 7. Retrieve previous mistakes.
## 8. Retrieve relevant user preferences.
## 9. Identify contradictory evidence.
## 10. Construct a bounded reasoning context.

Use SQLite FTS5, indexed metadata, time filters, and relevance scoring.

An external vector database must not be required.

Optional embeddings may be implemented only when their operational value justifies additional cost.

Do not send the entire historical database to the AI on every request.

## 38. Automatic Memory Consolidation

Implement scheduled memory consolidation.

Support:

- Post-trade consolidation.
- Daily consolidation.
- Weekly consolidation.
- Monthly consolidation.
- Event-triggered consolidation.

The consolidation process must:

- Summarize relevant experience.
- Identify recurring patterns.
- Identify recurring mistakes.
- Detect contradictions.
- Identify obsolete assumptions.
- Update evidence quality.
- Link conclusions to original records.
- Propose new hypotheses.
- Preserve original trade and decision records.

Never overwrite original historical evidence with an AI-generated summary.

Memory consolidation must respect AI API budgets.

## 39. Complete Decision Journal

Record all meaningful decisions, not only executed trades.

Supported decisions:

- BUY.
- SELL.
- HOLD.
- WAIT.
- CLOSE.
- PARTIAL_CLOSE.
- MODIFY_STOP_LOSS.
- MODIFY_TAKE_PROFIT.
- MOVE_TO_BREAK_EVEN.
- TRAILING_STOP.
- REJECT_TRADE.
- SKIP_OPPORTUNITY.
- PAUSE_TRADING.
- RESUME_TRADING.
- REQUEST_USER_INPUT.
- REQUEST_CAPITAL_REVIEW.
- REQUEST_STRATEGY_REVIEW.

For every decision, record:

- Timestamp.
- Available market data.
- Account state.
- Strategy version.
- AI model.
- Relevant retrieved memories.
- Decision summary.
- Supporting evidence.
- Rejected alternatives.
- Expected outcome.
- Invalidation conditions.
- Risk-engine result.
- Execution result.
- Subsequent evaluation.

Store concise decision rationales, not hidden model chain-of-thought.

## 40. Counterfactual and Missed Opportunity Evaluation

Evaluate decisions that did not result in a trade.

Examples:

- The AI decided to WAIT, but the market subsequently moved significantly.
- The AI rejected a trade because of insufficient risk budget.
- The AI closed a profitable position before the original Take Profit.
- The AI moved Stop Loss to break-even and the position was stopped before the trend resumed.
- The AI maintained a position and surrendered floating profit.
- The AI correctly avoided a losing opportunity.

Implement configurable evaluation horizons.

Evaluate hypothetical outcomes using realistic spread, slippage, commission, and execution assumptions.

Clearly distinguish counterfactual results from actual trading results.

Never classify a decision as incorrect solely because a hypothetical alternative would have earned more profit.

Evaluate decisions using information available at the original decision time.

## 41. Strategy Evolution Engine

The AI must be capable of proposing strategy improvements based on accumulated evidence.

Implement the following lifecycle:

OBSERVE → HYPOTHESIZE → TEST → VALIDATE → PROPOSE → APPROVE → ACTIVATE → MONITOR.

Support:

- Strategy versioning.
- Parameter experiments.
- Indicator experiments.
- Entry-rule experiments.
- Exit-rule experiments.
- Position-management experiments.
- Market regime experiments.
- Shadow trading.
- Champion versus challenger evaluation.
- Walk-forward testing.
- Out-of-sample testing.
- Strategy rollback.

The active strategy is the champion.

New candidate strategies are challengers.

Challengers must be evaluated without placing additional live trades.

Do not activate a new strategy merely because it performed well on historical data.

Require appropriate validation and owner approval before materially changing live execution behavior.

## 42. Strategy Degradation Detection

Continuously monitor whether previously effective strategies are deteriorating.

Evaluate:

- Rolling expectancy.
- Rolling profit factor.
- Rolling win rate.
- Drawdown.
- Consecutive losses.
- Market regime changes.
- Spread changes.
- Slippage changes.
- Execution quality.
- Trading costs.
- AI operating costs.

When degradation is detected:

- Notify the owner.
- Identify supporting evidence.
- Reduce or suspend new exposure according to approved policies.
- Evaluate possible causes.
- Propose controlled experiments.
- Recommend strategy review.

Never increase risk automatically to compensate for poor performance.

## 43. Historical Data and Experience Import

Implement import capabilities for:

- MetaTrader 5 account history.
- Historical orders.
- Historical deals.
- Historical market candles.
- CSV files.
- JSON files.
- Markdown trading journals.
- Manually entered historical observations.
- User-provided ChatGPT conversation exports.
- User-provided screenshots.

Imported information must include source provenance and validation status.

Do not assume that the application has automatic access to the owner's ChatGPT account or previous conversations.

Support duplicate detection and idempotent imports.

Do not silently fabricate missing values.

Separate imported manual trades from AI-executed trades.

## 44. Private manual study

Import locally with provenance, incomplete fields and unverified status. Exclude from automated performance.

## 45. Experimental Learning Program

Implement a configurable experimental evaluation program.

Initial milestone: 100 structured demo trades.

This is a data collection milestone, not an automatic live-trading qualification threshold.

Track:

- Sample size.
- Market regime distribution.
- Strategy distribution.
- Win rate.
- Expectancy.
- Profit factor.
- Drawdown.
- Average reward-to-risk.
- Statistical uncertainty.
- Trading costs.
- AI operating costs.
- Execution quality.

Do not force additional trades to reach the milestone.

The system must prioritize valid opportunities and capital preservation over transaction count.

## 46. Proactive Capital Intelligence

The AI must continuously evaluate whether available capital is compatible with:

- Broker minimum lot size.
- Required Stop Loss distance.
- Approved risk per trade.
- Margin requirements.
- Current exposure.
- Strategy requirements.
- Trading costs.
- Operating costs.

When capital is insufficient, calculate the minimum estimated capital required and explain the calculation.

Provide alternatives:

- Wait for a valid opportunity.
- Reduce exposure.
- Use a smaller contract size where available.
- Continue paper or demo trading.
- Suspend the strategy.
- Request owner review.

Do not pressure the owner to deposit funds.

Do not recommend deposits merely because of recent losses.

Never execute deposits or withdrawals.

All capital-related conversations and owner responses must be retained in persistent memory.

## 47. Automatic Knowledge Documentation

Maintain human-readable documentation derived from the database.

Generate:

- "TRADING_JOURNAL.md"
- "TRADING_EXPERIMENTS.md"
- "STRATEGY_LEARNINGS.md"
- "MEMORY_SUMMARY.md"
- "AI_DECISION_LOG.md"
- "CAPITAL_REVIEW.md"
- "PERFORMANCE_REPORT.md"
- "LESSONS_LEARNED.md"

SQLite remains the source of truth.

Markdown documents are generated views, not independent competing databases.

Store private generated documents under an ignored runtime directory such as "data/reports/".

Do not automatically commit private trading history or financial information to GitHub.

Provide sanitized documentation templates in the repository.

Support manual export and scheduled report generation.

## 48. Memory Backup, Restore, and Portability

Implement:

- Consistent SQLite backups using supported backup mechanisms.
- Scheduled backups.
- Manual backups.
- Encrypted backup options.
- Backup integrity verification.
- Restore verification.
- Database schema migration.
- Memory export.
- Memory import.
- Data retention controls.
- User-controlled memory deletion.
- VPS migration documentation.

A backup must include trading records, decisions, strategy versions, risk counters, memory, conversations, and operational configuration.

Handle credentials separately using secure OS-backed storage.

Never assume encrypted Windows credentials remain decryptable after migration to another machine.

## 49. Independent AI Identity and Continuity

The AI agent must maintain a consistent operational identity through persistent configuration and memory.

It must know:

- Its operational purpose.
- Its authorized capabilities.
- Its prohibited actions.
- Current trading mode.
- Owner-approved constraints.
- Active strategies.
- Previous decisions.
- Relevant historical experience.
- Pending tasks.
- Current financial and operational limitations.

This identity must not depend on a particular OpenAI model.

Model replacement must not erase operational history.

Do not claim consciousness, human-level judgment, guaranteed intelligence, or automatic retraining of the underlying model.

## 50. Additional Dashboard Requirements

Add or extend the following dashboard sections:

- AI Memory.
- AI Knowledge Base.
- Learning Timeline.
- Strategy Evolution.
- Strategy Experiments.
- Missed Opportunities.
- Decision Evaluation.
- Memory Search.
- Memory Provenance.
- Capital Review.
- Backup and Restore.
- Historical Import.

The owner must be able to inspect what historical evidence influenced an AI decision.

Provide controls for correcting inaccurate memory and disabling unvalidated findings.

## 51. Additional Acceptance Criteria

Demonstrate that:

- Memory survives application restart.
- Memory survives Windows reboot.
- Relevant historical experience is retrieved during AI reasoning.
- User preferences persist.
- Risk limits persist.
- AI decisions are recorded even when no trade occurs.
- Historical MT5 transactions can be imported.
- Manual case studies can be imported.
- Duplicate imports are prevented.
- Original evidence remains intact after consolidation.
- Strategy candidates can be evaluated independently.
- Strategy degradation can trigger an alert.
- Capital reviews can be initiated proactively.
- Generated Markdown reports reflect database contents.
- Database backup and restoration preserve operational continuity.
- AI model changes do not erase accumulated experience.
- Missing or unverified historical data is clearly identified.

Implement automated tests for these requirements.

## 52. Implementation Instructions

Inspect the existing repository before making changes.

Treat all 52 sections of this unified specification as mandatory. Update AGENTS.md, SCOPE.md, ARCHITECTURE.md, ROADMAP.md, database schemas, implementation plans, and acceptance criteria accordingly.

Implement the memory schema and persistent event journal early, so every subsequent module can record operational experience.

Do not postpone persistence until the end of development.

Use event-driven architecture, transactional database operations, bounded queues, and resource-efficient background workers.

Maintain compatibility with:

- FastifyJS.
- React.
- Vite.
- Native WebSocket.
- SQLite.
- Drizzle ORM.
- Windows VPS.
- Optional Ubuntu support.
- MetaTrader 5 Python integration.
- OpenAI API.
- Native installation without Docker.
- Operation without a public domain.

Keep the application usable through:

npm install
npm run build
npm start

Add documented commands where appropriate:

npm run memory:export
npm run memory:import
npm run memory:consolidate
npm run journal:export
npm run reports:generate
npm run backup
npm run restore

All import, restore, and destructive operations must have appropriate validation and authorization.

Do not enable live trading during development.

Do not fabricate integration results or trading performance.

Do not automatically push to GitHub.

Update documentation, implement actual functionality, run tests, and report remaining limitations.

Start building the actual application now. Do not respond with only an implementation proposal.

# 53. Autonomous Trading Workspace Preparation and End-to-End Analysis Workflow

Project: Heisenberg Autonomos

This section is a mandatory extension of the existing unified 52-section Master Development Prompt.

## 53.1. Autonomous Environment Inspection

Before performing market analysis, the AI agent must inspect:

- MetaTrader 5 availability.
- Terminal connection status.
- Broker connection status.
- Verified account identity.
- Demo or live account classification.
- Balance, equity, margin, and free margin.
- Existing positions and pending orders.
- Market session.
- Symbol availability.
- Market data freshness.
- Interactive desktop availability.
- Existing chart configuration.

If critical prerequisites are unavailable, block new trading actions and notify the owner.

## 53.2. Automatic Trading Workspace Preparation

Implement an Autonomous Chart Setup Engine.

The system must be capable of preparing its own MetaTrader 5 analysis workspace without requiring the owner to manually configure charts.

Support:

- Opening the configured trading instrument.
- Selecting chart timeframes.
- Selecting candlestick chart mode.
- Inspecting existing indicators.
- Adding missing indicators.
- Correcting incorrect indicator parameters.
- Preventing duplicate indicators.
- Applying approved chart templates.
- Saving chart templates.
- Restoring chart templates.
- Verifying chart configuration after restart.
- Capturing chart screenshots after preparation.

Initial instrument: EURUSD.

Initial analysis timeframes:

- D1.
- H4.
- H1.
- M30.
- M15.
- M5.

Additional timeframes must remain configurable.

## 53.3. Default Indicator Configuration

EMA 20:

- Indicator: Moving Average.
- Period: 20.
- Method: Exponential.
- Applied price: Close.
- Shift: 0.
- Color: Blue (#3B82F6).
- Purpose: Short-term trend analysis.

EMA 50:

- Indicator: Moving Average.
- Period: 50.
- Method: Exponential.
- Applied price: Close.
- Shift: 0.
- Color: Orange (#F59E0B).
- Purpose: Medium-term trend analysis.

RSI 14:

- Indicator: Relative Strength Index.
- Period: 14.
- Applied price: Close.
- Oversold level: 30.
- Overbought level: 70.
- Purpose: Momentum analysis.

ATR 14:

- Indicator: Average True Range.
- Period: 14.
- Purpose: Volatility analysis and risk-aware stop placement.

All indicator parameters must be configurable and versioned.

These initial parameters are experimental and must not be treated as a validated profitable strategy.

## 53.4. Chart Automation Implementation

Use the most reliable supported mechanism available:

1. Approved MetaTrader chart templates.
2. Optional dedicated MQL5 chart-management bridge.
3. Windows UI Automation.
4. Controlled visual desktop automation.

The official MetaTrader5 Python package remains the primary market data and trading execution adapter.

Do not assume that the Python package exposes native chart-indicator configuration functions.

If MQL5 is required, implement a narrowly scoped chart-management component with no independent trading authority.

Do not bypass the independent Risk Engine.

All chart automation must be idempotent, auditable, and verifiable.

## 53.5. Dual Analysis Pipeline

Implement two complementary analysis pipelines.

### Numerical Analysis

Retrieve actual broker market data and calculate:

- EMA 20.
- EMA 50.
- RSI 14.
- ATR 14.
- Support and resistance.
- Market structure.
- Trend strength.
- Momentum.
- Volatility.
- Spread.
- Candlestick patterns.

### Visual Analysis

Capture or generate charts and allow the AI to inspect:

- Candlestick formations.
- Indicator alignment.
- Trend structure.
- Breakouts.
- Pullbacks.
- Rejections.
- Support and resistance.
- Visual anomalies.

Numerical broker data is authoritative for prices, calculations, and execution.

Visual analysis provides complementary contextual evidence.

When numerical and visual evidence conflict, investigate the discrepancy before execution.

Never execute a trade using an unverified screenshot-derived price.

## 53.6. Multi-Timeframe Analysis

Use configurable timeframe roles.

Initial experimental configuration:

- D1: Primary market direction.
- H4: Dominant trend and major market structure.
- H1: Trading setup analysis.
- M30: Intermediate confirmation.
- M15: Entry timing.
- M5: Optional execution refinement.

Evaluate:

- Trend alignment.
- Trend disagreement.
- EMA alignment.
- Momentum.
- Volatility.
- Support and resistance.
- Market regime.
- Entry timing.
- Risk of pullback.
- Risk of entering an exhausted trend.

Do not require every timeframe to agree unless the active strategy explicitly requires it.

## 53.7. Human-Readable AI Analysis Report

Generate an analysis report after each meaningful analysis cycle.

Include:

- Instrument.
- Analysis timestamp.
- Market data source.
- Current bid and ask.
- Spread.
- Timeframe.
- EMA 20 value.
- EMA 50 value.
- RSI 14 value.
- ATR 14 value.
- Distance between price and moving averages.
- Market structure.
- Support levels.
- Resistance levels.
- Trend direction.
- Momentum condition.
- Volatility condition.
- Relevant historical experience.
- Supporting evidence.
- Contradictory evidence.
- Market outlook.
- Proposed action.
- Invalidation conditions.
- Next evaluation trigger.

Provide both structured JSON and a human-readable Indonesian report.

Display the report in the AI Chat, Market Analysis, and AI Activity dashboard sections.

Generate charts using actual market data.

Clearly label illustrative, historical, simulated, and real-time charts.

## 53.8. Autonomous Trading Plan

Before any proposed trade, generate a structured Trading Plan containing:

- Instrument.
- BUY, SELL, HOLD, or WAIT.
- Entry conditions.
- Proposed entry price.
- Stop Loss.
- Take Profit.
- Stop Loss distance in pips.
- Take Profit distance in pips.
- Proposed position size.
- Estimated monetary risk.
- Estimated monetary reward.
- Estimated transaction costs.
- Reward-to-risk ratio.
- Required margin.
- Available risk budget.
- Strategy version.
- Entry thesis.
- Invalidation conditions.
- Position management plan.
- Relevant historical evidence.

Stop Loss must be derived from the strategy, market structure, volatility, and invalidation conditions.

Take Profit must consider market structure, realistic target distance, transaction costs, and the approved minimum reward-to-risk ratio.

Position size must be calculated using actual broker specifications and the independent Risk Engine.

Do not use arbitrary fixed pip distances as the only basis for Stop Loss or Take Profit.

## 53.9. Execution and Verification

Submit the Trading Plan to the independent Risk Engine.

The AI must not execute orders directly without validated execution authorization.

When approved:

- Refresh market data.
- Revalidate spread and entry conditions.
- Revalidate account identity and available risk budget.
- Generate a single-use execution intent.
- Execute through the approved broker adapter.
- Verify actual execution price and volume.
- Verify Stop Loss and Take Profit.
- Record the execution result.
- Start position monitoring.

If the plan is no longer valid, cancel the execution intent and reassess.

If protective orders are missing, block further entries and initiate the approved emergency protection procedure.

## 53.10. Continuous Position Monitoring

After execution, monitor:

- Current price.
- Floating profit or loss.
- Current risk.
- Peak floating profit.
- MFE and MAE.
- Remaining distance to Stop Loss.
- Remaining distance to Take Profit.
- Trend changes.
- Momentum changes.
- Volatility changes.
- Entry thesis validity.

Evaluate:

- HOLD.
- CLOSE.
- PARTIAL_CLOSE.
- MOVE_TO_BREAK_EVEN.
- TRAILING_STOP.
- MODIFY_TAKE_PROFIT.

All modifications must comply with the approved strategy and independent risk policies.

Never widen Stop Loss.

Do not modify a position merely because the AI has completed another analysis cycle.

## 53.11. Post-Trade Evaluation

After position closure:

- Retrieve broker-confirmed deal history.
- Verify actual exit reason.
- Calculate realized net profit or loss.
- Evaluate original market analysis.
- Evaluate entry timing.
- Evaluate Stop Loss placement.
- Evaluate Take Profit placement.
- Evaluate position management.
- Evaluate execution quality.
- Compare expected and actual outcomes.
- Record lessons learned.
- Consolidate relevant persistent memories.
- Generate a post-trade report.

Evaluate losing trades and winning trades equally.

Do not automatically re-enter the market after Take Profit or Stop Loss.

## 53.12. Mandatory Autonomous Workflow

Implement the following workflow as an explicit, persistent state machine:

INSPECT_ENVIRONMENT
→ PREPARE_WORKSPACE
→ VERIFY_CHART_CONFIGURATION
→ COLLECT_MARKET_DATA
→ CALCULATE_INDICATORS
→ CAPTURE_AND_ANALYZE_CHARTS
→ ANALYZE_MULTIPLE_TIMEFRAMES
→ RETRIEVE_HISTORICAL_MEMORY
→ GENERATE_MARKET_ANALYSIS
→ GENERATE_TRADING_PLAN
→ VALIDATE_RISK
→ EXECUTE_OR_WAIT
→ VERIFY_EXECUTION
→ MONITOR_POSITION
→ EVALUATE_OUTCOME
→ CONSOLIDATE_MEMORY
→ SCHEDULE_NEXT_OBSERVATION.

Support safe transitions, cancellation, timeout handling, retry policies, and restart recovery.

HOLD, WAIT, and REJECT_TRADE must be valid outcomes.

A completed analysis cycle must not require a trade.

## 53.13. Additional Dashboard Requirements

Add:

- Trading Workspace Status.
- Automatic Chart Setup.
- Indicator Configuration.
- Multi-Timeframe Analysis.
- AI Market Analysis.
- Visual Chart Analysis.
- Trading Plan Preview.
- Risk Validation Result.
- Active Position Management.
- Post-Trade Evaluation.

Show the owner exactly what the AI observed, what evidence it used, what action it proposed, and whether the Risk Engine approved it.

## 53.14. Acceptance Criteria

Demonstrate that the system can:

- Detect an unconfigured trading workspace.
- Prepare the required charts.
- Configure EMA 20, EMA 50, RSI 14, and ATR 14.
- Prevent duplicate indicators.
- Verify indicator parameters.
- Restore chart configuration.
- Calculate indicator values from actual market data.
- Analyze multiple timeframes.
- Generate human-readable market conclusions.
- Retrieve relevant historical experience.
- Generate a complete trading plan.
- Calculate Stop Loss, Take Profit, position size, and reward-to-risk.
- Reject invalid trading plans.
- Execute approved demo orders.
- Verify protective orders.
- Monitor positions.
- Evaluate closed trades.
- Preserve operational experience across restarts.

Add automated tests and real-environment verification procedures.

Update AGENTS.md, SCOPE.md, ARCHITECTURE.md, ROADMAP.md, and the implementation checklist.

Preserve all existing requirements from Sections 1–52.

Do not enable live trading.

Do not automatically push to GitHub.

Implement actual functionality, not placeholder interfaces.

# 54. Mermaid

Mermaid supplies local numerical research and shadow assessment within the authenticated owner dashboard. Preserve Sections 1–53, execution restrictions, private evidence boundaries and owner-only Git control. External inference, chat and vision require independent opt-ins. Deterministic analysis remains available during ML outages.

Research starts with completed EURUSD H1 bars. Validate lineage, timestamps, multi-frame availability and cost units. Compare fixed rules and local classifiers through purged chronological windows and a frozen holdout. Require separate evidence for strategy exits. Preserve uncertainty and mark unavailable results.

Store model versions, decisions and outcomes locally. Separate simulated, archived, imported and observed data. Require explicit approval for shadow promotion or rollback. Automation may collect evidence and train challengers. No Mermaid operation can change risk limits or submit an order. Owner amendment 2026-12-19 (demo only): the owner may select a signal source on Trading → Autonomous Trading (A trend strategy, B trend confirmed by Mermaid, C Mermaid direction). B and C require a manually promoted, intact, trade-scored model whose majority decision has profit factor above 1 and beats a random side in walk-forward and holdout. The runtime reads the approved prediction; Mermaid still has no order path, and every risk, cost, pinning, exposure and revalidation rule applies. Live trading stays excluded and Mermaid keeps learning in shadow whatever is selected. Maintain authenticated controls, diagnostics, restart recovery and regression evidence.

# 55. Automatic Historical Data Acquisition and Real Market Learning

Extend the authenticated Mermaid Data & Indikator workspace with demo-pinned, read-only EURUSD acquisition. Support bounded pages, dates, availability checks, automatic and manual synchronization, missing interval replay, persisted pause/resume/cancel and recovery. Default closed-bar targets are D1 500, H4 1250, H1 4000, M30 8000, M15 16000 and M5 48000. Preserve observed timestamps and original research data.

Display per-frame progress, overlapping coverage after warm-up, validation losses, readiness, current failures, recovery and historical notifications. Require at least 600 H1, 350 synchronized eligible decisions and two target classes. Keep chronological evaluation, frozen holdout, seven strategies, candidate artifacts and manual shadow approval. No synthetic fallback or trading authority. Verify on desktop and mobile with isolated fixtures.

# 55.1. UI/UX Redesign & Simplification

Preserve prior functionality under Dashboard, Trading, Mermaid Logic, Laporan and Pengaturan. Provide collapsible desktop navigation, mobile bottom navigation, persistent simple and advanced views, Indonesian and English, guided readiness, recommended actions, notifications and global pause and emergency controls.

Distinguish account, risk, market and multi-frame evidence from simulation and shadow research. Retain acquisition, training, evaluation, model comparison, manual approval, memory, reports, decision journal, backtesting, configuration and diagnostics. Explain failures, distinguish unavailable values from zero and disclose technical evidence on demand. Verify the six viewport sizes in docs/UI_UX.md without interacting with owner data or external services.

# 56. Real Market Learning, Strategy Optimization & Validation

The complete owner-held SECTION_56.md is authoritative and remains private. This increment covers M1 calculation audit, M2 read-only broker evidence and estimated costs, and M3 observed Benchmark B reference replay only. Preserve prior scope, observer mode, manual shadow approval and independent risk checks. Later research requires separate authorization.

## Section 55.2 · Notification reliability and internationalization

Preserve the event journal and correlate operational incidents by module, kind and reason. Require positive recovery evidence, separate acknowledgement from protection and distinguish the browser stream from MT5 connectivity. Present localized Indonesian and English notifications, reliability measurements and corrective actions through the five existing destinations. This corrective increment follows the existing Section 56 M1–M3 work and leaves its research methodology intact.

## Section 56 M3.1 · Automatic broker cost discovery and configuration

Extend M3 with authenticated bilingual dashboard settings, pinned read-only discovery, scoped spread monitoring, optional aggregate demo history, explicit missing-data assumptions, simulation volume, scenario comparisons and versioned restoration. Preserve existing evidence, risk policy, observer and shadow restrictions. The complete private Section 56 specification remains authoritative. M4 and subsequent milestones are separate.

## 56 M3.2 and Sections 57–59

Recover verified clock and history checkpoints, separate live quotes from sampled spread statistics, orchestrate closed-bar decisions, and support authenticated paper and explicitly authorized pinned demo lifecycles with protected positions and durable reconciliation. Retain independent risk limits, Observer startup and Mermaid Shadow. Defer 56 M4–M10 and Section 60. See [operating boundaries](docs/AUTONOMOUS_TRADING.md).
