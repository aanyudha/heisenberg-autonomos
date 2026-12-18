# Heisenberg Autonomos

## Section 54 local intelligence

Fastify owns local scheduling through the Mermaid service. The existing session, loopback origin checks, CSRF boundary, rate limits and WebSocket invalidations cover all controls. The runtime passes a checked numerical snapshot after Section 53 review. No return channel connects a prediction to the execution engine.

The provider registry separates deterministic calculations, local ML and optional OpenAI capabilities. Global enablement alone cannot authorize a paid request. One short-lived isolated Python worker receives a bounded request and a minimal environment. It emits heartbeats, progress and a validated JSON result. The service binds the artifact digest, workspace and feature schema to the local registry. No pickled estimator is loaded.

The additive mermaid_jobs, mermaid_models and mermaid_predictions tables share SQLite WAL. Source-specific state holds version references, approval, scheduler checkpoints and counts. Recorded outcomes use a conditional update by source and target opening. Files precede publication of their database references. An interrupted job may leave unreferenced private files. See docs/MERMAID.md for recovery and data boundaries.
ADR 1. One loopback Fastify process serves static Vite output, authenticated JSON and WebSocket invalidations. SQLite WAL transactions serialize journal and state changes.
ADR 2. Python runs out of process for Windows integrations. Fail closed on unavailable evidence. Keep deterministic execution policy independent of model latency.
ADR 3. Separate paper state, broker snapshots and imported evidence. Preserve provenance. Owner controls remain local.

## State and risk

The SQLite database uses schema version 1. Store owns SQL migrations, indexed memory and Drizzle journal operations. Runtime consumes serial worker results, applies deterministic paper rules and commits account and decision changes together. Events are the evidence source for generated reports. The scheduler persists daily maintenance progress. One backend instance per database is supported. Do not run concurrent backends.

The UTC day and Monday-based week start with the last observed equity at rollover. Remaining loss capacity equals current marked equity minus the period baseline times one minus the loss fraction. Drawdown uses peak observed equity and the same calculation. Entry loss capacity is the minimum of those three capacities and the per-trade equity fraction. Floating losses reduce available equity. Risk counters survive ordinary restart. Transactions outside this system, deposits and withdrawals are not adjusted yet. Suspend operation for any external cash flow and review baselines. Do not use this build for real capital.

The experimental EURUSD cost assumption is USD 7 per round-trip lot plus two ticks, with quoted bid and ask. The spread ceiling is 0.00025. The model limits exposure to one lot and one position, requires twice the estimated margin, and floors quantity to the volume step. It uses a one-hour cooldown after losses. Weekend filtering is only an approximation. Tick gaps, execution failures, financing and unobserved moves can invalidate simulated outcomes.

## Execution and trust

