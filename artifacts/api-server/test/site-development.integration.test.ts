import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { asc, eq, inArray } from "drizzle-orm";
import {
  db,
  locationsTable,
  organizationsTable,
  partnersTable,
  siteDevelopmentTaskEventsTable,
  siteDevelopmentTasksTable,
} from "@workspace/db";
import siteDevelopmentRouter from "../src/routes/siteDevelopment";
import { syncBuiltInAccessControl } from "../src/routes/auth";

let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
let baseUrl = "";
let originalNodeEnv: string | undefined;
let partnerId: string | undefined;
let outsidePartnerId: string | undefined;
let locationId: string | undefined;
let outsideLocationId: string | undefined;
let activeChecklistLocationId: string | undefined;
let createdPartnerId: string | undefined;
let outsideCreatedPartnerId: string | undefined;
let createdOrganizationId: string | undefined;
let outsideOrganizationId: string | undefined;
let taskId: string | undefined;
let outsideTaskId: string | undefined;
const runId = crypto.randomUUID().replaceAll("-", "").slice(0, 12);

async function request(
  portal: "partner" | "super_admin",
  path: string,
  method = "GET",
  body?: unknown,
) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      "x-washconnect-dev-portal": portal,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return {
    response,
    body: text ? JSON.parse(text) as Record<string, unknown> | Array<Record<string, unknown>> : null,
  };
}

async function createPartner(suffix: string) {
  const [organization] = await db.insert(organizationsTable).values({
    organizationCode: `SITEDEV-${runId}-${suffix}`,
    organizationName: `Site Development test organization ${suffix}`,
  }).returning({ id: organizationsTable.id });
  const [partner] = await db.insert(partnersTable).values({
    organizationId: organization.id,
    partnerCode: `SITEDEV-${runId}-${suffix}`,
    partnerName: `Site Development test partner ${suffix}`,
  }).returning({ id: partnersTable.id });
  return { organizationId: organization.id, partnerId: partner.id };
}

async function createLocation(
  ownerPartnerId: string,
  suffix: string,
  status: "active" | "unassigned" = "unassigned",
  plannedOpeningDate: string | null = "2099-01-01",
) {
  const [location] = await db.insert(locationsTable).values({
    partnerId: ownerPartnerId,
    locationCode: `SITEDEV-${runId}-${suffix}`,
    locationName: `Site Development ${suffix}`,
    address: "Integration test location",
    status,
    plannedOpeningDate,
  }).returning({ id: locationsTable.id });
  return location.id;
}

