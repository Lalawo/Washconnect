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
  auditLogsTable, appUsersTable, branchesTable, locationWashModelsTable, siteWashModelVehicleTypesTable, washModelsTable,
  platformWashModelsTable, locationServiceAssignmentsTable, serviceCatalogItemsTable,
  servicePriceRecordsTable, locationOperatingHoursTable, locationBaysTable, locationZonesTable,
  locationPaymentMethodsTable, partnerPaymentMethodsTable, paymentMethodsTable,
  userDataScopesTable, userRoleAssignmentsTable, rolesTable, washModelWorkflowTemplatesTable,
  locationStatusHistoriesTable, washVisitsTable, washVisitEventsTable, washVisitStatusHistoriesTable,
  devicesTable, washModelQcTemplatesTable, washBoxesTable,
} from "@workspace/db";
import siteDevelopmentRouter from "../src/routes/siteDevelopment";
import { syncBuiltInAccessControl } from "../src/routes/auth";
import tenancyRouter from "../src/routes/tenancy";
import operationsRouter from "../src/routes/operations";
import sessionsRouter from "../src/routes/sessions";
import { siteCanOperate } from "../src/lib/siteLaunchApproval";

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
  app.use("/api", tenancyRouter);
  app.use("/api", operationsRouter);
  app.use("/api", sessionsRouter);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

