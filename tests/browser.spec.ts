import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
test("owner setup, authorization, stream, controls and private memory", async ({
  page,
  request,
}) => {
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
      .fill(readFileSync("data/browser/setup.token", "utf8"));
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
  await expect(page.getByText(/"journal": "wal"/)).toBeVisible();
  await page.getByText("Keluar").click();
  await expect(page.getByText("Masuk")).toBeVisible();
  expect((await page.request.get("/api/state")).status()).toBe(401);
});
