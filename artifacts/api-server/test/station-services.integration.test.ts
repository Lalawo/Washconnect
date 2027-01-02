import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { and, eq, inArray } from "drizzle-orm";
import {
  appUsersTable, auditLogsTable, branchesTable, db, locationBaysTable, locationServiceAssignmentsTable, locationsTable, locationWashModelsTable, locationZonesTable, organizationsTable, partnersTable,
  partnerServiceAuthorizationsTable, platformWashModelsTable, rolesTable, serviceCatalogItemsTable, servicePricePoliciesTable, servicePriceRecordsTable, siteWashModelVehicleTypesTable, washModelsTable, washModelVehicleTypesTable,
  washServicesTable,
} from "@workspace/db";
import { grantAccess } from "../src/lib/accessGrants";
import { siteLaunchState } from "../src/lib/siteLaunchApproval";
import { syncSiteOperationServices } from "../src/lib/siteOperationServices";
import { bayTakes } from "../src/lib/stationQueue";
import { closedServicesByBay, serviceSlug } from "../src/lib/stationServices";
import { syncBuiltInAccessControl } from "../src/routes/auth";
import servicePricingRouter from "../src/routes/servicePricing";
import stationServicesRouter from "../src/routes/stationServices";
import { makeSiteLaunchReady } from "./support/launchReadySite";

const run = crypto.randomUUID().slice(0, 6).toUpperCase(), TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
type Json = Record<string, any>;
let server: ReturnType<ReturnType<typeof express>["listen"]>, base = "", organizationId = "", locationId = "", branchId = 0, washModelId = "", serviceId = "", cleanup: () => Promise<void> = async () => {};
const users: Record<string, string> = {}, partners: Record<string, string> = {}, bays: string[] = [], CODE = `WASH-${run}`;

async function call(path: string, method = "GET", body?: unknown, as = "root") {
  const response = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", "x-test-user": users[as] ?? "" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  return { status: response.status, body: (text ? JSON.parse(text) : null) as Json };
}
const service = async (as = "root") => ((await call(`/v1/tenancy/locations/${locationId}/service-availability`, "GET", undefined, as)).body.services as Json[]).find((row) => row.catalogItemId === serviceId)!;
const missing = (row: Json) => row.checks.filter((item: Json) => !item.passed).map((item: Json) => item.code);
const price = (values: Json, as = "root") => call("/v1/tenancy/service-pricing", "POST", { catalogItemId: serviceId, scopeType: "platform", scopeId: null, price: 50000, effectiveFrom: TODAY, reason: "Kiểm thử", ...values }, as);
const policy = (values: Json, as = "root") => call("/v1/tenancy/price-policies", "POST", { catalogItemId: serviceId, minPrice: 20000, maxPrice: 200000, reason: "Kiểm thử", ...values }, as);
const settings = (values: Json, as = "root") => call(`/v1/tenancy/locations/${locationId}/service-settings`, "PUT", { catalogItemId: serviceId, bayIds: [], salesChannels: ["kiosk", "counter", "online"], ...values }, as);
const sold = async () => { await syncSiteOperationServices(branchId); const [row] = await db.select().from(washServicesTable).where(and(eq(washServicesTable.branchId, branchId), eq(washServicesTable.code, serviceSlug(CODE)))); return row; };