test("launch approval checks real configuration, enforces roles and invalidates on drift", async () => {
  assert.ok(locationId && outsideLocationId && partnerId);
  const launchPath = `/v1/franchise/locations/${locationId}/launch-approval`;
  const outside = await request("partner", `/v1/franchise/locations/${outsideLocationId}/launch-approval`);
  assert.equal(outside.response.status, 404);
  const initial = await request("partner", launchPath);
  assert.equal(initial.response.status, 200);
  assert.equal((initial.body as { ready: boolean }).ready, false);
  const prematureActivation = await request("super_admin", `/v1/tenancy/locations/${locationId}`, "PATCH", {
    status: "active", statusReason: "Attempt without final approval",
  });
  assert.equal(prematureActivation.response.status, 409);
  const submit = await request("partner", launchPath, "POST", { action: "submit", note: "Please review opening readiness." });
  assert.equal(submit.response.status, 200);
  assert.equal((submit.body as { status: string }).status, "submitted");
  const forbidden = await request("partner", launchPath, "POST", { action: "approve", note: "Must not approve myself." });
  assert.equal(forbidden.response.status, 403);
  const missingConfiguration = await request("super_admin", launchPath, "POST", { action: "approve", note: "Attempt incomplete approval." });
  assert.equal(missingConfiguration.response.status, 409);
  const returned = await request("super_admin", launchPath, "POST", { action: "return", note: "Complete missing configuration." });
  assert.equal(returned.response.status, 200);
  assert.equal((returned.body as { status: string }).status, "returned");
  const returnTwice = await request("super_admin", launchPath, "POST", { action: "return", note: "Cannot decide twice." });
  assert.equal(returnTwice.response.status, 409);

  const [branch] = await db.insert(branchesTable).values({ name: `Launch ${runId}`, address: "Launch test" }).returning();
  const [actor] = await db.select().from(appUsersTable).limit(1);
  assert.ok(actor);
  const [role] = await db.select().from(rolesTable).where(eq(rolesTable.roleCode, "location_manager"));
  const [staff] = await db.insert(appUsersTable).values({
    clerkUserId: `launch-staff-${runId}`, email: `launch-${runId}@example.test`, displayName: "Launch Manager", status: "active",
  }).returning();
  let modelId = "", catalogId = "", zoneId = "", methodId = "", workflowId = "", qcId = "", unrelatedCatalogId = "";
  const [platformBefore] = await db.select().from(platformWashModelsTable).where(eq(platformWashModelsTable.modelCode, "SELF_WASH"));
  if (!platformBefore) await db.insert(platformWashModelsTable).values({ modelCode: "SELF_WASH", modelName: "Self wash" });
  try {
    await db.update(locationsTable).set({
      legacyBranchId: branch.id, googleMapsUrl: "https://maps.google.com/?q=10,106", contactName: "Launch owner",
      contactPhone: "0900000000",
    }).where(eq(locationsTable.id, locationId));
    const initialized = await request("partner", `/v1/franchise/locations/${locationId}/launch-checklist/initialize`, "POST");
    assert.equal(initialized.response.status, 200);
    await db.update(siteDevelopmentTasksTable).set({ status: "completed", completionNote: "Verified operational test" })
      .where(eq(siteDevelopmentTasksTable.locationId, locationId));
    const [model] = await db.insert(washModelsTable).values({
      modelCode: `LAUNCH-${runId}`, modelName: "Launch model", platformModelCode: "SELF_WASH",
    }).returning();
    modelId = model.id;
    const [modelAssignment] = await db.insert(locationWashModelsTable).values({ locationId, washModelId: modelId, effectiveFrom: "2020-01-01" }).returning();
    // Launch requires the vehicle types each wash model serves at the site (SELF_WASH supports CAR).
    await db.insert(siteWashModelVehicleTypesTable).values({ assignmentId: modelAssignment!.id, vehicleTypeCode: "CAR" });
    const [catalog] = await db.insert(serviceCatalogItemsTable).values({ code: `LAUNCH-${runId}`, name: "Launch wash", itemType: "service" }).returning();
    catalogId = catalog.id;
    await db.insert(locationServiceAssignmentsTable).values({ locationId, catalogItemId: catalogId, effectiveFrom: "2020-01-01" });
    await db.insert(servicePriceRecordsTable).values({
      catalogItemId: catalogId, scopeType: "location", locationId, price: "100", effectiveFrom: "2020-01-01",
      status: "approved", reason: "Launch test", requestedBy: actor.id,
    });
    await db.insert(locationOperatingHoursTable).values(Array.from({ length: 7 }, (_, dayOfWeek) => ({
      locationId: locationId!, dayOfWeek, opensAt: "07:00", closesAt: "19:00", effectiveFrom: "2020-01-01",
    })));
    const [zone] = await db.insert(locationZonesTable).values({ locationId, zoneCode: "LAUNCH", zoneName: "Launch zone" }).returning();
    zoneId = zone.id;
    const [device] = await db.insert(devicesTable).values({
      branchId: branch.id, deviceType: "controller", iotTopic: `launch/${runId}`, status: "online",
    }).returning();
    await db.insert(locationBaysTable).values({
      locationId, zoneId, bayCode: "LAUNCH", bayName: "Launch bay", bayType: "SELF_SERVICE_BAY", washModelId: modelId, machineId: device.id,
    });
    const [method] = await db.insert(paymentMethodsTable).values({ methodCode: `launch_${runId}`, methodName: "Launch cash", category: "offline" }).returning();
    methodId = method.id;
    await db.insert(partnerPaymentMethodsTable).values({ partnerId, methodId, enabled: true });
    await db.insert(locationPaymentMethodsTable).values({ locationId, methodId, enabled: true });
    await db.insert(userRoleAssignmentsTable).values({ userId: staff.id, roleId: role!.id });
    await db.insert(userDataScopesTable).values({ userId: staff.id, scopeType: "LOCATION", scopeId: locationId, accessLevel: "MANAGE" });
    const [workflow] = await db.insert(washModelWorkflowTemplatesTable).values({
      platformModelCode: "SELF_WASH", stepCode: `QC_${runId}`, stepName: "QC test", sequence: 900,
    }).returning();
    workflowId = workflow.id;
    const [qc] = await db.insert(washModelQcTemplatesTable).values({
      platformModelCode: "SELF_WASH", checkCode: `LAUNCH_${runId}`, checkName: "Launch QC", stage: "handover", sequence: 900,
    }).returning();
    qcId = qc.id;
    const readiness = await request("partner", launchPath);
    assert.equal((readiness.body as { ready: boolean }).ready, true, JSON.stringify(readiness.body));
    await request("partner", launchPath, "POST", { action: "submit", note: "All settings completed." });
    const approved = await request("super_admin", launchPath, "POST", { action: "approve", note: "Verified full configuration." });
    assert.equal(approved.response.status, 200, JSON.stringify(approved.body));
    assert.equal((approved.body as { approvalValid: boolean }).approvalValid, true);
    assert.ok((approved.body as { history: { actorName: string | null; createdAt: string }[] }).history.every(event => event.actorName && event.createdAt));
    // Approving the launch activates the site (no separate status change).
    const [activatedLocation] = await db.select({ status: locationsTable.status }).from(locationsTable).where(eq(locationsTable.id, locationId));
    assert.equal(activatedLocation?.status, "active");
    assert.equal(await siteCanOperate(locationId), true);
    const acceptedVisit = await request("super_admin", "/operations/visits", "POST", {
      branchId: branch.id, plate: "51A-12345", type: "car", mode: "manual", customer: "Launch test",
      lane: "LAUNCH", confidence: 99, customerKind: "walkin",
    });
    assert.equal(acceptedVisit.response.status, 201, JSON.stringify(acceptedVisit.body));
    const [unrelatedCatalog] = await db.insert(serviceCatalogItemsTable).values({
      code: `UNRELATED-${runId}`, name: "Service not offered at this site", itemType: "service",
    }).returning();
    unrelatedCatalogId = unrelatedCatalog.id;
    await db.insert(servicePriceRecordsTable).values({
      catalogItemId: unrelatedCatalogId, scopeType: "platform", price: "999", effectiveFrom: "2020-01-01",
      status: "approved", reason: "Unrelated price must not stop this site", requestedBy: actor.id,
    });
    assert.equal(await siteCanOperate(locationId), true, "unrelated platform prices cannot invalidate approval");
    await db.update(servicePriceRecordsTable).set({ price: "1000" })
      .where(eq(servicePriceRecordsTable.catalogItemId, unrelatedCatalogId));
    assert.equal(await siteCanOperate(locationId), true, "editing unrelated prices cannot invalidate approval");
    await db.insert(servicePriceRecordsTable).values({
      catalogItemId: catalogId, scopeType: "platform", price: "50", effectiveFrom: "2020-01-01",
      status: "approved", reason: "Overridden by the approved site price", requestedBy: actor.id,
    });
    assert.equal(await siteCanOperate(locationId), true, "an overridden platform price is not an applied price dependency");
    const profileChanged = await request("partner", `/v1/tenancy/locations/${locationId}`, "PATCH", {
      legalEntityName: "Changed legal entity", businessRegistrationNumber: "NEW-REGISTRATION",
      propertyOwnership: "leased", leaseExpiryDate: "2099-12-31", latitude: 10.5, longitude: 106.5,
    });
    assert.equal(profileChanged.response.status, 200, JSON.stringify(profileChanged.body));
    assert.equal(await siteCanOperate(locationId), false, "legal, premises and location changes require renewed review");
    const profileState = await request("partner", launchPath);
    assert.equal((profileState.body as { ready: boolean; approvalValid: boolean }).ready, true);
    assert.equal((profileState.body as { approvalValid: boolean }).approvalValid, false);
    const resubmitted = await request("partner", launchPath, "POST", { action: "submit", note: "Review changed legal and premises profile." });
    assert.equal(resubmitted.response.status, 200);
    const reapproved = await request("super_admin", launchPath, "POST", { action: "approve", note: "Legal and premises changes reviewed." });
    assert.equal(reapproved.response.status, 200, JSON.stringify(reapproved.body));
    assert.equal(await siteCanOperate(locationId), true);
    // A real configuration change must invalidate the old signature even if it remains otherwise ready.
    await db.update(servicePriceRecordsTable).set({ price: "200" }).where(eq(servicePriceRecordsTable.catalogItemId, catalogId));
    const drifted = await request("partner", launchPath);
    assert.equal((drifted.body as { approvalValid: boolean }).approvalValid, false);
    assert.equal(await siteCanOperate(locationId), false);
    const blockedVisit = await request("super_admin", "/operations/visits", "POST", {
      branchId: branch.id, plate: "51A-99999", type: "car", mode: "manual", customer: "Blocked test",
      lane: "LAUNCH", confidence: 99, customerKind: "walkin",
    });
    assert.equal(blockedVisit.response.status, 409, JSON.stringify(blockedVisit.body));
    const blockedOrder = await request("super_admin", `/operations/visits/${(acceptedVisit.body as { id: number }).id}/confirm-order`, "POST", {
      services: ["test-service"], paymentMethod: "cash",
    });
    assert.equal(blockedOrder.response.status, 409, JSON.stringify(blockedOrder.body));
    const [box] = await db.insert(washBoxesTable).values({ branchId: branch.id, boxCode: `LAUNCH-${runId}` }).returning();
    const blockedSession = await request("super_admin", "/sessions", "POST", { boxId: box.id });
    assert.equal(blockedSession.response.status, 409, JSON.stringify(blockedSession.body));
    const fractional = await request("partner", launchPath, "POST", { action: "approve", note: "Partner still cannot approve." });
    assert.equal(fractional.response.status, 403);
  } finally {
    const taskRows = await db.select({ id: siteDevelopmentTasksTable.id }).from(siteDevelopmentTasksTable)
      .where(eq(siteDevelopmentTasksTable.locationId, locationId));
    if (taskRows.length) {
      await db.delete(siteDevelopmentTaskEventsTable).where(inArray(siteDevelopmentTaskEventsTable.taskId, taskRows.map(task => task.id)));
      await db.delete(siteDevelopmentTasksTable).where(eq(siteDevelopmentTasksTable.locationId, locationId));
    }
    const visits = await db.select({ id: washVisitsTable.id }).from(washVisitsTable).where(eq(washVisitsTable.branchId, branch.id));
    if (visits.length) {
      await db.delete(washVisitStatusHistoriesTable).where(inArray(washVisitStatusHistoriesTable.visitId, visits.map(visit => visit.id)));
      await db.delete(washVisitEventsTable).where(inArray(washVisitEventsTable.visitId, visits.map(visit => visit.id)));
    }
    await db.delete(washVisitsTable).where(eq(washVisitsTable.branchId, branch.id));
    await db.delete(locationStatusHistoriesTable).where(eq(locationStatusHistoriesTable.locationId, locationId));
    await db.delete(auditLogsTable).where(eq(auditLogsTable.entityId, locationId));
    const assignmentIds = (await db.select({ id: locationWashModelsTable.id }).from(locationWashModelsTable)
      .where(eq(locationWashModelsTable.locationId, locationId))).map((row) => row.id);
    if (assignmentIds.length) await db.delete(siteWashModelVehicleTypesTable).where(inArray(siteWashModelVehicleTypesTable.assignmentId, assignmentIds));
    await db.delete(locationWashModelsTable).where(eq(locationWashModelsTable.locationId, locationId));
    await db.delete(locationServiceAssignmentsTable).where(eq(locationServiceAssignmentsTable.locationId, locationId));
    const catalogIds = [catalogId, unrelatedCatalogId].filter(Boolean);
    if (catalogIds.length) await db.delete(servicePriceRecordsTable).where(inArray(servicePriceRecordsTable.catalogItemId, catalogIds));
    await db.delete(locationOperatingHoursTable).where(eq(locationOperatingHoursTable.locationId, locationId));
    await db.delete(locationBaysTable).where(eq(locationBaysTable.locationId, locationId));
    await db.delete(devicesTable).where(eq(devicesTable.branchId, branch.id));
    await db.delete(washBoxesTable).where(eq(washBoxesTable.branchId, branch.id));
    if (zoneId) await db.delete(locationZonesTable).where(eq(locationZonesTable.id, zoneId));
    await db.delete(locationPaymentMethodsTable).where(eq(locationPaymentMethodsTable.locationId, locationId));
    if (methodId) {
      await db.delete(partnerPaymentMethodsTable).where(eq(partnerPaymentMethodsTable.methodId, methodId));
      await db.delete(paymentMethodsTable).where(eq(paymentMethodsTable.id, methodId));
    }
    if (catalogIds.length) await db.delete(serviceCatalogItemsTable).where(inArray(serviceCatalogItemsTable.id, catalogIds));
    if (workflowId) await db.delete(washModelWorkflowTemplatesTable).where(eq(washModelWorkflowTemplatesTable.id, workflowId));
    if (qcId) await db.delete(washModelQcTemplatesTable).where(eq(washModelQcTemplatesTable.id, qcId));
    if (modelId) await db.delete(washModelsTable).where(eq(washModelsTable.id, modelId));
    await db.delete(userDataScopesTable).where(eq(userDataScopesTable.userId, staff.id));
    await db.delete(userRoleAssignmentsTable).where(eq(userRoleAssignmentsTable.userId, staff.id));
    await db.delete(appUsersTable).where(eq(appUsersTable.id, staff.id));
    await db.update(locationsTable).set({ legacyBranchId: null }).where(eq(locationsTable.id, locationId));
    await db.delete(branchesTable).where(eq(branchesTable.id, branch.id));
    if (!platformBefore) await db.delete(platformWashModelsTable).where(eq(platformWashModelsTable.modelCode, "SELF_WASH"));
  }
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