The model receives bounded advisory context and has no tool authority. A separate deterministic adapter requires an expiring demo authorization. It records an intent before calling the Python worker. The worker checks account type and identity again before submission. Entries are never retried after ambiguous transport failure. Position metadata or linked closing deals are required for reconciliation. See the [MT5 order interface](https://www.mql5.com/en/docs/python_metatrader5/mt5ordersend_py) and [structured output interface](https://developers.openai.com/api/docs/guides/structured-outputs).

## Section 53 workspace and decision cycle

The immutable workspace.json version is bound to the symbol and hashed. SQLite state stores approved and active templates, the latest workflow checkpoint, per-frame evidence, a plan, current monitors and the last post-trade report. Historical analysis, decisions, setup, risk and execution events share the append-only journal. The existing key-value schema supports these records without a destructive database migration.

The Python worker verifies a dedicated USD demo and collects completed OHLC bars. The optional terminal-local manager reads only bounded configuration requests through fixed filenames and creates marked charts. Its indicator buffers and timestamps provide independent checks against TypeScript calculations. The numerical broker feed remains authoritative. The dashboard renders candlesticks directly. Optional image analysis can veto a plan but cannot authorize it.

Cycle enforces the 17 ordered stages in Section 53. A cancellation, exception or timeout prevents advancement. Polling uses capped backoff and always restarts with inspection. Interrupted work is logged. Outstanding intents and managed position records survive restart. A new cycle never replays an old submission. A second snapshot and independent review precede the durable demo intent. A definitive preflight refusal is distinguished from any failure after submission may have started. Pending intents remain locked until a matching position is observed.

Paper and demo results remain separate. Demo monitoring proposes management actions while retaining the fixed broker protection policy. Paper management can tighten protection and exit. Closure triggers outcome memory, evaluation and an entry pause. Observed excursions are sampled. See docs/WORKSPACE.md for operational boundaries.

## Section 55

A separate Bridge child handles rates only for the History service. The observer supplies its measured clock to avoid colliding with the single native workspace mailbox. The Python boundary checks the pinned demo before and after the bounded query. UTC half-open windows map to broker wall milliseconds. Raw (tf, raw) keys deduplicate repeated reads. A session projection is retained alongside the bars in the private WAL history.db. It cannot establish historical DST. Historical evidence never establishes operational freshness.

The main Store persists ml:history and the pending validation flag. Page transactions precede cursor checkpoints so interrupted writes can be replayed. On restart counts come from SQLite and unfinished work is paused. Range and repair scans walk backwards. Repair replays existing coverage rather than creating interpolated bars. The read-only worker uses a consistent SQLite transaction, limits recent rows per timeframe and prioritizes previously observed evidence. H1 joins use only completed bars. Successful acquisition queues observed validation through the existing single ML worker. Automatic training obeys resource checks and cooldown. Only the existing authenticated confirmation flow can promote.

The password CLI validates local OS ownership, takes an exclusive SQLite lock without migration and verifies a backup before an atomic owner, session generation and security audit update. There is no HTTP recovery route.

## Section 55.1

web/main.tsx mounts App. The session, refresh stream, actions and memory query live in App. Layout validates hash routes against its navigation list. Page components share formatting, diagnostics and disclosure controls. Existing Workspace, MermaidPanel and HistoryPanel retain the underlying analysis and learning workflows.

Authenticated GET /api/config accepts lang=en for English. It constructs read-only rows from selected settings and the approved template. Login and server pins remain concealed. GET /api/reports reads SQLite events by timestamp and channel. Paper closes and demo-close receipts are distinct. Unattributed legacy fields remain unknown. The state endpoint aggregates paper closes since local midnight and Monday separately from the limited activity feed. The browser renders CSV locally and guards text against spreadsheet formulas.

No route bypasses session validation or the action gates. Browser preferences contain only language, display mode, guide dismissal and sidebar state. Stream loss invalidates the displayed broker connection. Server authorization remains authoritative.

## Section 56 M1–M3

A verified observer cycle sends allowlisted numeric symbol and quote evidence to Mermaid.observe. The authenticated bridge retains the pinned demo and USD checks. Account identifiers stay out of the isolated ML interpreter. Existing SQLite WAL state stores a bounded sample ring per pin and workspace. Acquisition still writes only native OHLC and projection evidence to history.db.

The worker keeps the observed A feature schema and price digest unchanged. It reads the private cost file and normalizes a separate v1 contract for B. Training and Compare verify the frozen data digest and use exported predictors to replay the original holdout. The supervisor checks model and dataset bindings, applies engine.size to ephemeral simulation paths and inserts immutable ml:b:<digest> evaluations in state. ml:b:latest:<model> selects evidence for the authenticated comparison response. The original mermaid_models row and artifacts stay intact. No schema migration. See BROKER_COSTS.md and STRATEGY_VALIDATION.md.

## Section 55.2 · Incident lifecycle

The existing SQLite state table holds the incidents:v1 projection. All open incidents and the latest 100 closed incidents survive process restarts. The original event log remains intact. Failure, alert and recovery events share an incident ID. A retry is RECOVERING until evidence arrives. One failed poll can update several independent causes but counts once in connection statistics. Repeated checks update last occurrence and count. The single failure key remains a compatibility view, never the correlation key.

Runtime recovery requires a completed inspected cycle. History operations are scoped by mode, learning jobs by dataset source and action, and chart conflicts by frame. Maintenance and emergency reset have separate evidence. An acknowledgement changes only read metadata. Recovery is a new unread transition. Downtime measures the interval between the first failed poll and a verified successful cycle, without summing overlaps. A service restart invalidates the open interval. Missing measurements remain unavailable. The daily counter uses the server local date.

The notification center joins this projection with recent journal activity. Legacy failures are historical unless backed by the current failure state. Matching prior alert text is suppressed only for adjacent rows within one second. A matching recovery identifies a resolved legacy episode. The original records are never edited. Browser stream failures are scoped to sessionStorage for the current tab. A new socket message plus a successful authenticated state read verifies recovery. Language changes do not restart the socket.

src/messages.ts defines stable message codes, safe legacy templates and bilingual text. web/utils.ts formats statuses, dates, numbers and generated analysis from structured evidence. Owner notes, imported evidence and technical JSON remain in their original form.

## Section 56 M3.1

The runtime passes clock-verified demo snapshots to the cost observer independently of training. The bridge rechecks pins around optional bounded history reads and exports aggregate commission and matched slippage only. GET and POST /api/costs use the existing private session and origin checks. The SQLite cost_quotes primary key separates timestamped samples by hashed workspace, account pin, server and symbol. cost_config stores immutable per-context revisions. An immediate transaction checks the expected revision, appends a save or restoration and records the audit event. A valid legacy file supplies initial values until the first save.

The same resolver serves the readiness panels and captures the effective prices, sources and assumptions in the observed worker request. Python validates normalized values and replays a frozen candidate. The selected scenario retains all four exit alternatives and the independent sequential gate. Additional Hold comparisons cannot trigger model promotion. See [cost evidence](docs/BROKER_COSTS.md).

## Autonomous execution

Runtime keeps deployment capability separate from the operating selection. Cycle and review produce a cost-bound plan. lifecycle.ts checks and journals transitions in the existing Store. The durable checkpoint is per mode, source and closed H1. Demo persists a unique intent under an immediate SQLite transaction before IPC. Authorization and management expiry live only in memory. Python rechecks the pinned classification before every write. Reconciliation links exact owned exposure or complete deal evidence to the original decision. Technical outcomes bypass strategy aggregation and model memory. Read [recovery](docs/RECOVERY.md) for worker and history behavior.

## MT5 observation and recovery

HAObserver answers a nonce in the terminal mailbox. Python checks broker time against GMT and TimeCurrent, validates chart evidence for the configured roles, reads closed bars and samples the tick. It can request another nonce and tick after a slow read. An identical PNG digest permits reuse of structural validation only. Every observation still requires the current mailbox reply and the applicable chart checks. The persistent Python worker returns a request ID and completion time for successes and errors. Recoverable evidence errors preserve the pipe. Broken IPC, mismatched replies and timeouts invalidate it.

The Node runtime owns one operational poll. It schedules from monotonic elapsed time with 1.5 s normal and 2.5 s low-resource start targets, a 400 ms minimum gap and a 200 ms retry for a busy bridge. A long observation gap requires revalidation. The incoming quote has its own 10 s limit, independent of the previous tick's age. No change to the 12 s heartbeat, clock normalization, six-frame alignment, identity, position or execution checks. Emergency stop invalidates in-flight work. A transient failure keeps Paper selected and revokes demo authority. Process startup remains Observer.

The review writes share a SQLite transaction. History uses its separate worker and yields before page reads and inserts during a poll or within 250 ms of its deadline. Shadow observation and maintenance are scheduled after the next timer is set. Synchronous work can still delay the event loop. Maintenance failure has its own incident source. The dashboard gets the latest result via authenticated state refreshes, ignores superseded responses and ages the evidence locally. Broker and terminal indications can each be unknown. Neither supplies trading permission.

The local feed_samples table contains bounded, non-authoritative timing and cause records. A batch trim every 64 inserts keeps 4096 to 4159 rows after initial fill. No positions, account IDs, prices, credentials or raw errors are required. The read-only [monitor](docs/RECOVERY.md) uses increasing row IDs so old incidents and wall-clock jumps do not inflate the sample count.
