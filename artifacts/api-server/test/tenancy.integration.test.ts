import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { and, asc, eq, inArray } from "drizzle-orm";
import {
  auditLogsTable,
  appUsersTable,
  branchesTable,
  brandsTable,
  countriesTable,
  db,
  districtsTable,
  locationBaysTable,
  locationLanesTable,
  locationOperatingHoursTable,
  locationServiceAssignmentsTable,
  locationStatusHistoriesTable,
  locationWashModelsTable,
  locationZonesTable,
  locationsTable,
  organizationsTable,
  partnersTable,
  partnerServiceAuthorizationsTable,
  partnerWashModelPermissionsTable,
  platformWashModelsTable,
  siteConfigurationTemplateApplicationsTable,
  siteConfigurationTemplatesTable,
  siteSetupProgressTable,
  siteWashModelVehicleTypesTable,
  userDataScopesTable,
  userRoleAssignmentsTable,
  provincesTable,
  regionsTable,
  serviceCatalogItemsTable,
  usersTable,
  vehiclesTable,
  vehicleTypeProfilesTable,
  washModelsTable,
  washVisitsTable,
  wardsTable,
} from "@workspace/db";
import tenancyRouter from "../src/routes/tenancy";
import geographyRouter from "../src/routes/geography";
import locationConfigurationRouter from "../src/routes/locationConfiguration";
import serviceCatalogRouter from "../src/routes/serviceCatalog";
import vehicleTypeProfilesRouter from "../src/routes/vehicleTypeProfiles";
import siteSetupRouter from "../src/routes/siteSetup";
import { syncBuiltInAccessControl } from "../src/routes/auth";

let server: ReturnType<typeof app.listen> | undefined;
let baseUrl = "";
let originalNodeEnv: string | undefined;
let scopedPartnerId: string | undefined;
let outsidePartnerId: string | undefined;
let scopedLocationId: string | undefined;
let outsideLocationId: string | undefined;
let testOrganizationIds: string[] = [];
let testCreatedPartnerIds: string[] = [];
let testRegionIds: string[] = [];
let testProvinceIds: string[] = [];
let testDistrictIds: string[] = [];
let testWardIds: string[] = [];
let testLocationIds: string[] = [];
let testWashModelIds: string[] = [];
const testPermissionIds: string[] = [];
let testServiceCatalogItemIds: string[] = [];
let testBrandIds: string[] = [];
let testVehicleTypeProfileIds: string[] = [];
let testTemplateIds: string[] = [];
let testStaffUserIds: string[] = [];
let initialScopedContactName: string | undefined;
let testBranchId: number | undefined;
let testCustomerId: number | undefined;
let testVehicleId: number | undefined;
let testVisitId: number | undefined;
let testVisitCompletedAt: Date | undefined;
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

