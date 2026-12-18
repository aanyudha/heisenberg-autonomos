# Heisenberg Autonomos operations

## Local trust boundary

Use a dedicated Windows user with sole access to the checkout and data directory. Keep the repository outside shared or synced directories. Anyone who can read the initial setup token or write the SQLite database can become the owner. Protect the volume with OS encryption. Git ignore rules do not enforce Windows access controls.

The backend accepts only 127.0.0.1 with its configured port. HTTP is for local loopback use only. Remote access and Tailscale termination require a reviewed TLS and origin configuration that this build does not support. Never forward the port. Owner setup rotates data/setup.token on each unconfigured start. Enter the file contents in the local dashboard and choose a unique password of 14 or more characters. The token is removed after setup. Restart invalidates sessions. Running npm run owner:reset-password also invalidates every existing session immediately; see the README for owner password recovery.

## Configuration

Copy .env.example to .env if changing defaults. Restart after edits. Risk settings may be tightened within the implemented bounds. Unsupported live and GUI execution requests fail startup. Treat environment variables and all files under data as private. Do not store secrets in memories, prompts or journal imports.

For Windows Python setup, use a 64-bit interpreter on PATH or set PYTHON_PATH to its executable before npm run setup. Setup reuses .venv. The backend runs independently of Python in observer mode. MT5 and Windows automation require an interactive Windows desktop and installed terminal. Log into a dedicated USD demo through the official terminal. Leave execution disabled for verification. Set MT5_ENABLED, expected MT5_ACCOUNT_LOGIN and exact MT5_SERVER. Optionally specify MT5_TERMINAL_PATH. The worker selects the configured EURUSD symbol in Market Watch and fetches closed bars for each role. A suffix is allowed. Account metadata must match. Dashboard prices may show a cached timestamp after disconnect. New entries require a fresh feed.

Start Paper Trading from Dashboard with verified demo quotes. The runtime starts in Observer. It keeps a separate USD 10,000 simulated starting balance. Experiments can instead run offline with npm run backtest. This generates a deterministic synthetic path. For a local normalized snapshot, place a JSON object conforming to Quote in src/engine.ts under data/imports and run npm run backtest -- sample.json. Use 88 to 500 ascending M5 bars of UTC milliseconds, open, high, low and close. Supply measured tick, value, margin, volume limits, spread quotes, stops distance and timestamp. Never infer missing broker fields. Replay uses one supplied spread and cost model across the sample. It uses completed signals at the next bar open and resolves ambiguous protective exits stop first. The final open position is excluded from realized statistics. The chronological split has a 60-bar warm-up. It is a single holdout with no automatic activation.

Demo order transport is experimental and unverified. Its gates include pinned demo metadata, TRADING_MODE=demo, MT5_CHARTS=true, DEMO_EXECUTION=true, a five-minute one-entry dashboard authorization and a successful broker preflight. Keep it disabled until supervised testing. Entries require fill-or-kill and fixed initial protection. See [authorization](DEMO_EXECUTION.md), [management](POSITION_MANAGEMENT.md) and [recovery](RECOVERY.md). After any submission, reconciliation checks position identity, price tolerance, volume and protection. A rejected, ambiguous, partial or immediately closed order may remain locked. Review broker history independently. Never clear the lock by deleting state or replaying an intent. No live adapter or cash movement exists.

Pause stops new entries. Emergency stop disarms, cancels in-flight reasoning and stops the worker. It cannot recall a submitted request, cancel broker orders or flatten broker exposure. Use the broker terminal for external risk management. Reset returns to paused. A separate resume is required. Reboot never arms demo execution.

## AI and desktop

Mermaid is the default local engine. Read [Mermaid operations](MERMAID.md). OpenAI is optional. It requires AI_ENABLED=true, AI_PROVIDER=openai and OPENAI_ENABLED=true together. Chat also requires AI_CHAT_ENABLED=true. Review privacy and spend limits before opting in. Supply OPENAI_API_KEY in the environment or use scripts/key.ps1 as the Windows service user. The latter stores a DPAPI protected string under data. Do not migrate that key file to another user. Reprovision on the destination. Up to three active memories each from chat, preferences and semantic summaries may be transmitted with recent decisions, market and simulated account context. Manual imports and desktop captures are excluded from model context. Native chart screenshots can be transmitted when OpenAI is explicitly authorized, MT5_CHARTS is true and OPENAI_VISION_MODEL is configured. Read [workspace privacy and setup](WORKSPACE.md) before enabling those options. The model has no execution tools. AI_MAX_USD_PER_CALL is an owner-provided reservation estimate. Daily and monthly UTC reservation budgets do not guarantee a provider billing ceiling. Verify pricing and usage independently.

Desktop capture and focus require COMPUTER_USE_ENABLED, an active demo connection, the expected terminal executable and a usable desktop. Capture shows a cropped region that can still contain sensitive material. Keep other windows away. Screens are returned only to the local session. Capture and focus are unverified with an actual terminal. Session 0 has no interactive user desktop. Locking, logging out or disconnecting RDP may make the display unusable. Never disable the Windows lock screen. The optional scripts/startup.ps1 installs a limited interactive task at user logon with three restart attempts. It has not been registered by this session. Test login, restart and task removal on a staging machine. No autonomous recovery before logon is claimed.

## Private maintenance

Run commands from the trusted checkout under the owner OS account. CLI authorization relies on that account. Imports take a plain filename from data/imports, up to 500 KB. Text, CSV and Markdown are preserved as evidence. JSON arrays import by record. To reimport exported memories place memory.json in that folder. Restored records remain unverified manual evidence. Use a full backup for fidelity.

```powershell
npm run memory:import -- sample.md --confirm
npm run memory:consolidate
npm run memory:export
npm run journal:export
npm run reports:generate
npm run backup
```

Reports contain recent windows of up to 500 events per topic or 20 active memories. They are private snapshots. Disabling a memory removes it from retrieval. Deleting a memory does not erase independent journal evidence, exports, backups or existing reports. Rotate private artifacts under owner supervision. Daily maintenance runs at the first available polling cycle of a UTC day.

Backups are plaintext by default. Supply HA_BACKUP_PASSWORD through a secure environment source before starting or running backup to encrypt new backups with AES-256-GCM and scrypt. Use at least 16 characters. Temporary plaintext and the active database still require OS protection. Keep the passphrase separately. Large encrypted backups require memory proportional to file size.

For migration, stop the backend, transfer a trusted verified backup securely into data/backups on the destination, install the same application version and recreate environment settings. Keep MT5 and AI off. Supply the original backup password if applicable. Run npm run restore -- 123456789.db --confirm using the actual numeric filename, including .enc when present. This verifies integrity, backs up an existing destination and replaces the database. Only restore trusted local backups. Verify owner access, risk counters, journal and broker history before reconnecting. Backups include the owner hash and database state. They exclude environment settings, source import files and OS credentials. Never restore an old snapshot to bypass a trading lock.

## Observed research replay

Keep the pinned demo in Observer with Shadow and manual promotion. A fresh verified observation populates broker properties. Check its date and the private [cost configuration](BROKER_COSTS.md). Validate, then Compare. Back up the profile database, frozen datasets, model directory and costs.json together. If integrity fails restore only known-good originals. Never edit an old model or report to supply missing fields.