before(async () => {
  originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  await syncBuiltInAccessControl();
  const [existingPartner] = await db.select({ id: partnersTable.id })
    .from(partnersTable)
    .where(eq(partnersTable.status, "active"))
    .orderBy(asc(partnersTable.createdAt), asc(partnersTable.id))
    .limit(1);
  if (existingPartner) {
    partnerId = existingPartner.id;
  } else {
    const created = await createPartner("SCOPED");
    createdOrganizationId = created.organizationId;
    createdPartnerId = created.partnerId;
    partnerId = created.partnerId;
  }
  const outside = await createPartner("OUTSIDE");
  outsideOrganizationId = outside.organizationId;
  outsideCreatedPartnerId = outside.partnerId;
  outsidePartnerId = outside.partnerId;
  locationId = await createLocation(partnerId, "IN");
  outsideLocationId = await createLocation(outsidePartnerId, "OUT");
  activeChecklistLocationId = await createLocation(partnerId, "ACTIVE-CHECKLIST", "active", null);

  const app = express();
  app.use(express.json());
  app.use("/api", siteDevelopmentRouter);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

after(async () => {
  if (server?.listening) {
    server.close();
    await once(server, "close");
  }
  const locationIds = [locationId, outsideLocationId, activeChecklistLocationId].filter((id): id is string => Boolean(id));
  if (locationIds.length) {
    const tasks = await db.select({ id: siteDevelopmentTasksTable.id })
      .from(siteDevelopmentTasksTable)
      .where(inArray(siteDevelopmentTasksTable.locationId, locationIds));
    const taskIds = tasks.map(({ id }) => id);
    if (taskIds.length) {
      await db.delete(siteDevelopmentTaskEventsTable).where(inArray(siteDevelopmentTaskEventsTable.taskId, taskIds));
      await db.delete(siteDevelopmentTasksTable).where(inArray(siteDevelopmentTasksTable.id, taskIds));
    }
    await db.delete(locationsTable).where(inArray(locationsTable.id, locationIds));
  }
  if (outsideCreatedPartnerId) {
    await db.delete(partnersTable).where(eq(partnersTable.id, outsideCreatedPartnerId));
  }
  if (createdPartnerId) {
    await db.delete(partnersTable).where(eq(partnersTable.id, createdPartnerId));
  }
  const organizationIds = [outsideOrganizationId, createdOrganizationId].filter((id): id is string => Boolean(id));
  if (organizationIds.length) {
    await db.delete(organizationsTable).where(inArray(organizationsTable.id, organizationIds));
  }
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
});

test("Site Development persists scoped tasks, idempotent opening checklists, and change history", async () => {
  assert.ok(partnerId);
  assert.ok(outsidePartnerId);
  assert.ok(locationId);
  assert.ok(outsideLocationId);

  const created = await request("partner", "/v1/franchise/site-development/tasks", "POST", {
    locationId,
    taskType: "development",
    title: "Confirm site access",
    description: "Coordinate the final site survey.",
    priority: "high",
    required: true,
    assignedToName: "Development coordinator",
    dueDate: "2099-01-01",
  });
  assert.equal(created.response.status, 201, JSON.stringify(created.body));
  taskId = (created.body as { id: string }).id;

  const outOfScopeCreate = await request("partner", "/v1/franchise/site-development/tasks", "POST", {
    locationId: outsideLocationId,
    taskType: "development",
    title: "Must not create",
  });
  assert.equal(outOfScopeCreate.response.status, 404);

  const partnerList = await request("partner", `/v1/franchise/site-development/tasks?locationId=${locationId}`);
  assert.equal(partnerList.response.status, 200, JSON.stringify(partnerList.body));
  assert.equal((partnerList.body as { total: number }).total, 1);
  const adminOutsideTask = await request("super_admin", "/v1/franchise/site-development/tasks", "POST", {
    locationId: outsideLocationId,
    taskType: "development",
    title: "Outside partner task",
  });
  assert.equal(adminOutsideTask.response.status, 201, JSON.stringify(adminOutsideTask.body));
  outsideTaskId = (adminOutsideTask.body as { id: string }).id;
  const hiddenDetail = await request("partner", `/v1/franchise/site-development/tasks/${outsideTaskId}`);
  assert.equal(hiddenDetail.response.status, 404);
  const outsideFilter = await request("partner", `/v1/franchise/site-development/tasks?partnerId=${outsidePartnerId}`);
  assert.equal(outsideFilter.response.status, 200);
  assert.equal((outsideFilter.body as { total: number }).total, 0);

  const blockedWithoutReason = await request("partner", `/v1/franchise/site-development/tasks/${taskId}`, "PATCH", {
    status: "blocked",
  });
  assert.equal(blockedWithoutReason.response.status, 400);
  const blocked = await request("partner", `/v1/franchise/site-development/tasks/${taskId}`, "PATCH", {
    status: "blocked",
    completionNote: "Awaiting landlord access.",
  });
  assert.equal(blocked.response.status, 200, JSON.stringify(blocked.body));

  const detail = await request("partner", `/v1/franchise/site-development/tasks/${taskId}`);
  assert.equal(detail.response.status, 200, JSON.stringify(detail.body));
  assert.equal((detail.body as { history: unknown[] }).history.length, 2);

  const firstInitialize = await request("partner", `/v1/franchise/locations/${locationId}/launch-checklist/initialize`, "POST");
  const secondInitialize = await request("partner", `/v1/franchise/locations/${locationId}/launch-checklist/initialize`, "POST");
  const activeInitialize = await request("partner", `/v1/franchise/locations/${activeChecklistLocationId}/launch-checklist/initialize`, "POST");
  assert.equal(firstInitialize.response.status, 200, JSON.stringify(firstInitialize.body));
  assert.equal(secondInitialize.response.status, 200);
  assert.equal(activeInitialize.response.status, 200, JSON.stringify(activeInitialize.body));
  assert.equal((firstInitialize.body as Array<{ code: string }>).length, 13);
  assert.equal((secondInitialize.body as Array<{ code: string }>).length, 13);

  const outsideChecklist = await request("partner", `/v1/franchise/locations/${outsideLocationId}/launch-checklist/initialize`, "POST");
  assert.equal(outsideChecklist.response.status, 404);

  const summary = await request("partner", "/v1/franchise/site-development/overview");
  assert.equal(summary.response.status, 200, JSON.stringify(summary.body));
  const readiness = (summary.body as { launchReadiness: Array<{ locationId: string; totalRequired: number; completionPercent: number }> })
    .launchReadiness.find((site) => site.locationId === locationId);
  const activeReadiness = (summary.body as { launchReadiness: Array<{ locationId: string; totalRequired: number; completionPercent: number }> })
    .launchReadiness.find((site) => site.locationId === activeChecklistLocationId);
  assert.equal(activeReadiness?.locationId, activeChecklistLocationId);
  assert.equal(activeReadiness?.completionPercent, 0);
  assert.deepEqual(readiness && { totalRequired: readiness.totalRequired, completionPercent: readiness.completionPercent }, {
    totalRequired: 13,
    completionPercent: 0,
  });

  for (const item of firstInitialize.body as Array<{ id: string }>) {
    const completed = await request("super_admin", `/v1/franchise/site-development/tasks/${item.id}`, "PATCH", {
      status: "completed",
      completionNote: "Verified during integration test.",
    });
    assert.equal(completed.response.status, 200, JSON.stringify(completed.body));
  }
  const readySummary = await request("partner", "/v1/franchise/site-development/overview");
  assert.equal(readySummary.response.status, 200);
  const readySite = (readySummary.body as { launchReadiness: Array<{ locationId: string; completionPercent: number }> })
    .launchReadiness.find((site) => site.locationId === locationId);
  assert.equal(readySite?.completionPercent, 100);
});
