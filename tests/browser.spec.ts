import { test, expect } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";

// Full-document exports must lay the sticky header and fixed phone bar out
// once at the edges. The 30 viewport screenshots exercise unmodified CSS.
const fullDocument = {
  fullPage: true,
  style: ".topbar,.mobile-nav {position:static !important}",
};
test("owner setup, authorization, stream, controls and private memory", async ({
  page,
  request,
}) => {
  test.setTimeout(95000);
  // Explicitly close only this isolated page's local notification stream.
  await page.addInitScript(() => {
    const Native = window.WebSocket;
    window.WebSocket = class extends Native {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        window.addEventListener("test-close-stream", () => this.close(), {
          once: true,
        });
      }
    };
  });
  for (const url of ["/api/config", "/api/reports", "/api/costs"])
    expect((await request.get(url)).status()).toBe(401);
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
  await page.locator(".safety-buttons").getByText("Jeda").click();
  await expect(page.getByText("observer / paused")).toBeAttached();
  await page.locator(".safety-buttons").getByText("Lanjut").click();
  await expect(page.getByText("observer / running")).toBeAttached();
  await page.locator(".stop").click();
  await page.getByRole("button", { name: "Aktifkan Emergency Stop" }).click();
  await expect(page.getByText(/observer \/ stopped/)).toBeVisible();
  const center = page.locator(".notif-panel");
  const bell = page.locator(".notif > button");
  await bell.click();
  await center.getByRole("button", { name: "Aktif", exact: true }).click();
  await expect(center.locator(".notif-item")).toHaveCount(1);
  await expect(center).toContainText("Penghentian darurat aktif");
  await page.locator(".lang-button").click();
  await expect(center).toContainText("Emergency stop active");
  await expect(center).not.toContainText("Penghentian");
  await center.getByText("Mark as read").click();
  await expect(center).toContainText("Acknowledged");
  expect((await (await page.request.get("/api/state")).json()).control).toBe(
    "stopped",
  );
  await page.evaluate(() =>
    window.dispatchEvent(new Event("test-close-stream")),
  );
  await expect(center).toContainText("Dashboard stream interrupted");
  await expect(center.locator(".notif-item").first()).toContainText(
    "Emergency stop active",
  );
  await center.getByRole("button", { name: "Resolved", exact: true }).click();
  await expect(center).toContainText("Dashboard stream interrupted", {
    timeout: 15000,
  });
  await center.getByRole("button", { name: "All", exact: true }).click();
  const dir = "data/browser-" + process.env.HA_RUN_ID;
  for (const [width, height] of [
    [1366, 768],
    [360, 800],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(center).toBeInViewport({ ratio: 0.95 });
    expect(
      await center.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBeTruthy();
    await page.screenshot({ path: dir + "/notifications-" + width + ".png" });
  }
  await page.locator(".lang-button").click();
  await expect(center).toContainText("Aliran dasbor terputus");
  await page.screenshot({ path: dir + "/notifications-id.png" });
  await bell.click();
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.locator(".safety-buttons").getByText(/Reset/).click();
  await page.getByText("Lanjut", { exact: true }).click();
  await page.locator(".sidebar").getByText("Trading", { exact: true }).click();
  await page.locator(".subnav").getByText("Grafik & Indikator").click();
  await page.getByRole("button", { name: "Contoh sintetis" }).click();
  await expect(
    page.getByRole("img", { name: /H1 · candlestick/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: /^H4 / }).click();
  await expect(
    page.getByRole("img", { name: /H4 · candlestick/ }),
  ).toBeVisible();
  await expect(
    page.getByText("SIMULASI · SINTETIS", { exact: true }),
  ).toBeVisible();
  await page.locator(".mode-toggle").click();
  await page.locator(".sidebar").getByText("Laporan", { exact: true }).click();
  await page.locator(".subnav").getByText("Backtesting").click();
  await page.getByText("Simulasi sintetis").click();
  await expect(page.locator("main table tbody tr")).toHaveCount(4);
  await page.getByText("Hasil eksperimen teknis").click();
  await expect(page.getByText(/"source": "synthetic"/).first()).toBeVisible();
  await page
    .locator(".sidebar")
    .getByText("Mermaid Logic", { exact: true })
    .click();
  await page.locator(".subnav").getByText("Memori").click();
  await page.getByLabel("Impor catatan").fill("<script>synthetic</script>");
  await page.getByText("Impor catatan", { exact: true }).click();
  await expect(
    page.getByText("<script>synthetic</script>", { exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.locator(".mobile-nav").getByText("Pengaturan").click();
  await page.locator(".section-tabs").getByText("Sistem & Diagnostik").click();
  await page.getByText("Diagnostik", { exact: true }).click();
  await expect(page.getByText(/"journal": "wal"/)).toBeVisible({
    timeout: 30000,
  });
  await page.locator(".profile-menu > button").click();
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
  await page
    .getByRole("button", { name: "Mermaid Logic", exact: true })
    .click();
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
  await click("Perbandingan Model");
  await click("Bandingkan");
  await completed("compare");
  await expect(page.getByText("Pengaruh fitur")).toBeVisible();
  await page.screenshot({
    path: "data/browser-" + process.env.HA_RUN_ID + "/mermaid-comparison.png",
    ...fullDocument,
  });
  await page.reload();
  await expect(page.locator(".sidebar .nav-item.selected")).toHaveText(
    "Mermaid Logic",
  );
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
  // Triple-barrier: the outcome waits for the six-bar trade to close.
  expect((await status()).counts.outcomes).toBe(0);
  await expect(page.getByText(/Suara model/).first()).toBeVisible();
  await page.screenshot({
    path: "data/browser-" + process.env.HA_RUN_ID + "/mermaid-mobile.png",
    ...fullDocument,
  });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  // Triple-barrier labels mature six H1 after the decision: +24 H1 resolves
  // the first outcome but yields fewer than the 24 new matured labels that an
  // automatic retrain requires, so a second +24 H1 triggers it.
  await click("+24 H1");
  await expect
    .poll(async () => (await status()).counts.outcomes, { timeout: 60000 })
    .toBeGreaterThanOrEqual(1);
  await expect
    .poll(async () => (await status()).job?.end ?? null, { timeout: 60000 })
    .not.toBeNull();
  await click("+24 H1");
  await completed("train");
  const state = await status();
  expect(state.active).toBe(active);
  expect(state.versions[0].automatic).toBe(true);
  expect(state.versions).toHaveLength(2);
  await click("Perbandingan Model");
  await click("Bandingkan");
  await completed("compare");
  await click("Riwayat Model");
  await click("Promosikan bayangan");
  await completed("promote");
  await click("Pulihkan");
  await completed("rollback");
  expect((await status()).active).toBe(active);
  await click("Pengaturan");
  await click("Sistem & Diagnostik");
  await page.locator(".mode-toggle").click();
  await click("Diagnostik");
  await expect(page.getByText(/"journal": "wal"/)).toBeVisible({
    timeout: 30000,
  });
  await click("Dashboard");
  await page
    .getByRole("button", { name: "Mermaid Logic", exact: true })
    .click();
  await expect(
    // predict, +1, +24, +24: four predictions; the last six-bar trade is open.
    page.getByRole("heading", { name: /4 prediksi · 3 hasil/ }),
  ).toBeVisible();
  await click("Memori");
  await expect(page.getByLabel("Impor catatan")).toBeVisible();
  // Large Language Mermaid monitor: read-only, no model and no Python API here.
  await click("Large Language Mermaid");
  await expect(
    page.getByRole("heading", { name: "Large Language Mermaid" }),
  ).toBeVisible();
  await expect(page.getByText("Belum ada model")).toBeVisible();
  await expect(page.getByText("API shadow tidak berjalan")).toBeVisible();
  await expect(page.getByText("Belum ada pelajaran")).toBeVisible();
  await page.screenshot({
    path: "data/browser-" + process.env.HA_RUN_ID + "/llm-monitor.png",
    fullPage: true,
  });
});

if (process.env.HA_VERIFY_RESTART === "1")
  test("reopen saved shadow evidence", async ({ page }) => {
    test.setTimeout(75000);
    await page.goto("/");
    await page.locator("[name=password]").fill("synthetic local test password");
    await page.getByText("Lanjutkan").click();
    await page
      .getByRole("button", { name: "Mermaid Logic", exact: true })
      .click();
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
    await page
      .getByRole("button", { name: "Prediksi & Evaluasi", exact: true })
      .click();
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
test("offline rates fixture · authenticated history, candidate and responsive controls", async ({
  page,
}) => {
  test.setTimeout(300000);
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
  await page
    .getByRole("button", { name: "Mermaid Logic", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Data & Indikator", exact: true })
    .click();
  await page.locator(".ml select").selectOption("observed");
  await page.evaluate(() => {
    const marker = document.createElement("strong");
    marker.textContent = "FIXTURE OFFLINE · DATA SINTETIS";
    document.body.prepend(marker);
  });
  const panel = page.locator(".history");
  const status = async () =>
    await (await page.request.get("/api/mermaid/status")).json();
  const click = async (name: string) => {
    const button = panel.getByRole("button", { name, exact: true });
    await expect(button).toBeEnabled({ timeout: 15000 });
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith("/api/mermaid/control"), {
        timeout: 10000,
      }),
      button.click({ timeout: 10000 }),
    ]);
    expect(response.status(), name).toBe(202);
  };
  const done = async () => {
    await expect(panel.locator("h2").first()).toContainText("Selesai", {
      timeout: 30000,
    });
    await expect
      .poll(
        async () => {
          const j = (await status()).job;
          return !j || !!j.end;
        },
        { timeout: 90000, intervals: [1000, 2000] },
      )
      .toBe(true);
  };
  await expect(panel).toBeVisible();
  await click("Unduh data historis");
  await expect
    .poll(async () => (await status()).versions.length, {
      timeout: 90000,
      intervals: [1000, 2000],
    })
    .toBe(1);
  expect((await status()).versions[0].automatic).toBe(true);
  const first = (await status()).versions[0].id;
  const comparison = async (id: string) =>
    (await page.request.get("/api/mermaid/comparison/" + id)).json();
  expect((await comparison(first)).evaluation.reason).toBe("NO_COST_FILE");
  const dir = "data/browser-" + process.env.HA_RUN_ID;
  expect(process.env.HA_RUN_ID).toMatch(/^test-\d+$/);
  writeFileSync(
    dir + "/mermaid/costs.json",
    JSON.stringify({
      version: 1,
      symbol: "EURUSD",
      spread: 1,
      commission: 0.5,
      slippage: 0.1,
      latency: 0.2,
      swapLong: 0.1,
      swapShort: -0.1,
      lot: 0.1,
      capitalUSD: 10000,
    }),
    { flag: "wx" },
  );
  await page
    .getByRole("button", { name: "Perbandingan Model", exact: true })
    .click();
  await page.getByRole("button", { name: "Bandingkan", exact: true }).click();
  await expect
    .poll(async () => (await comparison(first)).exits?.majority?.hold?.n, {
      timeout: 60000,
    })
    .toBeGreaterThan(0);
  expect((await status()).versions).toHaveLength(1);
  const prior = (await comparison(first)).evaluation;
  await page.reload();
  const scenarios = page
    .locator("summary")
    .filter({ hasText: /Skenario biaya/ });
  await scenarios.click();
  await expect(page.getByText(/Diagnostik bruto/).first()).toBeVisible();
  await scenarios.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.screenshot({ path: dir + "/scenarios.png" });
  expect(prior.scenarios.gross.majority.costs).toBe(0);
  expect(prior.scenarios.stress.majority.costs).toBeGreaterThan(
    prior.scenarios.owner.majority.costs,
  );
  await page.goto("/#/settings/costs");
  await expect(page.locator(".costs")).toContainText("Impor costs.json");
  await page.locator(".costs").getByLabel("Komisi & biaya").fill("0.75");
  await page.getByRole("button", { name: "Simpan Konfigurasi" }).click();
  await expect(page.locator(".costs")).toContainText("Dasbor · v1");
  await page.goto("/#/mermaid/comparison");
  await page.getByRole("button", { name: "Bandingkan", exact: true }).click();
  await expect
    .poll(async () => (await comparison(first)).evaluation.id, {
      timeout: 60000,
    })
    .not.toBe(prior.id);
  const after = (await comparison(first)).evaluation;
  expect(after.pricing.spec.commission).toBe(0.75);
  expect(after.model).toBe(prior.model);
  expect(after.data).toBe(prior.data);
  await page.goto("/#/settings/costs");
  await page
    .getByRole("button", { name: "Pulihkan Konfigurasi Sebelumnya" })
    .click();
  await expect(page.locator(".costs")).toContainText("Dasbor · v2");
  await page.goto("/#/mermaid/data");
  for (const [index, width] of [1366, 390].entries()) {
    await page.setViewportSize({ width, height: 844 });
    await click("Periksa ketersediaan histori");
    await done();
    await click("Unduh data historis");
    await click("Jeda");
    await expect(panel.locator("h2").first()).toContainText("Dijeda");
    await click("Lanjutkan");
    await click("Batalkan");
    await expect(panel.locator("h2").first()).toContainText("Diam");
    await click("Sinkronisasi sekarang");
    await done();
    await click("Lengkapi data yang kurang");
    await done();
    const day = (d: number) =>
      new Date(Date.now() - 86400000 * d).toISOString().slice(0, 10);
    await panel.getByLabel("Dari UTC").fill(day(105 + index * 15));
    await panel.getByLabel("Sampai UTC").fill(day(1));
    await click("Unduh data historis");
    await done();
    await click("Validasi dataset");
    await done();
    const before = await status();
    expect(before.info.ready).toBe(true);
    expect(before.info.usable + before.info.rejected).toBe(
      before.info.rows - 1,
    );
    await click("Latih kandidat");
    await expect
      .poll(async () => (await status()).versions.length, {
        timeout: 90000,
        intervals: [1000, 2000],
      })
      .toBe(index + 2);
    const st = await status();
    expect(st.active).toBeFalsy();
    const result = await (
      await page.request.get("/api/mermaid/comparison/" + st.versions[0].id)
    ).json();
    expect(result.exits.majority.hold.sequential.trades).toBe(0);
    expect(
      result.exits.majority.hold.gross - result.exits.majority.hold.costs,
    ).toBeCloseTo(result.exits.majority.hold.net);
    expect(result.folds).toHaveLength(4);
    expect(Object.keys(result.holdout.scores)).toHaveLength(7);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.screenshot({
      path:
        "data/browser-" +
        process.env.HA_RUN_ID +
        "/fixture-history-" +
        width +
        ".png",
      ...fullDocument,
    });
  }
  for (const [width, height] of [
    [360, 800],
    [390, 844],
    [1366, 768],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height });
    for (const [name, selector, tag] of [
      ["Data & Indikator", "Mutu data H1", "audit"],
      ["Perbandingan Model", "majority", "benchmark"],
    ]) {
      await page.getByRole("button", { name, exact: true }).click();
      const section =
        tag === "audit"
          ? page.getByRole("heading", { name: selector, exact: true })
          : page
              .locator("summary")
              .filter({ hasText: /^majority$/ })
              .first();
      await expect(section).toBeVisible();
      if (tag === "benchmark") await section.click();
      await section.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBeLessThanOrEqual(width);
      await page.screenshot({
        path: dir + "/" + tag + "-" + width + ".png",
        style:
          'body::after{content:"FIXTURE OFFLINE · DATA SINTETIS";position:fixed;top:0;right:0;background:#102637;color:#fff;z-index:9999;font-size:10px;padding:2px}',
      });
    }
  }
});

test("responsive navigation and preferences", async ({ page }) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.locator("[name=password]").fill("synthetic local test password");
  const dir = "data/browser-" + process.env.HA_RUN_ID;
  if (await page.locator("[name=code]").count())
    await page
      .locator("[name=code]")
      .fill(readFileSync(dir + "/setup.token", "utf8"));
  await page.getByText("Lanjutkan").click();
  await expect(page.locator(".dashboard")).toBeVisible();
  await expect(page.getByText(/● WS/)).toBeVisible();
  for (const [width, height] of [
    [360, 800],
    [390, 844],
    [412, 915],
    [768, 1024],
    [1366, 768],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height });
    const nav = page.locator(width <= 900 ? ".mobile-nav" : ".sidebar nav");
    const names = [
      "Dashboard",
      "Trading",
      "Mermaid Logic",
      "Laporan",
      "Pengaturan",
    ];
    for (const [i, name] of names.entries()) {
      await nav.getByRole("button", { name, exact: true }).click();
      await expect(page.locator("main .page")).toBeVisible();
      await expect(page).toHaveURL(
        new RegExp(
          "#/" +
            ["dashboard", "trading", "mermaid", "reports", "settings"][i] +
            "/",
        ),
      );
      await expect(page.locator(".stop")).toBeInViewport();
      await expect(
        page.locator(".safety-buttons button").first(),
      ).toBeInViewport();
      await page.screenshot({
        path: dir + "/" + width + "-" + i + ".png",
        fullPage: false,
      });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
  }
  await page.setViewportSize({ width: 360, height: 800 });
  await page.locator(".stop").click();
  await expect(page.getByRole("dialog")).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  for (const [name, slug] of [
    ["Trading", "trading"],
    ["Mermaid Logic", "mermaid"],
    ["Laporan", "reports"],
    ["Pengaturan", "settings"],
  ]) {
    await page
      .locator(".mobile-nav")
      .getByRole("button", { name, exact: true })
      .click();
    // Collect the tabs only after the new section rendered; otherwise the
    // previous section's tab list (Pengaturan has 12, Trading 11) is read.
    await expect(page).toHaveURL(new RegExp("#/" + slug + "/"));
    const tabs = page.locator(".section-tabs button");
    await expect(tabs.first()).toHaveAttribute("aria-current", "page");
    for (const tab of await tabs.all()) {
      await tab.click();
      await expect(tab).toHaveAttribute("aria-current", "page");
      await expect(page.locator("main .page")).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        await tab.innerText(),
      ).toBeLessThanOrEqual(360);
    }
  }
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.locator(".menu-button").click();
  await expect(page.locator(".sidebar")).toBeHidden();
  await page.locator(".mode-toggle").click();
  await page.locator(".lang-button").click();
  await page.reload();
  await expect(page.locator(".mode-toggle")).toHaveText("Advanced");
  await expect(page.locator(".sidebar")).toBeHidden();
  await page.locator(".notif > button").click();
  await expect(
    page.getByRole("dialog", { name: "Notification center" }),
  ).toBeVisible();
  await page.locator(".notif > button").click();
  await page.locator(".menu-button").click();
  await expect(page.locator(".sidebar")).toBeVisible();
  await page.locator(".sidebar").getByText("Reports", { exact: true }).click();
  await expect(
    page.getByText("No closed trades in this period."),
  ).toBeVisible();
  await page.route("**/api/reports?*", (r) =>
    r.fulfill({ status: 503, body: "unavailable" }),
  );
  await page.getByLabel("Data source").selectOption("demo");
  await expect(page.getByRole("alert")).toContainText(
    "Report could not be loaded.",
  );
  await page.unroute("**/api/reports?*");
  await page.getByLabel("Data source").selectOption("paper");
  await expect(
    page.getByText("No closed trades in this period."),
  ).toBeVisible();
  await page.locator(".sidebar").getByText("Settings", { exact: true }).click();
  await page
    .locator(".subnav")
    .getByText("Advanced Settings", { exact: true })
    .click();
  await expect(
    page.locator(".config-list").getByText("Trading mode", { exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("broker cost dashboard · settings and languages", async ({ page }) => {
  const dir = "data/browser-" + process.env.HA_RUN_ID;
  await page.goto("/");
  await page.locator("[name=password]").fill("synthetic local test password");
  if (await page.locator("[name=code]").count())
    await page
      .locator("[name=code]")
      .fill(readFileSync(dir + "/setup.token", "utf8"));
  await page.getByText("Lanjutkan").click();
  await expect(page.locator(".dashboard")).toBeVisible();
  await page.goto("/#/settings/costs");
  const costs = page.locator(".costs");
  await expect(costs).toContainText("Broker & Biaya Transaksi");
  await page.locator(".lang-button").click();
  await expect(costs).toContainText("Broker & Transaction Costs");
  await costs.getByLabel("Spread · pip", { exact: false }).first().fill("1.2");
  await costs.getByRole("button", { name: "Validate Configuration" }).click();
  await expect(costs).toContainText("Draft checked");
  await costs.getByRole("button", { name: "Save Configuration" }).click();
  await expect(costs).toContainText("Configuration saved");
  for (const [width, height] of [
    [1366, 900],
    [360, 800],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await costs
      .locator("h1")
      .evaluate((el) => el.scrollIntoView({ block: "center" }));
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(width);
    await page.screenshot({ path: dir + "/costs-" + width + ".png" });
    await costs
      .locator(".cost-panel")
      .evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: dir + "/readiness-" + width + ".png" });
  }
  await page.locator(".lang-button").click();
  await expect(costs).toContainText("Kesiapan Biaya Broker");
  await costs
    .locator("h1")
    .evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.screenshot({ path: dir + "/costs-id.png" });
});

test("autonomous controls and quote expiry stay local", async ({ page }) => {
  const dir = "data/browser-" + process.env.HA_RUN_ID;
  await page.goto("/");
  await page.locator("[name=password]").fill("synthetic local test password");
  if (await page.locator("[name=code]").count())
    await page
      .locator("[name=code]")
      .fill(readFileSync(dir + "/setup.token", "utf8"));
  await page.getByText("Lanjutkan").click();
  await expect(page.locator(".dashboard")).toBeVisible();
  await page.locator(".lang-button").click();
  const panel = page.locator(".autonomy");
  await panel.getByText("Start Paper Trading").click();
  await expect(panel.locator(".auto-head")).toContainText("PAPER");
  await panel.getByText("Start Observer").click();
  await expect(panel.locator(".auto-head")).toContainText("OBSERVER");
  await panel.getByText("Prepare autonomous demo").click();
  await expect(
    panel.getByRole("button", { name: "Preview technical BUY" }),
  ).toBeDisabled();
  for (const [width, height] of [
    [360, 800],
    [390, 844],
    [1366, 768],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: dir + "/controls-" + width + ".png",
      ...fullDocument,
    });
  }
  // Backtest monitor: synthetic progress, then the empty and finished views.
  const stat = {
    trades: 68,
    perWeek: 1.94,
    winRate: 26.5,
    pf: 0.95,
    avgR: -0.035,
    totalR: -2.4,
    maxDDR: 11.2,
    maxDDpct: 5.5,
    endUSD: 2941.35,
    worstStreak: 8,
  };
  const t0 = Date.UTC(2026, 3, 20);
  let finished = false;
  await page.route("**/api/backtest/status", (route) =>
    route.fulfill({
      json: finished
        ? {
            status: { state: "done", stage: "done", progress: 1 },
            result: {
              created: t0,
              from: t0,
              to: t0 + 35 * 604800000,
              weeks: 35,
              costs: {
                spread: 0.5,
                commission: 0,
                slippage: 0.1,
                latency: 0.2,
              },
              summary: stat,
              interval: { avgR: [-0.43, 0.39], pf: [0.5, 1.59] },
              random: { avgR: 0.027, asGoodOrBetter: 0.64 },
              average: { sl: 12.7, tp: 31.7, hours: 12.4 },
              sides: { buy: stat, sell: stat },
              periods: [0, 1, 2, 3].map((k) => ({
                from: t0 + k * 5e9,
                to: t0 + (k + 1) * 5e9,
                ...stat,
              })),
              decisions: 3525,
              funnel: { trend: 1171, room: 1036, timing: 800, entry: 68 },
              limits: { halted: { at: t0, why: "streak" }, ...stat, trades: 3 },
              variants: { noRoom: stat, spread02: stat, spread10: stat },
              news: {
                minutes: 30,
                releases: 38,
                high: { ...stat, trades: 67, pf: 0.96 },
                all: { ...stat, trades: 64, pf: 0.97 },
                near: { signals: 14, pf: 1.12, winRate: 35.1 },
                far: { signals: 1310, pf: 0.87, winRate: 29.3 },
              },
              m5From: t0 + 6e9,
              trades: [],
            },
          }
        : {
            status: {
              state: "running",
              stage: "main",
              progress: 0.43,
              at: t0,
              live: stat,
            },
            result: null,
          },
    }),
  );
  await page.route("**/api/news", (route) =>
    route.fulfill({
      json: {
        available: true,
        checked: t0,
        error: null,
        minutes: 30,
        near: null,
        next: [
          { at: t0 + 864e5, currency: "USD", name: "NFP", tier: "high" },
          { at: t0 + 9e7, currency: "USD", name: "GDP", tier: "medium" },
        ],
      },
    }),
  );
  await page.goto("/#/reports/backtesting");
  const monitor = page.locator(".backtest-monitor");
  await expect(monitor.getByRole("button")).toBeDisabled();
  await expect(monitor).toContainText("43%");
  await expect(monitor).toContainText("Running");
  await monitor.screenshot({ path: dir + "/backtest-running.png" });
  finished = true;
  await expect(monitor).toContainText("Finished");
  await expect(monitor).toContainText("Not enough room to TP");
  await expect(monitor).toContainText("The demo has no news filter");
  const calendar = page.locator(".news-panel");
  await expect(calendar).toContainText("NFP");
  await expect(calendar).toContainText("Medium");
  await calendar.screenshot({ path: dir + "/news-panel.png" });
  await monitor.screenshot({ path: dir + "/backtest-done.png" });
  await page.setViewportSize({ width: 360, height: 800 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
  await page.goto("/#/trading/autonomous");
  const report = page.locator(".run-report");
  await expect(report).toContainText("0.95");
  await expect(report).toContainText("below 1");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
  await page.unroute("**/api/backtest/status");
  await page.goto("/#/trading/autonomous");
  const status = panel.locator(".run-status");
  await expect(status).toHaveAttribute("data-run", "stopped");
  await expect(status).toContainText("STOPPED");
  // Display-only synthetic states. No request changes the test server.
  const hour = Math.floor(Date.now() / 3600000) * 3600000;
  const frame = (key: string, direction: number, rsi: number) => ({
    key,
    at: key === "H1" ? hour - 3600000 : Date.now() - 900000,
    direction,
    rsi,
    exhaustion: false,
    atr: key === "H1" ? 0.0012 : 0.0005,
    support: 1.0662,
    resistance: 1.0692,
    series: [],
  });
  let open = false,
    unclear = false;
  await page.route("**/api/state", async (route) => {
    const res = await route.fetch(),
      body = await res.json(),
      t = Date.now();
    body.market = { at: t, bid: 1.0686, ask: 1.06864, closes: [] };
    body.connected = true;
    body.mode = "demo";
    body.armed = true;
    body.feed = {
      last: { at: t, tickAt: t, heartbeatAt: t, reasons: [], verified: true },
      consecutive: 0,
      recoveries: 0,
    };
    body.workspace.analysis = {
      views: unclear
        ? [
            { ...frame("H1", 0, 51.8), fast: 1.06871, slow: 1.0697 },
            { ...frame("M15", 1, 64.2), fast: 1.0687, slow: 1.0685 },
          ]
        : [frame("H1", -1, 41), frame("M15", 1, 56)],
      conflicts: [],
    };
    body.autonomy.session = { since: t - 600000 };
    body.autonomy.state = {
      state: open ? "MONITORING_POSITION" : "WAITING",
    };
    body.autonomy.decided = {
      at: t - 500000,
      state: "ENTRY_BLOCKED",
      reason: "structure",
    };
    body.autonomy.managed = open ? { id: 7, at: t - 60000 } : null;
    body.demo = open
      ? {
          positions: 1,
          pending: 0,
          owned: 1,
          tag: 7,
          ticket: 1,
          side: -1,
          volume: 0.05,
          entry: 1.0686,
          stop: 1.0698,
          target: 1.0659,
        }
      : { positions: 0, pending: 0 };
    await route.fulfill({ response: res, json: body });
  });
  // The plain-language summary follows the running state and the language.
  await page.route("**/api/overview", (route) =>
    route.fulfill({
      json: {
        today: {
          from: hour - 36000000,
          decisions: [
            {
              close: hour - 3600000,
              mode: "demo",
              side: -1,
              signal: true,
              approved: false,
              reason: "structure",
              entry: 1.068,
              target: 1.0651,
              barrier: 1.0664,
            },
            {
              close: hour,
              mode: "demo",
              side: 0,
              signal: false,
              approved: false,
              reason: "WAIT",
              entry: null,
              target: null,
              barrier: null,
            },
          ],
          opened: 0,
          closed: 0,
          pnl: null,
        },
        ai: { layers: 4, arch: "transformer", gruHidden: null, eligible: false, wins: 1, folds: 4, running: true },
        backtest: { from: t0, to: t0, trades: 72, pf: 0.88, winRate: 25 },
        news: {
          minutes: 30,
          near: null,
          next: {
            at: hour + 864e5,
            currency: "USD",
            name: "NFP",
            tier: "high",
          },
        },
      },
    }),
  );
  const story = panel.locator(".system-summary");
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.reload();
  await expect(story).toContainText("EURUSD automated trading system");
  await expect(story).toContainText("support was only 16 pips below price");
  await expect(story).toContainText("TP needed 29 pips");
  await expect(story).toContainText("PF > 1 in 1 of 4 walk-forward periods");
  await expect(story).not.toContainText(/Sistem|Belum|syarat/);
  await expect(page.locator(".system-summary + details summary")).toHaveText(
    "Activity timeline",
  );
  await expect(story).toContainText("Status: RUNNING");
  await story.screenshot({ path: dir + "/summary-en.png" });
  await page.locator(".lang-button").click();
  await expect(story).toContainText("Sistem trading otomatis EURUSD");
  await expect(story).toContainText("support H1 hanya 16 pip di bawah harga");
  await expect(story).toContainText(/Saat ini [1-5] dari 6 syarat terpenuhi/);
  await expect(story).toContainText("Belum ada order.");
  await expect(story.locator("[data-part=news]")).toContainText(
    "berikutnya NFP (USD)",
  );
  await expect(story.locator("ol li")).toHaveCount(6);
  await story.screenshot({ path: dir + "/summary-id.png" });
  // Both panels must show the same verdicts, also without a clear H1 trend.
  const same = async () => {
    const top = await status.locator(".run-checks li").allInnerTexts();
    const rows = await story
      .locator("ol li")
      .evaluateAll((els) =>
        els.map((el) => [
          el.querySelector(".verdict")!.textContent!.trim()[0],
          el.querySelector("b")!.textContent,
        ]),
      );
    expect(rows).toHaveLength(6);
    rows.forEach(([sign, title], i) => {
      expect(top[i].trim()[0]).toBe(sign);
      expect(top[i]).toContain(title!);
    });
  };
  await expect(same).toPass({ timeout: 10000 });
  unclear = true;
  await page.reload();
  await expect(story).toContainText("Tren H1: belum jelas");
  await expect(story).not.toContainText("Tren H1: turun");
  await expect(same).toPass({ timeout: 10000 });
  // The explained choice always equals the control above it.
  const chosen = async () => {
    for (const [part, control] of [
      // The first select is the instrument for the next start.
      ["source", panel.locator("select").nth(1)],
      ["protection", panel.locator("select").nth(2)],
    ] as const) {
      const on = story.locator(`[data-part=${part}] [data-on=true]`);
      await expect(on).toHaveCount(1);
      const text = await control.locator("option:checked").innerText();
      await expect(on.locator("b")).toHaveText(text.trim());
    }
  };
  await chosen();
  const pair = panel.locator(".pair-picker");
  await expect(pair.locator("select")).toHaveValue("EURUSD");
  await expect(pair.locator("option")).toHaveText(["EURUSD", "XAUUSD"]);
  await panel.screenshot({ path: dir + "/unclear-panel-id.png" });
  await story.screenshot({ path: dir + "/unclear-id.png" });
  await page.locator(".lang-button").click();
  await expect(story).toContainText("H1 trend: unclear");
  await expect(same).toPass({ timeout: 10000 });
  await chosen();
  await story.screenshot({ path: dir + "/unclear-en.png" });
  await page.locator(".lang-button").click();
  unclear = false;
  for (const [name, isOpen, width] of [
    ["waiting", false, 1366],
    ["position", true, 1366],
    ["position-phone", true, 360],
  ] as const) {
    open = isOpen;
    await page.setViewportSize({ width, height: 900 });
    await page.reload();
    await expect(status).toHaveAttribute("data-run", "running");
    await expect(status.locator(".run-title")).toHaveText("JALAN");
    await expect(status.locator(".run-levels")).toHaveAttribute(
      "data-kind",
      isOpen ? "position" : "estimate",
    );
    if (isOpen) {
      await expect(story).toContainText("Posisi terbuka: SELL di 1,06860");
      await expect(status.locator(".run-sl")).toContainText(/1[.,]06980/);
      await expect(status.locator(".run-tp")).toContainText("27");
    } else {
      await expect(status).toContainText("Menunggu candle H1 tutup");
      await expect(status).toContainText("Tidak masuk: ruang harga ke TP");
      await expect(status).toContainText("Ruang ke TP");
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await status.screenshot({ path: dir + "/status-" + name + ".png" });
  }
  await page.unroute("**/api/state");
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.locator(".lang-button").click();
  const at = Date.now() - 7000;
  await page.route("**/api/state", async (route) => {
    const res = await route.fetch(),
      body = await res.json();
    body.market = { at, bid: 1.101, ask: 1.10112, closes: [] };
    body.feed = {
      last: {
        at: Date.now(),
        tickAt: at,
        heartbeatAt: at,
        broker: true,
        terminal: true,
        clock: true,
        charts: true,
        verified: true,
        reasons: [],
        durationMs: 410,
        offset: 7200,
        busySkips: 0,
      },
      lastVerified: at,
      consecutive: 0,
      recoveries: 1,
    };
    body.connected = true;
    body.workspace.inspection = { clock: { status: "CURRENT" } };
    body.clockRecovery = { status: "verified" };
    await route.fulfill({ response: res, json: body });
  });
  await page.reload();
  await expect(panel.locator(".live-line")).toContainText("1.20 pip");
  await expect(panel.locator(".live-line")).toContainText("Stale", {
    timeout: 8000,
  });
  await expect(panel.locator(".live-line")).not.toContainText("1.20 pip");
  const feed = panel.locator(".feed-health");
  await feed.locator("summary").click();
  await expect(feed).toContainText("7200 s");
  await page.setViewportSize({ width: 360, height: 800 });
  await page.setViewportSize({ width: 360, height: 1600 });
  await feed.screenshot({ path: dir + "/feed.png" });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
  await page.locator(".lang-button").click();
  await expect(feed).toContainText("Diagnostik data pasar");
});
