# Heisenberg Autonomos
Think, Analyze, Execute, Protect, Learn.

Local development build. Observer mode starts without a broker, AI key or domain. It does not place live trades. Read [operations](docs/OPERATIONS.md), [acceptance evidence](docs/ACCEPTANCE.md), [scope](SCOPE.md), [roadmap](ROADMAP.md) and [security](SECURITY.md) before use.

## Quick start on Windows

Use Node 24 LTS (24.6 or later in that line) with npm. The optional Windows worker requires 64-bit Python. Run from the checkout.

```powershell
npm ci
npm run setup
npm run doctor
npm run build
npm start
```

Open http://127.0.0.1:3000 in the same Windows session. Use data/setup.token to create the owner password. Read the file privately while the backend is running. The dashboard defaults to Indonesian. Select EN for English navigation. Choose Eksperimen and Simulasi sintetis to try the offline strategy comparison. Empty price and broker panels are expected until configured.

npm install is also supported. npm run dev builds both applications and watches the compiled server. Rebuild after source changes. Run npm run lint, npm run typecheck, npm test, npm run audit, npx playwright install chromium and npm run test:e2e for verification. An existing browser binary can be selected with CHROMIUM_PATH. Browser tests require the production build. CI and local tests use separate synthetic databases and do not require a paid account.

The MIT-licensed repository contains public source and templates. All account history, private imports, SQLite files, backups and generated reports belong under ignored data/. No connector may move funds.

## Owner password recovery

If the owner password is forgotten, run from the checkout as the trusted Windows database owner. Stop the backend with Ctrl+C first and wait for it to exit. For a database owned by the Administrators group use an elevated owner terminal. In PowerShell run

```powershell
Set-Location E:\heisenberg-autonomos
npm run owner:reset-password
```

The command requires an exclusive database lock and verifies a new backup under ignored data/backups before writing. Protect this directory with your OS account. Backups use HA_BACKUP_PASSWORD when configured and otherwise contain private plaintext. Never pass passwords on the command line or via pipes. Enter the new password and confirm it. Input is hidden in the terminal. The password must be 14 to 160 characters and both entries must match. The command updates only the existing owner account in data/forex.db, invalidates every existing session through the persisted auth epoch, and records an audit event that never contains the password, salt or hash. Restart with npm start and sign in again with the new password. No other database records, configuration, trading history or models are changed. The actual reset must be performed interactively by the owner.

## Section 53 workspace

Open **Analisis pasar → Contoh sintetis** to explore the six-timeframe dashboard without connecting a broker. See [workspace setup and verification](docs/WORKSPACE.md) for chart configuration, demo-only restrictions and the optional native chart manager.

## Section 54 · Mermaid

Open **Beranda → Mermaid → Data & Indikator**. Choose **Sintetis · simulasi** for a local demonstration. Validate the dataset, train under **Pelatihan**, then compare under **Perbandingan**. Approval in **Riwayat Model** is limited to shadow evaluation. Use **Prediksi & Evaluasi** for simulated H1 steps. The default observed profile starts untrained. See [setup, data formats and controls](docs/MERMAID.md).

## Section 56 M1–M3

In Mermaid Logic validate observed data, review the H1 audit and [broker evidence](docs/BROKER_COSTS.md), then run Compare on the latest candidate. [Reference replay](docs/STRATEGY_VALIDATION.md) is hypothetical. Existing data and candidate artifacts can be reused. No order or promotion is involved.

## Autonomous operation

Start in Observer. See the [paper walkthrough](docs/AUTONOMOUS_TRADING.md), [demo checklist](docs/DEMO_EXECUTION.md), [position policies](docs/POSITION_MANAGEMENT.md) and [recovery guide](docs/RECOVERY.md). Demo execution remains unverified with a broker. Mermaid is shadow-only.
