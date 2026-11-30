import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright-core";

const baseUrl = (process.env.WASHCONNECT_TEST_BASE_URL ?? "http://127.0.0.1:80/washconnect")
  .replace(/\/+$/, "");
const browserPath = process.env.WASHCONNECT_CHROMIUM_PATH ?? "/repl/tools/bin/chromium";
const schemaMessage = "E2E schema readiness probe";
const schemaAction = "E2E migration recovery instruction";

const screens = [
  {
    name: "Site Proposal",
    route: "/api/v1/franchise/location-proposals",
    page: "/franchise/location-proposals",
    successText: "Chưa có đề xuất địa điểm",
    response: { items: [], total: 0, limit: 20, offset: 0 },
  },
  {
    name: "Site Development",
    route: "/api/v1/franchise/site-development/overview",
    page: "/site-development",
    successTestId: "site-development-metrics",
    response: {
      proposalCounts: [
        { status: "submitted", count: 0 },
        { status: "needs_information", count: 0 },
        { status: "approved", count: 0 },
        { status: "rejected", count: 0 },
      ],
      projectCount: 0,
      openTaskCount: 0,
      overdueTaskCount: 0,
      blockedChecklistCount: 0,
      activeLaunchSiteCount: 0,
      readyLaunchSiteCount: 0,
      upcomingTasks: [],
      upcomingMilestones: [],
      launchReadiness: [],
    },
  },
  {
    name: "Wash Model",
    route: "/api/v1/tenancy/platform-wash-models",
    page: "/configuration/wash-models",
    successText: "Không tìm thấy mô hình",
    response: [],
  },
  {
    name: "Service Master",
    route: "/api/v1/tenancy/service-master",
    page: "/configuration/services/details",
    successText: "Chưa có dịch vụ chuẩn",
    response: [],
  },
  {
    name: "Service Add-ons",
    route: "/api/v1/tenancy/service-addons",
    page: "/configuration/services/add-ons",
    successText: "Chưa có add-on",
    response: [],
  },
  {
    name: "Service Categories",
    route: "/api/v1/tenancy/service-categories",
    page: "/configuration/services/categories",
    successText: "Chưa có nhóm dịch vụ",
    response: [],
  },
];

test("schema-not-ready guidance recovers on real Super Admin screens without auth shortcuts", { timeout: 180_000 }, async () => {
  const browser = await chromium.launch({
    executablePath: browserPath,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const context = await browser.newContext();
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  try {
    await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
    await page.getByTestId("portal-entry-super-admin").click();
    await page.getByTestId("input-superadmin-menu-search").waitFor({ state: "visible", timeout: 20_000 });

    for (const screen of screens) {
      let apiReady = false;
      let failedRequests = 0;
      let successfulRequests = 0;
      const matcher = `**${screen.route}**`;
      await page.route(matcher, async (route) => {
        if (!apiReady) {
          failedRequests += 1;
          await route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({
              code: "schema_not_ready",
              error: schemaMessage,
              action: schemaAction,
            }),
          });
          return;
        }
        successfulRequests += 1;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(screen.response),
        });
      });

      await page.goto(`${baseUrl}${screen.page}`, { waitUntil: "domcontentloaded" });
      const notice = page.locator('[data-testid="database-schema-not-ready"]')
        .filter({ hasText: schemaMessage });
      await notice.waitFor({ state: "visible", timeout: 30_000 });
      assert.match(await notice.innerText(), /Đang chờ cập nhật database/);
      assert.match(await notice.innerText(), new RegExp(schemaAction));
      assert.equal(await notice.getByTestId("button-retry-query").innerText(), "Thử tải lại sau khi cập nhật");
      assert.ok(failedRequests > 0, `${screen.name} should receive the controlled 503 response`);

      apiReady = true;
      if (screen.successTestId) {
        await page.getByTestId(screen.successTestId).waitFor({ state: "visible", timeout: 20_000 });
      } else {
        await page.getByText(screen.successText, { exact: true }).waitFor({ state: "visible", timeout: 20_000 });
      }
      await notice.waitFor({ state: "hidden", timeout: 2_000 }).catch(() => {});
      assert.equal(await notice.count(), 0, `${screen.name} kept the old schema error after a successful response`);
      assert.ok(successfulRequests > 0, `${screen.name} should retry and receive successful data`);

      await page.unroute(matcher);
    }

    assert.deepEqual(pageErrors, [], "The browser should not encounter uncaught page errors");
  } finally {
    await context.close();
    await browser.close();
  }
});
