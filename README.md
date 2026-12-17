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

## Section 53 workspace

Open **Analisis pasar → Contoh sintetis** to explore the six-timeframe dashboard without connecting a broker. See [workspace setup and verification](docs/WORKSPACE.md) for chart configuration, demo-only restrictions and the optional native chart manager.

## Section 54 · Mermaid

Open **Beranda → Mermaid → Data & Indikator**. Choose **Sintetis · simulasi** for a local demonstration. Validate the dataset, train under **Pelatihan**, then compare under **Perbandingan**. Approval in **Riwayat Model** is limited to shadow evaluation. Use **Prediksi & Evaluasi** for simulated H1 steps. The default observed profile starts untrained. See [setup, data formats and controls](docs/MERMAID.md).