function stationLocalDate(date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

async function createOrganizationAndPartner(code: string) {
  const [organization] = await db.insert(organizationsTable).values({
    organizationCode: `TEN-${code}`,
    organizationName: `Tenancy test organization ${code}`,
  }).returning({ id: organizationsTable.id });
  testOrganizationIds.push(organization.id);
  const [partner] = await db.insert(partnersTable).values({
    organizationId: organization.id,
    partnerCode: `TEN-${code}`,
    partnerName: `Tenancy test partner ${code}`,
  }).returning({ id: partnersTable.id });
  testCreatedPartnerIds.push(partner.id);
  return partner.id;
}

before(async () => {
  originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  await syncBuiltInAccessControl();

  const [existingPartner] = await db.select({
    id: partnersTable.id,
    contactName: partnersTable.contactName,
  })
    .from(partnersTable)
    .where(eq(partnersTable.status, "active"))
    .orderBy(asc(partnersTable.createdAt), asc(partnersTable.id))
    .limit(1);
  scopedPartnerId = existingPartner?.id ?? await createOrganizationAndPartner(`${runId}-SCOPE`);
  initialScopedContactName = existingPartner?.contactName;
  outsidePartnerId = await createOrganizationAndPartner(`${runId}-OUTSIDE`);

  const [scopedLocation] = await db.insert(locationsTable).values({
    partnerId: scopedPartnerId,
    locationCode: `TEN-${runId}-IN`,
    locationName: "Scoped test location",
    address: "Test address in scope",
    status: "active",
  }).returning({ id: locationsTable.id });
  scopedLocationId = scopedLocation.id;
  const [outsideLocation] = await db.insert(locationsTable).values({
    partnerId: outsidePartnerId,
    locationCode: `TEN-${runId}-OUT`,
    locationName: "Outside test location",
    address: "Test address outside scope",
    status: "active",
  }).returning({ id: locationsTable.id });
  outsideLocationId = outsideLocation.id;

  const [branch] = await db.insert(branchesTable).values({
    name: `Partner 360 test branch ${runId}`,
    address: "Partner 360 integration fixture",
  }).returning({ id: branchesTable.id });
  testBranchId = branch.id;
  await db.update(locationsTable).set({ legacyBranchId: branch.id }).where(eq(locationsTable.id, scopedLocation.id));
  const [customer] = await db.insert(usersTable).values({
    name: `Partner 360 customer ${runId}`,
    phone: `360-${runId}`,
    passwordHash: "integration-test-only",
    role: "customer",
  }).returning({
    id: usersTable.id,
    name: usersTable.name,
  });
  testCustomerId = customer.id;
  const [vehicle] = await db.insert(vehiclesTable).values({
    customerId: customer.id,
    plateNumber: `360-${runId.slice(0, 6)}`,
    vehicleType: "car",
    brand: "Test brand",
    model: "Test model",
  }).returning({
    id: vehiclesTable.id,
    plateNumber: vehiclesTable.plateNumber,
  });
  testVehicleId = vehicle.id;
  testVisitCompletedAt = new Date();
  const [visit] = await db.insert(washVisitsTable).values({
    publicId: `P360-${runId}`,
    branchId: branch.id,
    locationId: scopedLocation.id,
    plateNumber: vehicle.plateNumber,
    lane: "test-entry",
    vehicleType: "car",
    customerName: customer.name,
    customerKind: "customer",
    customerId: customer.id,
    vehicleId: vehicle.id,
    washMode: "manual",
    status: "exited",
    exitedAt: testVisitCompletedAt,
  }).returning({ id: washVisitsTable.id });
  testVisitId = visit.id;

  const app = express();
  app.use(express.json());
  app.use("/api", tenancyRouter);
  app.use("/api", geographyRouter);
  app.use("/api", locationConfigurationRouter);
  app.use("/api", siteSetupRouter);
  app.use("/api", serviceCatalogRouter);
  app.use("/api", vehicleTypeProfilesRouter);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

after(async () => {
  if (server?.listening) {
    server.close();
    await once(server, "close");
  }

  const auditEntityIds = [
    scopedPartnerId,
    outsidePartnerId,
    scopedLocationId,
    outsideLocationId,
    ...testLocationIds,
    ...testRegionIds,
    ...testProvinceIds,
    ...testBrandIds,
    ...testVehicleTypeProfileIds,
    ...testTemplateIds,
  ].filter((id): id is string => Boolean(id));
  if (auditEntityIds.length) {
    await db.delete(auditLogsTable).where(inArray(auditLogsTable.entityId, auditEntityIds));
  }
  if (testVisitId !== undefined) {
    await db.delete(washVisitsTable).where(eq(washVisitsTable.id, testVisitId));
  }
  if (testStaffUserIds.length) {
    await db.delete(userDataScopesTable).where(inArray(userDataScopesTable.userId, testStaffUserIds));
    await db.delete(userRoleAssignmentsTable).where(inArray(userRoleAssignmentsTable.userId, testStaffUserIds));
    await db.delete(appUsersTable).where(inArray(appUsersTable.id, testStaffUserIds));
  }
  const locationIds = [scopedLocationId, outsideLocationId, ...testLocationIds].filter((id): id is string => Boolean(id));
  if (locationIds.length) {
    await db.delete(siteConfigurationTemplateApplicationsTable)
      .where(inArray(siteConfigurationTemplateApplicationsTable.locationId, locationIds));
    await db.delete(siteSetupProgressTable).where(inArray(siteSetupProgressTable.locationId, locationIds));
    const assignmentIds = await db.select({ id: locationWashModelsTable.id })
      .from(locationWashModelsTable)
      .where(inArray(locationWashModelsTable.locationId, locationIds));
    if (assignmentIds.length) {
      await db.delete(siteWashModelVehicleTypesTable)
        .where(inArray(siteWashModelVehicleTypesTable.assignmentId, assignmentIds.map((item) => item.id)));
    }
    await db.delete(locationBaysTable).where(inArray(locationBaysTable.locationId, locationIds));
    await db.delete(locationServiceAssignmentsTable).where(inArray(locationServiceAssignmentsTable.locationId, locationIds));
    await db.delete(locationLanesTable).where(inArray(locationLanesTable.locationId, locationIds));
    await db.delete(locationZonesTable).where(inArray(locationZonesTable.locationId, locationIds));
    await db.delete(locationOperatingHoursTable).where(inArray(locationOperatingHoursTable.locationId, locationIds));
    await db.delete(locationWashModelsTable).where(inArray(locationWashModelsTable.locationId, locationIds));
    await db.delete(locationStatusHistoriesTable).where(inArray(locationStatusHistoriesTable.locationId, locationIds));
  }
  if (locationIds.length) {
    await db.delete(locationsTable).where(inArray(locationsTable.id, locationIds));
  }
  if (testVehicleId !== undefined) {
    await db.delete(vehiclesTable).where(eq(vehiclesTable.id, testVehicleId));
  }
  if (testCustomerId !== undefined) {
    await db.delete(usersTable).where(eq(usersTable.id, testCustomerId));
  }
  if (testBranchId !== undefined) {
    await db.delete(branchesTable).where(eq(branchesTable.id, testBranchId));
  }
  if (testPermissionIds.length) await db.delete(partnerWashModelPermissionsTable).where(inArray(partnerWashModelPermissionsTable.id, testPermissionIds));
  if (testWashModelIds.length) {
    await db.delete(washModelsTable).where(inArray(washModelsTable.id, testWashModelIds));
  }
  if (testServiceCatalogItemIds.length) {
    await db.delete(partnerServiceAuthorizationsTable).where(inArray(partnerServiceAuthorizationsTable.catalogItemId, testServiceCatalogItemIds));
    await db.delete(serviceCatalogItemsTable).where(inArray(serviceCatalogItemsTable.id, testServiceCatalogItemIds));
  }
  if (testWardIds.length) {
    await db.delete(wardsTable).where(inArray(wardsTable.id, testWardIds));
  }
  if (testDistrictIds.length) {
    await db.delete(districtsTable).where(inArray(districtsTable.id, testDistrictIds));
  }
  if (testProvinceIds.length) {
    await db.delete(provincesTable).where(inArray(provincesTable.id, testProvinceIds));
  }
  if (testBrandIds.length) {
    await db.delete(brandsTable).where(inArray(brandsTable.id, testBrandIds));
  }
  if (testVehicleTypeProfileIds.length) {
    await db.delete(vehicleTypeProfilesTable).where(inArray(vehicleTypeProfilesTable.id, testVehicleTypeProfileIds));
  }
  if (testTemplateIds.length) {
    await db.delete(siteConfigurationTemplateApplicationsTable)
      .where(inArray(siteConfigurationTemplateApplicationsTable.templateId, testTemplateIds));
    await db.delete(siteConfigurationTemplatesTable)
      .where(inArray(siteConfigurationTemplatesTable.id, testTemplateIds));
  }
  if (testRegionIds.length) {
    await db.delete(regionsTable).where(inArray(regionsTable.id, testRegionIds));
  }
  if (scopedPartnerId && initialScopedContactName !== undefined) {
    await db.update(partnersTable)
      .set({ contactName: initialScopedContactName })
      .where(eq(partnersTable.id, scopedPartnerId));
  }
  if (testCreatedPartnerIds.length) {
    await db.delete(partnersTable).where(inArray(partnersTable.id, testCreatedPartnerIds));
  }
  if (testOrganizationIds.length) {
    await db.delete(organizationsTable).where(inArray(organizationsTable.id, testOrganizationIds));
  }
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
});

test("partner access is scoped and only permits profile/location edits", async () => {
  assert.ok(scopedPartnerId);
  assert.ok(outsidePartnerId);
  assert.ok(scopedLocationId);
  assert.ok(outsideLocationId);

  const list = await request("partner", "/v1/tenancy/partners");
  assert.equal(list.response.status, 200);
  assert.ok(Array.isArray(list.body));
  const visiblePartnerIds = (list.body as Array<{ id: string }>).map(({ id }) => id);
  assert.ok(visiblePartnerIds.includes(scopedPartnerId));
  assert.ok(!visiblePartnerIds.includes(outsidePartnerId));

  const profileUpdate = await request("partner", `/v1/tenancy/partners/${scopedPartnerId}`, "PATCH", {
    contactName: "Scoped partner contact",
  });
  assert.equal(profileUpdate.response.status, 200);

  const outOfScopePartnerUpdate = await request("partner", `/v1/tenancy/partners/${outsidePartnerId}`, "PATCH", {
    contactName: "Must not be saved",
  });
  assert.equal(outOfScopePartnerUpdate.response.status, 404);

  const forbiddenPartnerStatus = await request("partner", `/v1/tenancy/partners/${scopedPartnerId}`, "PATCH", {
    status: "suspended",
  });
  assert.equal(forbiddenPartnerStatus.response.status, 403, JSON.stringify(forbiddenPartnerStatus.body));
  const forbiddenOnboardingApproval = await request("partner", `/v1/tenancy/partners/${scopedPartnerId}`, "PATCH", {
    onboardingStatus: "approved",
  });
  assert.equal(forbiddenOnboardingApproval.response.status, 403, JSON.stringify(forbiddenOnboardingApproval.body));

  const locationUpdate = await request("partner", `/v1/tenancy/locations/${scopedLocationId}`, "PATCH", {
    locationName: "Updated scoped location",
    address: "New scoped address",
  });
  assert.equal(locationUpdate.response.status, 200);

  const outOfScopeLocationUpdate = await request("partner", `/v1/tenancy/locations/${outsideLocationId}`, "PATCH", {
    locationName: "Must not be saved",
  });
  assert.equal(outOfScopeLocationUpdate.response.status, 404);

  const forbiddenReassignment = await request("partner", `/v1/tenancy/locations/${scopedLocationId}`, "PATCH", {
    partnerId: outsidePartnerId,
  });
  assert.equal(forbiddenReassignment.response.status, 403);
});

test("shared service catalog is admin-owned and location assignments persist within partner scope", async () => {
  assert.ok(scopedLocationId);
  assert.ok(outsideLocationId);

  const partnerCatalogCreate = await request("partner", "/v1/tenancy/service-catalog", "POST", {
    code: `TEST-${runId}-DENIED`,
    itemType: "service",
    name: "Partner must not create this",
  });
  assert.equal(partnerCatalogCreate.response.status, 403);

  const createdItems: Array<{ id: string; itemType: string }> = [];
  for (const itemType of ["service", "amenity"] as const) {
    const created = await request("super_admin", "/v1/tenancy/service-catalog", "POST", {
      code: `TEST-${runId}-${itemType.toUpperCase()}`,
      itemType,
      name: `Test ${itemType} ${runId}`,
      description: "Temporary integration fixture",
    });
    assert.equal(created.response.status, 201, JSON.stringify(created.body));
    const item = created.body as { id: string; itemType: string };
    createdItems.push(item);
    testServiceCatalogItemIds.push(item.id);
  }

  const listedCatalog = await request("partner", "/v1/tenancy/service-catalog");
  assert.equal(listedCatalog.response.status, 200);
  assert.ok((listedCatalog.body as Array<{ id: string }>).some(({ id }) => id === createdItems[0]?.id));

  const forbiddenCatalogUpdate = await request(
    "partner",
    `/v1/tenancy/service-catalog/${createdItems[0]?.id}`,
    "PATCH",
    { name: "Partner changed shared name" },
  );
  assert.equal(forbiddenCatalogUpdate.response.status, 403);

  const effectiveFrom = new Date().toISOString().slice(0, 10);
  const assignments = createdItems.map((item) => ({
    catalogItemId: item.id,
    enabled: true,
    effectiveFrom,
    effectiveTo: null,
    status: "active",
  }));
  // The partner's own right is tested in partner-rights; here the service is simply authorized.
  const [scopedSite] = await db.select({ partnerId: locationsTable.partnerId }).from(locationsTable).where(eq(locationsTable.id, scopedLocationId));
  await db.insert(partnerServiceAuthorizationsTable).values({ partnerId: scopedSite!.partnerId!, catalogItemId: createdItems[0]!.id });
  const savedAssignments = await request(
    "partner",
    `/v1/tenancy/locations/${scopedLocationId}/service-assignments`,
    "PUT",
    { assignments },
  );
  assert.equal(savedAssignments.response.status, 200, JSON.stringify(savedAssignments.body));
  const saved = savedAssignments.body as { assignments: Array<{ catalogItemId: string; itemType: string; enabled: boolean }> };
  assert.equal(saved.assignments.length, 2);
  assert.deepEqual(saved.assignments.map(({ itemType, enabled }) => ({ itemType, enabled })), [
    { itemType: "amenity", enabled: true },
    { itemType: "service", enabled: true },
  ]);

  const invalidCalendarDate = await request(
    "partner",
    `/v1/tenancy/locations/${scopedLocationId}/service-assignments`,
    "PUT",
    { assignments: [{ ...assignments[0]!, effectiveFrom: "2026-02-30" }] },
  );
  assert.equal(invalidCalendarDate.response.status, 400);

  const reloaded = await request("partner", `/v1/tenancy/locations/${scopedLocationId}/service-assignments`);
  assert.equal(reloaded.response.status, 200);
  assert.deepEqual(
    (reloaded.body as { assignments: Array<{ catalogItemId: string; effectiveFrom: string }> }).assignments
      .map(({ catalogItemId, effectiveFrom: date }) => ({ catalogItemId, effectiveFrom: date }))
      .sort((a, b) => a.catalogItemId.localeCompare(b.catalogItemId)),
    assignments.map(({ catalogItemId }) => ({ catalogItemId, effectiveFrom })).sort((a, b) => a.catalogItemId.localeCompare(b.catalogItemId)),
  );

  const outsideRead = await request("partner", `/v1/tenancy/locations/${outsideLocationId}/service-assignments`);
  assert.equal(outsideRead.response.status, 404);
  const outsideWrite = await request("partner", `/v1/tenancy/locations/${outsideLocationId}/service-assignments`, "PUT", { assignments });
  assert.equal(outsideWrite.response.status, 404);
  const unknownCatalogItem = await request(
    "partner",
    `/v1/tenancy/locations/${scopedLocationId}/service-assignments`,
    "PUT",
    { assignments: [{ catalogItemId: crypto.randomUUID(), enabled: true, effectiveFrom, status: "active" }] },
  );
  assert.equal(unknownCatalogItem.response.status, 400);

  const cannotSuspendAssignedItem = await request(
    "super_admin",
    `/v1/tenancy/service-catalog/${createdItems[0]?.id}`,
    "PATCH",
    { status: "suspended" },
  );
  assert.equal(cannotSuspendAssignedItem.response.status, 409);

  const disabledAssignments = assignments.map((item) => ({
    ...item,
    enabled: false,
    status: "suspended",
  }));
  const disabled = await request(
    "partner",
    `/v1/tenancy/locations/${scopedLocationId}/service-assignments`,
    "PUT",
    { assignments: disabledAssignments },
  );
  assert.equal(disabled.response.status, 200);

  const suspendCatalogItem = await request(
    "super_admin",
    `/v1/tenancy/service-catalog/${createdItems[0]?.id}`,
    "PATCH",
    { status: "suspended" },
  );
  assert.equal(suspendCatalogItem.response.status, 200);

  const cannotReenableSuspendedItem = await request(
    "partner",
    `/v1/tenancy/locations/${scopedLocationId}/service-assignments`,
    "PUT",
    { assignments: [{ ...assignments[0]!, enabled: true }] },
  );
  assert.equal(cannotReenableSuspendedItem.response.status, 400);
});

test("Super Admin can inspect a partner's stations and completed customer/vehicle visits", async () => {
  assert.ok(scopedPartnerId);
  assert.ok(outsidePartnerId);
  assert.ok(scopedLocationId);
  assert.ok(testVisitId);

  const visibleLocations = await request("partner", "/v1/tenancy/locations");
  assert.equal(visibleLocations.response.status, 200, JSON.stringify(visibleLocations.body));
  const partnerLocations = visibleLocations.body as Array<{ id: string }>;
  assert.ok(partnerLocations.some(({ id }) => id === scopedLocationId));
  assert.ok(!partnerLocations.some(({ id }) => id === outsideLocationId));

  const overview = await request("super_admin", `/v1/tenancy/partners/${scopedPartnerId}/360`);
  assert.equal(overview.response.status, 200, JSON.stringify(overview.body));
  const data = overview.body as {
    partner: { id: string; taxCode: string | null };
    summary: { completedServices: number; uniqueCustomers: number; uniqueVehicles: number };
    locations: Array<{ id: string; completedServices: number; uniqueCustomers: number; uniqueVehicles: number }>;
  };
  assert.equal(data.partner.id, scopedPartnerId);
  assert.equal(data.partner.taxCode, null);
  const location = data.locations.find(({ id }) => id === scopedLocationId);
  assert.ok(location);
  assert.equal(location.completedServices, 1);
  assert.equal(location.uniqueCustomers, 1);
  assert.equal(location.uniqueVehicles, 1);
  assert.ok(data.summary.completedServices >= 1);
  assert.ok(data.summary.uniqueCustomers >= 1);
  assert.ok(data.summary.uniqueVehicles >= 1);

  const history = await request(
    "super_admin",
    `/v1/tenancy/partner-service-history?partnerId=${scopedPartnerId}&locationId=${scopedLocationId}&q=${encodeURIComponent(`Partner 360 customer ${runId}`)}&limit=10&offset=0`,
  );
  assert.equal(history.response.status, 200, JSON.stringify(history.body));
  const page = history.body as { items: Array<{ customerName: string; plateNumber: string; vehicleBrand: string | null }>; total: number };
  assert.equal(page.total, 1);
  assert.equal(page.items[0]?.customerName, `Partner 360 customer ${runId}`);
  assert.equal(page.items[0]?.plateNumber, `360-${runId.slice(0, 6)}`);
  assert.equal(page.items[0]?.vehicleBrand, "Test brand");

  assert.ok(testVisitCompletedAt);
  const completionDate = stationLocalDate(testVisitCompletedAt);
  const filteredHistory = await request(
    "super_admin",
    `/v1/tenancy/partner-service-history?partnerId=${scopedPartnerId}&locationId=${scopedLocationId}&completedFrom=${completionDate}&completedTo=${completionDate}&washMode=manual&limit=10&offset=0`,
  );
  assert.equal(filteredHistory.response.status, 200, JSON.stringify(filteredHistory.body));
  const filteredPage = filteredHistory.body as {
    items: Array<{ visitId: number; washMode: string }>;
    total: number;
  };
  assert.equal(filteredPage.total, 1);
  assert.deepEqual(filteredPage.items.map(({ visitId, washMode }) => ({ visitId, washMode })), [
    { visitId: testVisitId, washMode: "manual" },
  ]);

  const noMatchingMode = await request(
    "super_admin",
    `/v1/tenancy/partner-service-history?partnerId=${scopedPartnerId}&locationId=${scopedLocationId}&completedFrom=${completionDate}&completedTo=${completionDate}&washMode=self`,
  );
  assert.equal(noMatchingMode.response.status, 200, JSON.stringify(noMatchingMode.body));
  assert.equal((noMatchingMode.body as { total: number; items: unknown[] }).total, 0);
  assert.equal((noMatchingMode.body as { items: unknown[] }).items.length, 0);

  const invalidRange = await request(
    "super_admin",
    `/v1/tenancy/partner-service-history?partnerId=${scopedPartnerId}&locationId=${scopedLocationId}&completedFrom=2026-11-23&completedTo=2026-11-22`,
  );
  assert.equal(invalidRange.response.status, 400);

  const partnerHistory = await request(
    "partner",
    `/v1/tenancy/partner-service-history?partnerId=${scopedPartnerId}&locationId=${scopedLocationId}`,
  );
  assert.equal(partnerHistory.response.status, 200, JSON.stringify(partnerHistory.body));
  assert.equal(
    (partnerHistory.body as { items: Array<{ customerName: string }> }).items[0]?.customerName,
    `Partner 360 customer ${runId}`,
  );
  const crossPartnerQuery = await request(
    "partner",
    `/v1/tenancy/partner-service-history?partnerId=${outsidePartnerId}&locationId=${outsideLocationId}`,
  );
  assert.equal(crossPartnerQuery.response.status, 404);
  const crossPartnerLocation = await request(
    "partner",
    `/v1/tenancy/partner-service-history?partnerId=${scopedPartnerId}&locationId=${outsideLocationId}`,
  );
  assert.equal(crossPartnerLocation.response.status, 404);
  const mismatchedStation = await request(
    "super_admin",
    `/v1/tenancy/partner-service-history?partnerId=${outsidePartnerId}&locationId=${scopedLocationId}`,
  );
  assert.equal(mismatchedStation.response.status, 404);
});

test("partner Site 360 returns scoped profile and real performance without exposing another partner", async () => {
  assert.ok(scopedLocationId);
  assert.ok(outsideLocationId);
  assert.ok(scopedPartnerId);

  const site360 = await request("partner", `/v1/tenancy/locations/${scopedLocationId}/site-360`);
  assert.equal(site360.response.status, 200, JSON.stringify(site360.body));
  const data = site360.body as {
    site: {
      id: string;
      partnerId: string;
      partnerName: string;
      locationName: string;
      address: string;
    };
    performance: {
      completedVisits: number;
      uniqueCustomers: number;
      uniqueVehicles: number;
      activeBays: number;
      totalBays: number;
    };
  };
  assert.equal(data.site.id, scopedLocationId);
  assert.equal(data.site.partnerId, scopedPartnerId);
  assert.ok(data.site.partnerName.length > 0);
  assert.equal(data.site.locationName, "Updated scoped location");
  assert.equal(data.site.address, "New scoped address");
  assert.equal(data.performance.completedVisits, 1);
  assert.equal(data.performance.uniqueCustomers, 1);
  assert.equal(data.performance.uniqueVehicles, 1);

  const outsideSite = await request("partner", `/v1/tenancy/locations/${outsideLocationId}/site-360`);
  assert.equal(outsideSite.response.status, 404);
  assert.equal((outsideSite.body as { site?: unknown }).site, undefined);

  const adminSite = await request("super_admin", `/v1/tenancy/locations/${scopedLocationId}/site-360`);
  assert.equal(adminSite.response.status, 200, JSON.stringify(adminSite.body));
});

test("site staff assignment is partner-scoped, role-checked, removable, and audited", async () => {
  assert.ok(scopedLocationId);
  assert.ok(scopedPartnerId);
  const [eligibleUser, unrelatedUser] = await db.insert(appUsersTable).values([
    {
      clerkUserId: `site-staff-${runId}-eligible`,
      email: `site-staff-${runId}@example.test`,
      displayName: `Site staff ${runId}`,
      status: "active",
    },
    {
      clerkUserId: `site-staff-${runId}-unrelated`,
      email: `unrelated-${runId}@example.test`,
      displayName: `Unrelated user ${runId}`,
      status: "active",
    },
  ]).returning({ id: appUsersTable.id });
  testStaffUserIds.push(eligibleUser.id, unrelatedUser.id);
  await db.insert(userDataScopesTable).values({
    userId: eligibleUser.id,
    scopeType: "PARTNER",
    scopeId: scopedPartnerId,
    accessLevel: "MANAGE",
    status: "active",
  });

  const siteStaffPath = `/v1/tenancy/locations/${scopedLocationId}/staff`;
  const initialStaff = await request("partner", siteStaffPath);
  assert.equal(initialStaff.response.status, 200, JSON.stringify(initialStaff.body));
  const initialData = initialStaff.body as {
    staff: Array<{ userId: string }>;
    availableUsers: Array<{ id: string }>;
    roleOptions: Array<{ roleCode: string }>;
  };
  assert.ok(initialData.availableUsers.some((user) => user.id === eligibleUser.id));
  assert.ok(!initialData.availableUsers.some((user) => user.id === unrelatedUser.id));
  assert.ok(initialData.roleOptions.some((role) => role.roleCode === "receptionist"));

  const outsidePartnerAssignment = await request("partner", siteStaffPath, "POST", {
    userId: unrelatedUser.id,
    roleCode: "receptionist",
  });
  assert.equal(outsidePartnerAssignment.response.status, 403);

  const assigned = await request("partner", siteStaffPath, "POST", {
    userId: eligibleUser.id,
    roleCode: "receptionist",
  });
  assert.equal(assigned.response.status, 200, JSON.stringify(assigned.body));
  assert.ok((assigned.body as { staff: Array<{ userId: string; roleCode: string }> }).staff
    .some((user) => user.userId === eligibleUser.id && user.roleCode === "receptionist"));

  const removed = await request(
    "partner",
    `${siteStaffPath}/${eligibleUser.id}`,
    "DELETE",
  );
  assert.equal(removed.response.status, 200, JSON.stringify(removed.body));
  assert.ok(!(removed.body as { staff: Array<{ userId: string }> }).staff
    .some((user) => user.userId === eligibleUser.id));
  const staffAudit = await db.select({ id: auditLogsTable.id }).from(auditLogsTable)
    .where(and(
      eq(auditLogsTable.entityType, "location_staff"),
      eq(auditLogsTable.entityId, scopedLocationId),
    ));
  assert.ok(staffAudit.length >= 2, "Staff assignment and removal should both be auditable.");
});

test("Partner onboarding and site setup remain scoped and template-safe", async () => {
  const organizationResult = await request("super_admin", "/v1/tenancy/organizations", "POST", {
    organizationCode: `TEN-${runId}-ORG`,
    organizationName: "Tenancy test organization",
  });
  assert.equal(organizationResult.response.status, 201);
  const organization = organizationResult.body as { id: string };
  testOrganizationIds.push(organization.id);

  const organizationUpdate = await request(
    "super_admin",
    `/v1/tenancy/organizations/${organization.id}`,
    "PATCH",
    { organizationName: "Updated test organization", status: "suspended" },
  );
  assert.equal(organizationUpdate.response.status, 200);
  assert.equal((organizationUpdate.body as { status: string }).status, "suspended");

  const partnerResult = await request("super_admin", "/v1/tenancy/partners", "POST", {
    organizationId: organization.id,
    partnerCode: `TEN-${runId}-PARTNER`,
    partnerName: "Tenancy test partner",
    taxCode: "9999999999",
  });
  assert.equal(partnerResult.response.status, 201);
  const partner = partnerResult.body as { id: string; taxCode: string | null };
  assert.equal(partner.taxCode, "9999999999");
  testCreatedPartnerIds.push(partner.id);
  const duplicateTaxCode = await request("super_admin", "/v1/tenancy/partners", "POST", {
    organizationId: organization.id,
    partnerCode: `TEN-${runId}-DUPLICATE`,
    partnerName: "Duplicate tax-code test partner",
    taxCode: "9999999999",
  });
  assert.equal(duplicateTaxCode.response.status, 409);
  const invalidTaxCode = await request("super_admin", "/v1/tenancy/partners", "POST", {
    organizationId: organization.id,
    partnerCode: `TEN-${runId}-INVALID`,
    partnerName: "Invalid tax-code test partner",
    taxCode: "12345",
  });
  assert.equal(invalidTaxCode.response.status, 400);
  const partnerUpdate = await request("super_admin", `/v1/tenancy/partners/${partner.id}`, "PATCH", {
    contactName: "Admin contact",
    taxCode: "8888888888",
    status: "suspended",
  });
  assert.equal(partnerUpdate.response.status, 200);
  assert.equal((partnerUpdate.body as { status: string; taxCode: string | null }).status, "suspended");
  assert.equal((partnerUpdate.body as { taxCode: string | null }).taxCode, "8888888888");
  const incompleteSubmission = await request("super_admin", `/v1/tenancy/partners/${partner.id}`, "PATCH", {
    onboardingStatus: "submitted",
  });
  assert.equal(incompleteSubmission.response.status, 400);
  const submittedPartner = await request("super_admin", `/v1/tenancy/partners/${partner.id}`, "PATCH", {
    partnerTypeCode: "FRANCHISE",
    legalEntityName: "Tenancy Test Legal Entity",
    businessRegistrationNumber: `BR-${runId}`,
    registeredAddress: "Test registered address",
    representativeName: "Test Representative",
    representativeTitle: "Director",
    settlementBankName: "Test Bank",
    settlementAccountHolder: "Tenancy Test Legal Entity",
    settlementAccountLast4: "4321",
    settlementBranch: "Test Branch",
    contactName: "Admin contact",
    contactEmail: "partner-test@example.invalid",
    contactPhone: "0901234567",
    onboardingStatus: "submitted",
  });
  assert.equal(submittedPartner.response.status, 200, JSON.stringify(submittedPartner.body));
  assert.equal((submittedPartner.body as { onboardingStatus: string }).onboardingStatus, "submitted");
  assert.equal((submittedPartner.body as { settlementAccountLast4: string }).settlementAccountLast4, "4321");
  assert.equal("settlementAccountNumber" in (submittedPartner.body as Record<string, unknown>), false);
  const approvedPartner = await request("super_admin", `/v1/tenancy/partners/${partner.id}`, "PATCH", {
    onboardingStatus: "approved",
    onboardingReviewNote: "Reviewed test profile",
  });
  assert.equal(approvedPartner.response.status, 200, JSON.stringify(approvedPartner.body));
  assert.equal((approvedPartner.body as { onboardingStatus: string }).onboardingStatus, "approved");
  const partnerAudit = await db.select({ id: auditLogsTable.id }).from(auditLogsTable)
    .where(and(
      eq(auditLogsTable.entityId, partner.id),
      eq(auditLogsTable.entityType, "partner"),
      eq(auditLogsTable.action, "update"),
    )).limit(1);
  assert.ok(partnerAudit.length, "Partner onboarding changes should be auditable.");
  const materialEdit = await request("super_admin", `/v1/tenancy/partners/${partner.id}`, "PATCH", {
    legalEntityName: "Updated Test Legal Entity",
  });
  assert.equal(materialEdit.response.status, 200);
  assert.equal((materialEdit.body as { onboardingStatus: string }).onboardingStatus, "draft");

  const brandResult = await request("super_admin", "/v1/tenancy/brands", "POST", {
    brandCode: `TEN-${runId}-BRAND`,
    brandName: "Tenancy test brand",
  });
  assert.equal(brandResult.response.status, 201);
  const brand = brandResult.body as { id: string };
  testBrandIds.push(brand.id);
  const brandUpdate = await request("super_admin", `/v1/tenancy/brands/${brand.id}`, "PATCH", {
    brandName: "Updated test brand",
    status: "suspended",
  });
  assert.equal(brandUpdate.response.status, 200);
  assert.equal((brandUpdate.body as { status: string }).status, "suspended");

  const regionCode = `TEN-${runId}-REGION`;
  const regionResult = await request("super_admin", "/v1/tenancy/regions", "POST", {
    regionCode,
    regionName: "Tenancy test region",
  });
  assert.equal(regionResult.response.status, 201);
  const region = regionResult.body as { id: string };
  testRegionIds.push(region.id);

  const provinceResult = await request("super_admin", "/v1/tenancy/provinces", "POST", {
    countryId: (await db.select({ id: countriesTable.id }).from(countriesTable)
      .where(eq(countriesTable.countryCode, "VN")).limit(1))[0]?.id,
    regionId: region.id,
    provinceCode: `TEN-${runId}-PROV`,
    provinceName: "Tenancy test province",
  });
  assert.equal(provinceResult.response.status, 201);
  const province = provinceResult.body as { id: string };
  testProvinceIds.push(province.id);

  const countriesResult = await request("super_admin", "/v1/tenancy/countries");
  assert.equal(countriesResult.response.status, 200);
  assert.ok((countriesResult.body as Array<{ countryCode: string }>).some(({ countryCode }) => countryCode === "VN"));

  const districtResult = await request("super_admin", "/v1/tenancy/districts", "POST", {
    provinceId: province.id,
    districtCode: `TEN-${runId}-DIST`,
    districtName: "Tenancy test district",
  });
  assert.equal(districtResult.response.status, 201);
  const district = districtResult.body as { id: string };
  testDistrictIds.push(district.id);
  const listedDistricts = await request("super_admin", `/v1/tenancy/districts?provinceId=${province.id}`);
  assert.equal(listedDistricts.response.status, 200);
  assert.ok((listedDistricts.body as Array<{ id: string }>).some(({ id }) => id === district.id));

  const wardResult = await request("super_admin", "/v1/tenancy/wards", "POST", {
    districtId: district.id,
    wardCode: `TEN-${runId}-WARD`,
    wardName: "Tenancy test ward",
  });
  assert.equal(wardResult.response.status, 201);
  const ward = wardResult.body as { id: string };
  testWardIds.push(ward.id);
  const listedWards = await request("super_admin", `/v1/tenancy/wards?districtId=${district.id}`);
  assert.equal(listedWards.response.status, 200);
  assert.ok((listedWards.body as Array<{ id: string }>).some(({ id }) => id === ward.id));

  const washModelResult = await request("super_admin", "/v1/tenancy/wash-models", "POST", {
    modelCode: `TEN-${runId}-WASH`,
    platformModelCode: "SELF_WASH",
    modelName: "Tenancy test wash model",
    description: "Temporary integration fixture",
  });
  assert.equal(washModelResult.response.status, 201, JSON.stringify(washModelResult.body));
  const washModel = washModelResult.body as { id: string };
  testWashModelIds.push(washModel.id);

  // Sites can only be created for an active, approved partner.
  await db.update(partnersTable).set({ status: "active", onboardingStatus: "approved" }).where(eq(partnersTable.id, scopedPartnerId));
  const locationResult = await request("super_admin", "/v1/tenancy/locations", "POST", {
    partnerId: scopedPartnerId,
    locationCode: `TEN-${runId}-SETUP`,
    locationName: "Location setup integration test",
    washModelId: washModel.id,
    provinceId: province.id,
    districtId: district.id,
    wardId: ward.id,
    address: "123 Integration Test Street, Test Ward",
    googleMapsUrl: "https://maps.google.com/?q=10.5,106.7",
    contactName: "Integration Test Contact",
    contactPhone: "0901234567",
    developmentType: "franchise",
    propertyOwnership: "leased",
    plannedBayCount: 2,
    expectedDailyCapacity: 80,
  });
  assert.equal(locationResult.response.status, 201, JSON.stringify(locationResult.body));
  const location = locationResult.body as { id: string; districtId: string; wardId: string };
  testLocationIds.push(location.id);
  assert.equal(location.districtId, district.id);
  assert.equal(location.wardId, ward.id);

  const partnerSitePayload = {
    partnerId: scopedPartnerId,
    locationCode: `TEN-${runId}-PARTNER-SITE`,
    locationName: "Partner-admin created test site",
    washModelId: washModel.id,
    provinceId: province.id,
    districtId: district.id,
    wardId: ward.id,
    address: "Partner test address",
    googleMapsUrl: "https://maps.google.com/?q=10.6,106.8",
    contactName: "Partner Test Contact",
    contactPhone: "0901234567",
    developmentType: "franchise",
    propertyOwnership: "leased",
    plannedBayCount: 1,
    expectedDailyCapacity: 30,
  };
  // Partners propose new sites (franchise location proposals); creating the site itself is a platform action.
  const partnerDirectCreate = await request("partner", "/v1/tenancy/locations", "POST", partnerSitePayload);
  assert.equal(partnerDirectCreate.response.status, 403, JSON.stringify(partnerDirectCreate.body));
  const partnerCreatedLocation = await request("super_admin", "/v1/tenancy/locations", "POST", partnerSitePayload);
  assert.equal(partnerCreatedLocation.response.status, 201, JSON.stringify(partnerCreatedLocation.body));
  testLocationIds.push((partnerCreatedLocation.body as { id: string }).id);

  const configurationInput = {
    washModels: [{ washModelId: washModel.id, enabled: true, effectiveFrom: new Date().toISOString().slice(0, 10) }],
    operatingHours: Array.from({ length: 7 }, (_, dayOfWeek) => ({
      dayOfWeek,
      opensAt: "08:00",
      closesAt: "18:00",
      isClosed: false,
      effectiveFrom: new Date().toISOString().slice(0, 10),
    })),
    zones: [{ zoneCode: "WASH", zoneName: "Wash area", zoneType: "washing", status: "active" }],
    lanes: [{ laneCode: "ENTRY", laneName: "Entry lane", direction: "entry", status: "active" }],
    bays: [{
      zoneCode: "WASH",
      bayCode: "BAY-01",
      bayName: "Manual bay",
      bayType: "MANUAL_BAY",
      washModelId: washModel.id,
      machineId: null,
      status: "active",
    }],
  };
  const sites = await db.select({ partnerId: locationsTable.partnerId }).from(locationsTable).where(inArray(locationsTable.id, [location.id, outsideLocationId]));
  testPermissionIds.push(...(await db.insert(partnerWashModelPermissionsTable).values([...new Set(sites.flatMap((site) => site.partnerId ?? []))].map((partnerId) => ({ partnerId, platformModelCode: "SELF_WASH" })))
    .returning({ id: partnerWashModelPermissionsTable.id })).map(({ id }) => id));
  const scopedConfigSave = await request(
    "partner",
    `/v1/tenancy/locations/${location.id}/configuration`,
    "PUT",
    configurationInput,
  );
  assert.equal(scopedConfigSave.response.status, 200, JSON.stringify(scopedConfigSave.body));
  const configuration = scopedConfigSave.body as {
    operatingHours: Array<{ dayOfWeek: number }>;
    zones: Array<{ zoneCode: string }>;
    bays: Array<{ bayCode: string }>;
    statusHistory: Array<{ nextStatus: string }>;
  };
  assert.equal(configuration.operatingHours.length, 7);
  assert.equal(configuration.zones[0]?.zoneCode, "WASH");
  assert.equal(configuration.bays[0]?.bayCode, "BAY-01");
  assert.equal(configuration.statusHistory[0]?.nextStatus, "unassigned");

  const vehicleTypeOptions = await request("partner", `/v1/tenancy/locations/${location.id}/model-vehicle-types`);
  assert.equal(vehicleTypeOptions.response.status, 200, JSON.stringify(vehicleTypeOptions.body));
  const modelOptions = (vehicleTypeOptions.body as {
    models: Array<{ washModelId: string; supportedVehicleTypes: Array<{ typeCode: string }>; assignedVehicleTypeCodes: string[] }>;
  }).models;
  assert.equal(modelOptions.length, 1);
  assert.ok(modelOptions[0]!.supportedVehicleTypes.some((item) => item.typeCode === "CAR"));
  const unsupportedVehicleType = await request("partner", `/v1/tenancy/locations/${location.id}/model-vehicle-types`, "PUT", {
    assignments: [{ washModelId: washModel.id, vehicleTypeCodes: ["TRUCK"] }],
  });
  assert.equal(unsupportedVehicleType.response.status, 400);
  const savedVehicleTypes = await request("partner", `/v1/tenancy/locations/${location.id}/model-vehicle-types`, "PUT", {
    assignments: [{ washModelId: washModel.id, vehicleTypeCodes: ["CAR", "MOTORCYCLE"] }],
  });
  assert.equal(savedVehicleTypes.response.status, 200, JSON.stringify(savedVehicleTypes.body));
  assert.deepEqual(
    (savedVehicleTypes.body as { models: Array<{ assignedVehicleTypeCodes: string[] }> }).models[0]?.assignedVehicleTypeCodes.sort(),
    ["CAR", "MOTORCYCLE"],
  );
  const progressSaved = await request("partner", `/v1/tenancy/locations/${location.id}/setup-progress`, "PUT", {
    // Step 1 (site profile) is complete for this site; a later current step leaves unfinished earlier steps blocked.
    currentStep: 4,
  });
  assert.equal(progressSaved.response.status, 200, JSON.stringify(progressSaved.body));
  assert.equal((progressSaved.body as { currentStep: number }).currentStep, 4);
  const progressAudit = await db.select({ id: auditLogsTable.id }).from(auditLogsTable)
    .where(and(
      eq(auditLogsTable.entityId, location.id),
      eq(auditLogsTable.entityType, "site_setup_progress"),
      eq(auditLogsTable.action, "update"),
    )).limit(1);
  assert.ok(progressAudit.length, "Site Setup progress changes should be auditable.");
  const progressReloaded = await request("partner", `/v1/tenancy/locations/${location.id}/setup-progress`);
  assert.equal(progressReloaded.response.status, 200);
  const persistedProgress = progressReloaded.body as { currentStep: number; steps: Array<{ step: number; status: string; summary: string }> };
  assert.equal(persistedProgress.currentStep, 4);
  assert.equal(persistedProgress.steps.length, 10);
  assert.ok(persistedProgress.steps.some((step) => step.status === "blocked" && step.summary.length > 0));
  const outOfScopeProgress = await request("partner", `/v1/tenancy/locations/${outsideLocationId}/setup-progress`);
  assert.equal(outOfScopeProgress.response.status, 404);

  const templateInput = {
    sourceLocationId: location.id,
    templateCode: `TEN-${runId}-SITE`,
    name: "Tenancy test site template",
    description: "Safe operational template fixture",
  };
  const templateV1 = await request("super_admin", "/v1/tenancy/site-configuration-templates", "POST", templateInput);
  assert.equal(templateV1.response.status, 201, JSON.stringify(templateV1.body));
  const firstTemplateId = (templateV1.body as { id: string; version: number; sections: string[] }).id;
  assert.equal((templateV1.body as { version: number }).version, 1);
  assert.ok((templateV1.body as { sections: string[] }).sections.includes("vehicle_types"));
  testTemplateIds.push(firstTemplateId);
  const templateV2 = await request("super_admin", "/v1/tenancy/site-configuration-templates", "POST", templateInput);
  assert.equal(templateV2.response.status, 201, JSON.stringify(templateV2.body));
  const secondTemplateId = (templateV2.body as { id: string; version: number }).id;
  assert.equal((templateV2.body as { version: number }).version, 2);
  testTemplateIds.push(secondTemplateId);
  const [templateRecord] = await db.select({ configuration: siteConfigurationTemplatesTable.configuration })
    .from(siteConfigurationTemplatesTable)
    .where(eq(siteConfigurationTemplatesTable.id, secondTemplateId))
    .limit(1);
  assert.ok(templateRecord);
  assert.deepEqual(
    Object.keys(templateRecord.configuration).sort(),
    ["bays", "lanes", "modelVehicleTypes", "operatingHours", "serviceAssignments", "washModels", "zones"].sort(),
  );
  const templateJson = JSON.stringify(templateRecord.configuration).toLowerCase();
  for (const forbiddenField of ["customerid", "vehicleid", "orderid", "paymentid", "serialnumber", "credential", "payload"]) {
    assert.ok(!templateJson.includes(forbiddenField), `Templates must not copy ${forbiddenField}.`);
  }
  const templatePreview = await request(
    "super_admin",
    `/v1/tenancy/locations/${outsideLocationId}/site-configuration-templates/${secondTemplateId}`,
  );
  assert.equal(templatePreview.response.status, 200, JSON.stringify(templatePreview.body));
  assert.equal((templatePreview.body as { canApply: boolean }).canApply, true);
  const templateApplied = await request(
    "super_admin",
    `/v1/tenancy/locations/${outsideLocationId}/site-configuration-templates/${secondTemplateId}`,
    "POST",
    { confirmApplication: true },
  );
  assert.equal(templateApplied.response.status, 200, JSON.stringify(templateApplied.body));
  const templateAudit = await db.select({ id: auditLogsTable.id }).from(auditLogsTable)
    .where(and(
      eq(auditLogsTable.entityId, secondTemplateId),
      eq(auditLogsTable.entityType, "site_configuration_template"),
      eq(auditLogsTable.action, "apply_template"),
    )).limit(1);
  assert.ok(templateAudit.length, "Template applications should be auditable.");
  const copiedConfiguration = await request("super_admin", `/v1/tenancy/locations/${outsideLocationId}/configuration`);
  assert.equal(copiedConfiguration.response.status, 200);
  const copiedBays = (copiedConfiguration.body as { bays: Array<{ bayCode: string; machineId: number | null }> }).bays;
  assert.equal(copiedBays[0]?.bayCode, "BAY-01");
  assert.equal(copiedBays[0]?.machineId, null);
  const unsafeReapply = await request(
    "super_admin",
    `/v1/tenancy/locations/${outsideLocationId}/site-configuration-templates/${secondTemplateId}`,
    "POST",
    { confirmApplication: true },
  );
  assert.equal(unsafeReapply.response.status, 409);

  const outOfScopeConfig = await request(
    "partner",
    `/v1/tenancy/locations/${outsideLocationId}/configuration`,
  );
  assert.equal(outOfScopeConfig.response.status, 404);
  const outOfScopeConfigSave = await request(
    "partner",
    `/v1/tenancy/locations/${outsideLocationId}/configuration`,
    "PUT",
    configurationInput,
  );
  assert.equal(outOfScopeConfigSave.response.status, 404);

  const statusChange = await request("super_admin", `/v1/tenancy/locations/${location.id}`, "PATCH", {
    status: "maintenance",
    statusReason: "Temporary integration-test status change",
  });
  assert.equal(statusChange.response.status, 200);
  const updatedConfiguration = await request("super_admin", `/v1/tenancy/locations/${location.id}/configuration`);
  assert.equal(updatedConfiguration.response.status, 200);
  const history = (updatedConfiguration.body as { statusHistory: Array<{ nextStatus: string; reason: string }> }).statusHistory;
  assert.ok(history.some((entry) => entry.nextStatus === "maintenance" && entry.reason === "Temporary integration-test status change"));

  const listedProvinces = await request("super_admin", `/v1/tenancy/provinces?regionId=${region.id}`);
  assert.equal(listedProvinces.response.status, 200);
  assert.ok(Array.isArray(listedProvinces.body));
  assert.ok((listedProvinces.body as Array<{ id: string }>).some(({ id }) => id === province.id));

  const update = await request("super_admin", `/v1/tenancy/provinces/${province.id}`, "PATCH", {
    provinceName: "Updated test province",
    status: "suspended",
  });
  assert.equal(update.response.status, 200);
  assert.equal((update.body as { status: string }).status, "suspended");
});

test("vehicle type master validates wash compatibility and is restricted to Super Admin", async () => {
  const activeModels = await db.select({ modelCode: platformWashModelsTable.modelCode })
    .from(platformWashModelsTable)
    .where(eq(platformWashModelsTable.status, "active"))
    .limit(1);
  assert.ok(activeModels[0]?.modelCode, "an active wash model is required for this integration test");
  const typeCode = `TEST-${runId}-SUV`;

  const forbidden = await request("partner", "/v1/tenancy/vehicle-types", "POST", {
    typeCode,
    typeName: "Integration SUV",
    vehicleClass: "car",
    washTypeCode: "CAR",
    bodyStyle: "suv",
    description: "Integration test fixture",
    seatCountMin: 2,
    seatCountMax: 7,
    lengthMm: 4800,
    widthMm: 1900,
    heightMm: 1750,
    maxPayloadKg: null,
    maxGrossWeightKg: 2500,
    supportedWashModels: [activeModels[0].modelCode],
    requiresManualInspection: false,
    oversized: false,
    handlingNotes: "",
    status: "active",
    effectiveFrom: null,
    effectiveTo: null,
    sortOrder: 10,
  });
  assert.equal(forbidden.response.status, 403);

  const created = await request("super_admin", "/v1/tenancy/vehicle-types", "POST", {
    typeCode,
    typeName: "Integration SUV",
    vehicleClass: "car",
    washTypeCode: "CAR",
    bodyStyle: "suv",
    description: "Integration test fixture",
    seatCountMin: 2,
    seatCountMax: 7,
    lengthMm: 4800,
    widthMm: 1900,
    heightMm: 1750,
    maxPayloadKg: null,
    maxGrossWeightKg: 2500,
    supportedWashModels: [activeModels[0].modelCode],
    requiresManualInspection: false,
    oversized: false,
    handlingNotes: "",
    status: "active",
    effectiveFrom: null,
    effectiveTo: null,
    sortOrder: 10,
  });
  assert.equal(created.response.status, 201, JSON.stringify(created.body));
  const profile = created.body as { id: string; typeCode: string };
  testVehicleTypeProfileIds.push(profile.id);
  assert.equal(profile.typeCode, typeCode.toUpperCase());

  const listed = await request("super_admin", "/v1/tenancy/vehicle-types");
  assert.equal(listed.response.status, 200);
  assert.ok((listed.body as Array<{ id: string }>).some(({ id }) => id === profile.id));

  const invalidMapping = await request("super_admin", `/v1/tenancy/vehicle-types/${profile.id}`, "PATCH", {
    vehicleClass: "motorcycle",
  });
  assert.equal(invalidMapping.response.status, 400);

  const updated = await request("super_admin", `/v1/tenancy/vehicle-types/${profile.id}`, "PATCH", {
    status: "suspended",
    oversized: true,
  });
  assert.equal(updated.response.status, 200);
  assert.equal((updated.body as { status: string }).status, "suspended");
  assert.equal((updated.body as { oversized: boolean }).oversized, true);
});
