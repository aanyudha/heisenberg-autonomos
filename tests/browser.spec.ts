import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
test("owner setup, authorization, stream, controls and private memory", async ({
  page,
  request,
}) => {
  test.setTimeout(75000);
  expect((await request.get("/api/state")).status()).toBe(401);
  expect((await request.get("/api/chart/historical/M5")).status()).toBe(401);
  expect((await request.get("/api/diagnostics")).status()).toBe(401);
  await page.goto("/");
  const denied = await page.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        const ws = new WebSocket("ws://" + location.host + "/api/ws");
        ws.onerror = () => resolve(true);
        ws.onopen = () => resolve(false);
      }),
  );
  expect(denied).toBe(true);
  await page.locator("[name=password]").fill("synthetic local test password");
  if (await page.locator("[name=code]").count())
    await page
      .locator("[name=code]")
      .fill(
        readFileSync(
          `data/browser${process.env.HA_RUN_ID ? "-" + process.env.HA_RUN_ID : ""}/setup.token`,
          "utf8",
        ),
      );
  await page.getByText("Lanjutkan").click();
  await expect(page.getByText(/● WS/)).toBeVisible();
  expect(
    (
      await page.request.post("/api/action", {
        headers: { Origin: "https://example.invalid" },
        data: { action: "stop" },
      })
    ).status(),
  ).toBe(403);
  await page.getByText(/Darurat/).click();
  await expect(page.getByText(/observer \/ stopped/)).toBeVisible();
  await page.getByText(/Reset/).click();
  await page.getByText("Lanjut", { exact: true }).click();
  await page.getByText("Analisis pasar", { exact: true }).click();
  await page.getByText("Contoh sintetis").click();
  await expect(
    page.getByRole("img", { name: /H1 · candlestick/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: /^H4 / }).click();
  await expect(
    page.getByRole("img", { name: /H4 · candlestick/ }),
  ).toBeVisible();
  await expect(page.getByText("SIMULASI · SYNTHETIC")).toBeVisible();
  await page.getByText("Eksperimen", { exact: true }).click();
  await page.getByText("Simulasi sintetis").click();
  await page
    .getByText(/experiment/)
    .first()
    .click();
  await expect(page.getByText(/"source": "synthetic"/).first()).toBeVisible();
  await page.getByText("Memori", { exact: true }).click();
  await page.getByLabel("Impor catatan").fill("<script>synthetic</script>");
  await page.getByText("Impor catatan", { exact: true }).click();
  await expect(page.getByText("<script>synthetic</script>")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.getByText("Sistem", { exact: true }).click();
  await page.getByText("Diagnostik", { exact: true }).click();
  await expect(page.getByText(/"journal": "wal"/)).toBeVisible({
    timeout: 30000,
  });
  await page.getByText("Keluar").click();
  await expect(page.getByText("Masuk")).toBeVisible();
  expect((await page.request.get("/api/state")).status()).toBe(401);
});