before(async () => {
  await syncBuiltInAccessControl();
  const [organization] = await db.insert(organizationsTable).values({ organizationCode: `SV-${run}`, organizationName: "Station services" }).returning();
  organizationId = organization!.id;
  for (const key of ["own", "other"]) {
    const [partner] = await db.insert(partnersTable).values({ organizationId, partnerCode: `SV-${key}-${run}`, partnerName: `Partner ${key}`, status: "active", onboardingStatus: "approved" }).returning();
    partners[key] = partner!.id;
  }
  for (const [name, roleCode, scopeType, scopeId] of [["root", "platform_super_admin", "PLATFORM", null], ["second", "platform_super_admin", "PLATFORM", null], ["partner", "partner_admin", "PARTNER", partners.own!], ["other", "partner_admin", "PARTNER", partners.other!]] as const) {
    const [user] = await db.insert(appUsersTable).values({ clerkUserId: `sv-${name}-${run}`, email: `sv-${name}-${run}@station.test`.toLowerCase(), displayName: name, status: "active" }).returning();
    users[name] = user!.id;
    const [role] = await db.select().from(rolesTable).where(eq(rolesTable.roleCode, roleCode));
    await db.transaction((tx) => grantAccess(tx, { userId: user!.id, roleId: role!.id, scopeType, scopeId, accessLevel: "ADMIN", grantedBy: null }));
  }
  const [branch] = await db.insert(branchesTable).values({ name: `Station ${run}`, address: "1 Đường Thử", district: "", city: "", phone: "", openTime: "00:00", closeTime: "23:59" }).returning();
  branchId = branch!.id;
  const [location] = await db.insert(locationsTable).values({ partnerId: partners.own!, locationCode: `SV${run}`, locationName: "Trạm dịch vụ", address: "1 Đường Thử", status: "active", legacyBranchId: branchId }).returning();
  locationId = location!.id;
  const [model] = await db.insert(washModelsTable).values({ modelCode: `SV-${run}`, modelName: "Mô hình thử" }).returning();
  washModelId = model!.id;
  await db.insert(locationWashModelsTable).values({ locationId, washModelId, effectiveFrom: "2020-01-01", assignmentStatus: "active" });
  const [zone] = await db.insert(locationZonesTable).values({ locationId, zoneCode: "Z1", zoneName: "Khu 1", zoneType: "service" }).returning();
  for (const code of ["B1", "B2"]) {
    const [bay] = await db.insert(locationBaysTable).values({ locationId, zoneId: zone!.id, bayCode: code, bayName: `Khoang ${code}`, bayType: "MANUAL_BAY", washModelId }).returning();
    bays.push(bay!.id);
  }
  cleanup = await makeSiteLaunchReady({ locationId, partnerId: partners.own!, washModelId, actorUserId: users.root!, runId: `SV${run}` });
  const [item] = await db.insert(serviceCatalogItemsTable).values({ code: CODE, name: "Rửa thử", itemType: "service" }).returning();
  serviceId = item!.id;
  const app = express();
  app.use(express.json());
  app.use(async (req, res, next) => { const [user] = await db.select().from(appUsersTable).where(eq(appUsersTable.id, String(req.header("x-test-user")))); res.locals.appUser = user; next(); });
  app.use("/api", servicePricingRouter, stationServicesRouter);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

after(async () => {
  await db.delete(servicePricePoliciesTable).where(eq(servicePricePoliciesTable.catalogItemId, serviceId));
  await db.delete(servicePriceRecordsTable).where(eq(servicePriceRecordsTable.catalogItemId, serviceId));
  await db.delete(partnerServiceAuthorizationsTable).where(eq(partnerServiceAuthorizationsTable.partnerId, partners.own!));
  await cleanup();
  await db.delete(serviceCatalogItemsTable).where(eq(serviceCatalogItemsTable.id, serviceId));
  await db.delete(locationBaysTable).where(eq(locationBaysTable.locationId, locationId));
  await db.delete(locationZonesTable).where(eq(locationZonesTable.locationId, locationId));
  await db.delete(locationWashModelsTable).where(eq(locationWashModelsTable.locationId, locationId));
  await db.delete(auditLogsTable).where(inArray(auditLogsTable.userId, Object.values(users)));
  await db.delete(locationsTable).where(eq(locationsTable.id, locationId));
  await db.delete(branchesTable).where(eq(branchesTable.id, branchId));
  const [model] = await db.select().from(washModelsTable).where(eq(washModelsTable.id, washModelId));
  await db.delete(washModelsTable).where(eq(washModelsTable.id, washModelId));
  if (model?.platformModelCode) {
    await db.delete(washModelVehicleTypesTable).where(eq(washModelVehicleTypesTable.platformModelCode, model.platformModelCode));
    await db.delete(platformWashModelsTable).where(eq(platformWashModelsTable.modelCode, model.platformModelCode));
  }
  server.close();
});

test("a service is sold only when every condition holds, and the missing one is named", async () => {
  assert.equal(await sold(), undefined);
  await db.insert(locationServiceAssignmentsTable).values({ locationId, catalogItemId: serviceId, effectiveFrom: "2020-01-01" });
  assert.deepEqual(missing(await service()), ["partner", "price"]);
  await db.insert(partnerServiceAuthorizationsTable).values({ partnerId: partners.own!, catalogItemId: serviceId, effectiveFrom: "2020-01-01" });
  assert.deepEqual(missing(await service()), ["price"]);
  assert.equal(await sold(), undefined);
  assert.equal((await price({ vehiclePrices: { MOTORCYCLE: 20000 } })).status, 201);
  const row = await service();
  assert.deepEqual(missing(row), []);
  assert.equal(row.offers.find((offer: Json) => offer.vehicleTypeCode === "MOTORCYCLE").price, 20000);
  assert.equal(row.offers.find((offer: Json) => offer.vehicleTypeCode === "CAR").price, 50000);
  const product = (await sold())!;
  assert.equal(product.isActive, true);
  assert.equal(product.pricingRules.find((rule) => rule.vehicleType === "motorcycle")?.price, 20000);
  assert.equal(product.pricingRules.find((rule) => rule.vehicleType === "car")?.price, 50000);
  await db.update(partnerServiceAuthorizationsTable).set({ effectiveTo: "2020-02-01" }).where(eq(partnerServiceAuthorizationsTable.catalogItemId, serviceId));
  assert.equal((await sold())!.isActive, false);
  await db.update(partnerServiceAuthorizationsTable).set({ effectiveTo: null }).where(eq(partnerServiceAuthorizationsTable.catalogItemId, serviceId));
});

test("a service runs only in the bays reserved for it", async () => {
  const fingerprint = (await siteLaunchState(locationId))!.fingerprint;
  assert.equal((await settings({ bayIds: [crypto.randomUUID()] })).status, 400);
  assert.equal((await settings({ bayIds: [bays[0]!] }, "other")).status, 404);
  const answer = await settings({ bayIds: [bays[0]!], salesChannels: ["counter"] }, "partner");
  assert.equal(answer.status, 200);
  assert.deepEqual((await service()).offers[0].bayIds, [bays[0]]);
  assert.deepEqual((await sold())!.salesChannels, ["counter"]);
  const closed = await closedServicesByBay(db, locationId), slug = serviceSlug(CODE);
  const bay = (id: string) => ({ vehicleTypes: [], washModel: "SELF_WASH" as const, closedServices: closed(id) });
  assert.equal(bayTakes(bay(bays[0]!), "car", "SELF_WASH", slug), true);
  assert.equal(bayTakes(bay(bays[1]!), "car", "SELF_WASH", slug), false);
  assert.equal(bayTakes(bay(bays[1]!), "car", "SELF_WASH", "another"), true);
  assert.equal((await siteLaunchState(locationId))!.fingerprint, fingerprint, "sales settings do not reopen the launch approval");
  await db.update(locationBaysTable).set({ status: "maintenance" }).where(eq(locationBaysTable.id, bays[0]!));
  assert.deepEqual(missing(await service()), ["bay"]);
  await db.update(locationBaysTable).set({ status: "active" }).where(eq(locationBaysTable.id, bays[0]!));
  await settings({ salesChannels: [] });
  assert.deepEqual(missing(await service()), ["channel"]);
  await settings({});
});

test("the platform sets the range, the partner narrows it, prices outside are refused", async () => {
  assert.equal((await policy({}, "partner")).status, 403);
  assert.equal((await policy({ minPrice: 300000 })).status, 400);
  assert.equal((await policy({})).status, 201);
  assert.equal((await policy({ partnerId: partners.own, minPrice: 10000, maxPrice: 100000 }, "partner")).status, 409);
  assert.equal((await policy({ partnerId: partners.own, minPrice: 30000, maxPrice: null }, "partner")).status, 409);
  assert.equal((await policy({ partnerId: partners.own, minPrice: 30000, maxPrice: 100000 }, "other")).status, 403);
  assert.equal((await policy({ partnerId: partners.own, minPrice: 30000, maxPrice: 100000 }, "partner")).status, 201);

  const asPartner = { scopeType: "partner", scopeId: partners.own }, asStation = { scopeType: "location", scopeId: locationId };
  const refused = await price({ ...asPartner, price: 250000 }, "partner");
  assert.equal(refused.body.code, "PRICE_OUT_OF_RANGE");
  assert.equal((await price({ ...asPartner, price: 150000 }, "partner")).status, 201, "the partner's own range binds its stations, not itself");
  assert.equal((await price({ ...asStation, price: 150000 }, "partner")).status, 409);
  assert.equal((await price({ ...asStation, price: 60000, vehiclePrices: { MOTORCYCLE: 25000 } }, "partner")).status, 409);
  assert.equal((await price({ ...asStation, price: 60000, vehiclePrices: { BICYCLE: 30000 } }, "partner")).status, 400);
  const proposed = await price({ ...asStation, price: 60000, vehiclePrices: { MOTORCYCLE: 30000 } }, "partner");
  assert.equal(proposed.status, 201);
  assert.equal(proposed.body.status, "pending");

  const review = (decision: string) => call(`/v1/tenancy/service-pricing/${proposed.body.id}/review`, "POST", { decision, reason: "Kiểm thử" }, "second");
  const tighter = await policy({ partnerId: partners.own, minPrice: 40000, maxPrice: 100000 }, "partner");
  assert.equal((await review("approve")).body.code, "PRICE_OUT_OF_RANGE", "the range is checked again on approval");
  assert.equal((await call(`/v1/tenancy/price-policies/${tighter.body.id}/retire`, "POST", { reason: "Kiểm thử" }, "other")).status, 404);
  assert.equal((await call(`/v1/tenancy/price-policies/${tighter.body.id}/retire`, "POST", { reason: "Kiểm thử" }, "partner")).status, 200);
  assert.equal((await review("approve")).status, 200);
  const offers = (await service()).offers;
  assert.deepEqual([offers.find((row: Json) => row.vehicleTypeCode === "MOTORCYCLE").price, offers.find((row: Json) => row.vehicleTypeCode === "CAR").price], [30000, 60000]);

  await policy({ vehicleTypeCode: "MOTORCYCLE", minPrice: 10000, maxPrice: 25000 });
  const over = (await service()).offers.find((row: Json) => row.vehicleTypeCode === "MOTORCYCLE");
  assert.ok(over.priceProblem);
  assert.equal(over.available, true, "a price already in use is reported, not switched off");
  const visible = (await call("/v1/tenancy/price-policies", "GET", undefined, "other")).body as unknown as Json[];
  assert.ok(visible.filter((row) => row.catalogItemId === serviceId).every((row) => row.partnerId === null && !row.canEdit));
  assert.equal((await call("/v1/tenancy/price-policies")).body.filter((row: Json) => row.catalogItemId === serviceId && row.status === "retired").length, 2, "earlier ranges stay in the history");
});

test("a launch approval signs the applied price and the prices per vehicle type", async () => {
  const sitePrice = and(eq(servicePriceRecordsTable.catalogItemId, serviceId), eq(servicePriceRecordsTable.scopeType, "location"));
  const approve = async () => {
    const state = (await siteLaunchState(locationId))!;
    await db.insert(auditLogsTable).values({ userId: users.root!, portalType: "super_admin", partnerId: partners.own!, locationId, module: "site_development", entityType: "site_launch", entityId: locationId, action: "approved",
      beforeData: {}, afterData: { note: "", fingerprint: state.fingerprint, checks: [] } });
  };
  const valid = async () => (await siteLaunchState(locationId))!.approvalValid;
  await approve();
  assert.equal(await valid(), true);
  await db.update(servicePriceRecordsTable).set({ price: "70000" }).where(sitePrice);
  assert.equal(await valid(), false);
  await approve();
  assert.equal(await valid(), true);
  await db.update(servicePriceRecordsTable).set({ vehiclePrices: { SUV: 91000 } }).where(sitePrice);
  assert.equal(await valid(), false);
});