test("Mermaid observer · synthetic lifecycle", async ({ page }) => {
  test.setTimeout(240000);
  const api = page.request;
  expect((await api.get("/api/mermaid/status")).status()).toBe(401);
  await page.goto("/");
  await page.locator("[name=password]").fill("synthetic local test password");
  if (await page.locator("[name=code]").count())
    await page
      .locator("[name=code]")
      .fill(
        readFileSync(
          "data/browser-" + process.env.HA_RUN_ID + "/setup.token",
          "utf8",
        ),
      );
  await page.getByText("Lanjutkan").click();
  const click = async (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const status = async () =>
    await (await api.get("/api/mermaid/status")).json();
  const completed = async (op: string) => {
    await expect
      .poll(
        async () => {
          const j = (await status()).job;
          return j?.end ? j.op : null;
        },
        { timeout: 60000, intervals: [500, 1200, 2000] },
      )
      .toBe(op);
    expect((await status()).job.error).toBeUndefined();
  };
  await page.locator(".mlCard").click();
  expect(
    (
      await api.post("/api/mermaid/control", {
        headers: { Origin: "https://example.invalid" },
        data: { action: "train" },
      })
    ).status(),
  ).toBe(403);
  await click("Data & Indikator");
  await page.locator(".ml select").selectOption("synthetic");
  await expect.poll(async () => (await status()).source).toBe("synthetic");
  await click("Validasi data");
  await completed("validate");
  await expect(page.getByText(/sampel layak/)).toBeVisible();
  await click("Pelatihan");
  await click("Latih kandidat");
  await completed("train");
  expect((await status()).status).toBe("CANDIDATE_ONLY");
  await click("Perbandingan");
  await click("Bandingkan");
  await completed("compare");
  await expect(page.getByText("Pengaruh fitur")).toBeVisible();
  await page.screenshot({
    path: "data/mermaid-comparison.png",
    fullPage: true,
  });
  await page.reload();
  await click("Mermaid");
  await click("Riwayat Model");
  page.on("dialog", (d) => d.accept());
  await click("Promosikan bayangan");
  await completed("promote");
  const active = (await status()).active;
  expect(active).toBeTruthy();
  await page.setViewportSize({ width: 390, height: 844 });
  await click("Prediksi & Evaluasi");
  await click("Prediksi simulasi");
  await completed("predict");
  expect((await status()).counts.predictions).toBe(1);
  await click("+1 H1");
  await completed("advance");
  expect((await status()).counts.outcomes).toBe(1);
  await expect(page.getByText(/Suara model/).first()).toBeVisible();
  await page.screenshot({ path: "data/mermaid-mobile.png", fullPage: true });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await click("+24 H1");
  await completed("train");
  const state = await status();
  expect(state.active).toBe(active);
  expect(state.versions[0].automatic).toBe(true);
  expect(state.versions).toHaveLength(2);
  await click("Perbandingan");
  await click("Bandingkan");
  await completed("compare");
  await click("Riwayat Model");
  await click("Promosikan bayangan");
  await completed("promote");
  await click("Pulihkan");
  await completed("rollback");
  expect((await status()).active).toBe(active);
  await click("Sistem");
  await click("Diagnostik");
  await expect(page.getByText(/"journal": "wal"/)).toBeVisible({
    timeout: 30000,
  });
  await click("Beranda");
  await page.locator(".mlCard").click();
  await expect(page.getByText(/prediksi ·/)).toBeVisible();
  await click("Memori");
  await expect(page.getByLabel("Impor catatan")).toBeVisible();
});

if (process.env.HA_VERIFY_RESTART === "1")
  test("reopen saved shadow evidence", async ({ page }) => {
    test.setTimeout(75000);
    await page.goto("/");
    await page.locator("[name=password]").fill("synthetic local test password");
    await page.getByText("Lanjutkan").click();
    await page.locator(".mlCard").click();
    const status = async () =>
      await (await page.request.get("/api/mermaid/status")).json();
    const s = await status();
    expect(s.versions).toHaveLength(2);
    expect(s.active).toBe(s.versions[1].id);
    expect(s.counts).toEqual({ predictions: 3, outcomes: 2 });
    await page.getByText("Periksa kesiapan", { exact: true }).click();
    await expect
      .poll(
        async () => {
          const j = (await status()).job;
          return j.end && j.op;
        },
        { timeout: 30000 },
      )
      .toBe("doctor");
    expect((await status()).integrity).toBe(true);
    const rows = await (
      await page.request.get("/api/mermaid/predictions")
    ).json();
    expect(rows[0].message).toContain("RSI H1");
    const report = await (
      await page.request.get("/api/mermaid/comparison/" + s.active)
    ).json();
    expect(report.importance).toHaveLength(10);
    console.log(
      "synthetic verification",
      s.counts,
      report.importance[0],
      s.freeMB,
      s.cpuCount,
      rows[0].message,
    );
    await page.getByText("Prediksi & Evaluasi", { exact: true }).click();
    await page.getByText("Prediksi simulasi", { exact: true }).click();
    await expect
      .poll(
        async () => {
          const j = (await status()).job;
          return j.end && j.op;
        },
        { timeout: 30000 },
      )
      .toBe("predict");
    const end = await status();
    expect(end.job.error).toBeUndefined();
    expect(end.counts).toEqual(s.counts);
  });
