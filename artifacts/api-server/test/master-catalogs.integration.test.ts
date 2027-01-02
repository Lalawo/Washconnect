import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { and, eq, inArray, like, or } from "drizzle-orm";
import {
  appUsersTable,
  auditLogsTable,
  branchesTable,
  db,
  deviceEventsTable,
  deviceModelsTable,
  devicesTable,
  equipmentManufacturersTable,
  locationServiceAssignmentsTable,
  locationsTable,
  locationWashModelsTable,
  organizationsTable,
  partnersTable,
  partnerServiceAuthorizationsTable,
  partnerWashModelPermissionsTable,
  platformWashModelsTable,
  platformWashModelVersionsTable,
  rolesTable,
  serviceCatalogItemsTable,
  siteWashModelVehicleTypesTable,
  vehicleTypeProfilesTable,
  vehicleTypesTable,
  washModelServiceCompatibilitiesTable,
  washModelsTable,
  washModelVehicleTypesTable,
} from "@workspace/db";
import { grantAccess } from "../src/lib/accessGrants";
import { bayWashModel } from "../src/lib/washWorkflow";
import { syncBuiltInAccessControl } from "../src/routes/auth";
import devicesRouter from "../src/routes/devices";
import locationConfigurationRouter from "../src/routes/locationConfiguration";
import masterCatalogsRouter from "../src/routes/masterCatalogs";
import vehicleTypeProfilesRouter from "../src/routes/vehicleTypeProfiles";
import washModelsRouter from "../src/routes/washModels";

const run = crypto.randomUUID().slice(0, 8).toUpperCase();
const typeCode = `TRIKE-${run}`, modelCode = `TRI-${run}`, groupCode = `GRP-${run}`, maker = `MK-${run}`, deviceModel = `DM-${run}`;
const catalogs = "/v1/tenancy/master-catalogs", models = "/v1/tenancy/platform-wash-models";
type Json = Record<string, any>;

let server: ReturnType<ReturnType<typeof express>["listen"]>;
let base = "", organizationId = "", partnerId = "", locationId = "", branchId = 0;
const users: Record<string, string> = {};
const services: Record<string, string> = {};

async function call(path: string, method = "GET", body?: unknown, as = "root") {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", "x-test-user": users[as]! },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: (text ? JSON.parse(text) : null) as Json };
}
const list = async (catalog: string) => (await call(`${catalogs}/${catalog}`)).body as unknown as Json[];

before(async () => {
  await syncBuiltInAccessControl();
  const [organization] = await db.insert(organizationsTable).values({ organizationCode: `MST-${run}`, organizationName: "Master catalog test" }).returning();
  organizationId = organization!.id;
  const [partner] = await db.insert(partnersTable).values({ organizationId, partnerCode: `MST-${run}`, partnerName: "Master partner" }).returning();
  partnerId = partner!.id;
  const [branch] = await db.insert(branchesTable).values({ name: `Master ${run}`, address: "Test" }).returning();
  branchId = branch!.id;
  const [location] = await db.insert(locationsTable).values({ partnerId, legacyBranchId: branchId, locationCode: `MST-${run}`, locationName: "Master station", address: "A", status: "active" }).returning();
  locationId = location!.id;
  for (const key of ["fits", "other", "open", "old"]) {
    const [service] = await db.insert(serviceCatalogItemsTable).values({ code: `MST-${key.toUpperCase()}-${run}`, name: `Service ${key}`, itemType: "service" }).returning();
    services[key] = service!.id;
  }
  for (const [name, roleCode, scopeType, scopeId] of [["root", "platform_super_admin", "PLATFORM", null], ["partner", "partner_admin", "PARTNER", partnerId]] as const) {
    const [user] = await db.insert(appUsersTable).values({ clerkUserId: `master-${name}-${run}`, email: `${name}-${run}@master.test`.toLowerCase(), displayName: name, status: "active" }).returning();
    users[name] = user!.id;
    const [role] = await db.select().from(rolesTable).where(eq(rolesTable.roleCode, roleCode));
    await db.transaction((tx) => grantAccess(tx, { userId: user!.id, roleId: role!.id, scopeType, scopeId, accessLevel: "ADMIN", grantedBy: null }));
  }
  const app = express();
  app.use(express.json());
  app.use(async (req, res, next) => {
    const [user] = await db.select().from(appUsersTable).where(eq(appUsersTable.id, String(req.header("x-test-user"))));
    res.locals.appUser = user;
    next();
  });
  app.use("/api", masterCatalogsRouter, vehicleTypeProfilesRouter, washModelsRouter, locationConfigurationRouter, devicesRouter);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

after(async () => {
  server?.close();
  const codes = [modelCode, groupCode];
  await db.delete(auditLogsTable).where(or(inArray(auditLogsTable.userId, Object.values(users)), like(auditLogsTable.entityId, `%${run}%`)));
  const devices = (await db.select({ id: devicesTable.id }).from(devicesTable).where(eq(devicesTable.branchId, branchId))).map((row) => row.id);
  if (devices.length) await db.delete(deviceEventsTable).where(inArray(deviceEventsTable.deviceId, devices));
  await db.delete(devicesTable).where(eq(devicesTable.branchId, branchId));
  await db.delete(deviceModelsTable).where(eq(deviceModelsTable.code, deviceModel));
  await db.delete(equipmentManufacturersTable).where(eq(equipmentManufacturersTable.code, maker));
  await db.delete(locationServiceAssignmentsTable).where(eq(locationServiceAssignmentsTable.locationId, locationId));
  const assignments = (await db.select({ id: locationWashModelsTable.id }).from(locationWashModelsTable).where(eq(locationWashModelsTable.locationId, locationId))).map((row) => row.id);
  if (assignments.length) await db.delete(siteWashModelVehicleTypesTable).where(inArray(siteWashModelVehicleTypesTable.assignmentId, assignments));
  await db.delete(locationWashModelsTable).where(eq(locationWashModelsTable.locationId, locationId));
  await db.delete(washModelServiceCompatibilitiesTable).where(inArray(washModelServiceCompatibilitiesTable.platformModelCode, codes));
  await db.delete(washModelVehicleTypesTable).where(inArray(washModelVehicleTypesTable.platformModelCode, codes));
  await db.delete(platformWashModelVersionsTable).where(inArray(platformWashModelVersionsTable.modelCode, codes));
  await db.delete(washModelsTable).where(inArray(washModelsTable.platformModelCode, codes));
  await db.delete(platformWashModelsTable).where(eq(platformWashModelsTable.modelCode, modelCode));
  await db.delete(platformWashModelsTable).where(eq(platformWashModelsTable.modelCode, groupCode));
  await db.delete(vehicleTypeProfilesTable).where(eq(vehicleTypeProfilesTable.washTypeCode, typeCode));
  await db.delete(vehicleTypesTable).where(eq(vehicleTypesTable.typeCode, typeCode));
  await db.delete(partnerServiceAuthorizationsTable).where(eq(partnerServiceAuthorizationsTable.partnerId, partnerId));
  await db.delete(serviceCatalogItemsTable).where(inArray(serviceCatalogItemsTable.id, Object.values(services)));
  await db.delete(partnerWashModelPermissionsTable).where(eq(partnerWashModelPermissionsTable.partnerId, partnerId));
  await db.delete(appUsersTable).where(inArray(appUsersTable.id, Object.values(users)));
  await db.delete(locationsTable).where(eq(locationsTable.id, locationId));
  await db.delete(branchesTable).where(eq(branchesTable.id, branchId));
  await db.delete(partnersTable).where(eq(partnersTable.id, partnerId));
  await db.delete(organizationsTable).where(eq(organizationsTable.id, organizationId));
});

test("the starting catalogs follow the roadmap and the ten standard models wait for approval", async () => {
  const types = await list("vehicle-types");
  for (const [code, standard] of [["MOTORCYCLE", "2W"], ["CAR", "4W"], ["OTHER", "OTHER"]]) {
    assert.equal(types.find((type) => type.code === code)?.attributes.standardCode, standard);
  }
  const rows = await db.select().from(platformWashModelsTable).where(or(like(platformWashModelsTable.modelCode, "2W-%"), like(platformWashModelsTable.modelCode, "4W-%")));
  assert.deepEqual(rows.map((row) => row.modelCode).sort(), ["2W-AW", "2W-HAW", "2W-SW", "4W-AW", "4W-CW", "4W-DW", "4W-HW", "4W-RW", "4W-SW", "4W-TW"]);
  assert.equal(rows.find((row) => row.modelCode === "4W-AW")!.isSelectable, false);
  const [haw] = rows.filter((row) => row.modelCode === "2W-HAW");
  if (haw!.status === "draft" && !haw!.operatingMethod) assert.equal((await call(`${models}/2W-HAW/approve`, "POST")).status, 400, "an undefined model cannot be approved");
});

test("partners read the catalogs and only the platform administrator changes them", async () => {
  assert.equal((await call(`${catalogs}/protocols`, "GET", undefined, "partner")).status, 200);
  assert.equal((await call(`${catalogs}/protocols`, "POST", { code: `P-${run}`, name: "No right" }, "partner")).status, 403);
  assert.equal((await call(`${catalogs}/protocols/MQTT`, "PATCH", { status: "suspended" }, "partner")).status, 403);
  assert.equal((await call("/v1/tenancy/service-compatibility-review", "GET", undefined, "partner")).status, 403);
  assert.equal((await call(`${catalogs}/nothing`)).status, 404);
});

test("a vehicle type is created, edited, suspended and used again, never deleted", async () => {
  assert.equal((await call(`${catalogs}/vehicle-types`, "POST", { code: "lower case", name: "x" })).status, 400);
  assert.equal((await call(`${catalogs}/vehicle-types`, "POST", { code: typeCode, name: "Xe ba bánh" })).status, 400, "the price group is required");
  const created = await call(`${catalogs}/vehicle-types`, "POST", { code: typeCode, name: "Xe ba bánh", attributes: { operationalClass: "commercial", categoryName: "Khác", standardCode: "3W" + run.slice(0, 4) } });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal((await call(`${catalogs}/vehicle-types`, "POST", { code: typeCode, name: "Trùng", attributes: { operationalClass: "car" } })).status, 409);
  assert.equal((await call(`${catalogs}/vehicle-types/${typeCode}`, "PATCH", { attributes: { operationalClass: "car" } })).status, 400, "the price group is settled");
  assert.equal((await call(`${catalogs}/vehicle-types/${typeCode}`, "PATCH", { attributes: { address: "10.0.0.1" } })).status, 400, "unknown fields are refused");
  assert.equal((await call(`${catalogs}/vehicle-types/${typeCode}`, "PATCH", { name: "Xe ba bánh chở hàng" })).body.name, "Xe ba bánh chở hàng");
  assert.equal((await call(`${catalogs}/vehicle-types/${typeCode}`, "PATCH", { status: "suspended" })).body.status, "suspended");
  assert.equal((await call(`${catalogs}/vehicle-types/${typeCode}`, "PATCH", { status: "active" })).body.status, "active");
  const removal = await fetch(`${base}${catalogs}/vehicle-types/${typeCode}`, { method: "DELETE", headers: { "x-test-user": users.root! } });
  assert.equal(removal.status, 404, "there is no delete");
  const logs = await db.select().from(auditLogsTable).where(and(eq(auditLogsTable.entityType, "master_catalog"), eq(auditLogsTable.entityId, `vehicle-types:${typeCode}`)));
  assert.equal(logs.length, 4);
  const profile = { typeCode: `TP-${run}`, typeName: "Ba gác", vehicleClass: "commercial", washTypeCode: typeCode, bodyStyle: "other", description: "", seatCountMin: null, seatCountMax: null, lengthMm: null, widthMm: null, heightMm: null, maxPayloadKg: null, maxGrossWeightKg: null, supportedWashModels: ["SELF_WASH"], requiresManualInspection: false, oversized: false, handlingNotes: "", status: "active", effectiveFrom: null, effectiveTo: null, sortOrder: 0 };
  assert.equal((await call("/v1/tenancy/vehicle-types", "POST", { ...profile, vehicleClass: "motorcycle" })).status, 400);
  const saved = await call("/v1/tenancy/vehicle-types", "POST", profile);
  assert.equal(saved.status, 201, JSON.stringify(saved.body));
  assert.equal((await list("vehicle-types")).find((type) => type.code === typeCode)!.usedBy, 1);
});

test("a group of wash models is approved but no station or partner can take it", async () => {
  const group = await call(models, "POST", { modelCode: groupCode, modelName: "Nhóm thử", category: "Khác", operatingMethod: "Nhóm", operationMode: "automatic", isSelectable: false });
  assert.equal(group.status, 201, JSON.stringify(group.body));
  assert.equal((await call(models, "POST", { modelCode: `BAD-${run}`, modelName: "Sai nhóm", category: "Khác", parentModelCode: "SELF_WASH" })).status, 400);
  await call(`${models}/${groupCode}`, "PUT", { vehicleTypes: [{ vehicleTypeCode: typeCode, isSupported: true }] });
  assert.equal((await call(`${models}/${groupCode}/approve`, "POST")).status, 200);
  const [variant] = await db.select().from(washModelsTable).where(eq(washModelsTable.platformModelCode, groupCode));
  assert.equal(variant!.status, "suspended", "station pickers only offer active variants");
  assert.ok(!((await call("/v1/franchise/available-wash-models")).body as unknown as Json[]).some((item) => item.platformModelCode === groupCode));
  assert.notEqual((await call(`/v1/tenancy/partners/${partnerId}/wash-model-permissions`, "POST", { platformModelCode: groupCode, validFrom: "2026-01-01" })).status, 201);
});

test("one wash model serves many services and a station only switches on what it supports", async () => {
  const created = await call(models, "POST", { modelCode, modelName: "Rửa ba bánh", category: "Khác", operatingMethod: "Nhân viên", operationMode: "self_service", parentModelCode: groupCode });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal((await call(`${models}/${groupCode}`, "PATCH", { isSelectable: true })).status, 409, "the group still has a model");
  assert.equal((await call(`${models}/${modelCode}`, "PUT", { vehicleTypes: [{ vehicleTypeCode: "NOT-THERE", isSupported: true }] })).status, 400);
  const configured = await call(`${models}/${modelCode}`, "PUT", {
    vehicleTypes: [{ vehicleTypeCode: typeCode, isSupported: true }, { vehicleTypeCode: "CAR", isSupported: true }],
    serviceCompatibilities: [{ serviceId: services.fits, vehicleTypeCode: typeCode }, { serviceId: services.fits, vehicleTypeCode: "CAR" }, { serviceId: services.other, vehicleTypeCode: "CAR" }, { serviceId: services.old, vehicleTypeCode: "CAR" }],
  });
  assert.equal(configured.status, 200, JSON.stringify(configured.body));
  assert.equal(configured.body.serviceCompatibilities.length, 4);
  assert.equal((await call(`${models}/${modelCode}/approve`, "POST")).status, 200);

  const [variant] = await db.select().from(washModelsTable).where(eq(washModelsTable.platformModelCode, modelCode));
  assert.equal(await bayWashModel(db, { washModelId: variant!.id, bayType: "AUTOMATIC_BAY" }), "SELF_WASH", "the operation mode decides, not the code");
  const [assignment] = await db.insert(locationWashModelsTable).values({ locationId, washModelId: variant!.id, enabled: true, effectiveFrom: "2026-01-01", status: "active", assignmentStatus: "active" }).returning();
  await db.insert(siteWashModelVehicleTypesTable).values({ assignmentId: assignment!.id, vehicleTypeCode: typeCode });
  await db.insert(locationServiceAssignmentsTable).values({ locationId, catalogItemId: services.old!, enabled: true, effectiveFrom: "2026-01-01", status: "active" });

  const path = `/v1/tenancy/locations/${locationId}/service-assignments`;
  await db.insert(partnerServiceAuthorizationsTable).values(Object.values(services).map((catalogItemId) => ({ partnerId, catalogItemId })));
  const item = (key: string) => ({ catalogItemId: services[key], enabled: true, effectiveFrom: "2026-01-01", effectiveTo: null, status: "active" });
  const refused = await call(path, "PUT", { assignments: [item("old"), item("fits"), item("other")] });
  assert.deepEqual([refused.status, refused.body.code], [409, "SERVICE_INCOMPATIBLE"]);
  assert.match(refused.body.error, /Service other/);
  const accepted = await call(path, "PUT", { assignments: [item("old"), item("fits"), item("open")] });
  assert.equal(accepted.status, 200, "a service already offered stays, and a service without rules is not restricted");
  const review = (await call("/v1/tenancy/service-compatibility-review")).body as unknown as Json[];
  assert.deepEqual(review.filter((row) => row.locationId === locationId).map((row) => row.serviceId), [services.old]);

  const blocked = await call(`${catalogs}/vehicle-types/${typeCode}`, "PATCH", { status: "suspended" });
  assert.equal(blocked.status, 409, "the station still serves this vehicle type");
});

test("devices and machines keep separate catalogs and a device takes its words from the catalog", async () => {
  assert.equal((await call(`${catalogs}/machine-types`, "POST", { code: `MT-${run}`, name: "Sai nhóm", attributes: { categoryCode: "CAMERA" } })).status, 400);
  assert.equal((await call(`${catalogs}/device-types`, "POST", { code: `DT-${run}`, name: "Sai nhóm", attributes: { categoryCode: "CAR_MACHINE" } })).status, 400);
  assert.equal((await call(`${catalogs}/manufacturers`, "POST", { code: maker, name: "Hãng thử" })).status, 201);
  const model = await call(`${catalogs}/device-models`, "POST", { code: deviceModel, name: "Cam X1", attributes: { deviceTypeCode: "ANPR_CAMERA", manufacturerCode: maker, protocolCodes: ["RTSP", "ONVIF"] } });
  assert.equal(model.status, 201, JSON.stringify(model.body));
  assert.ok((await list("protocols")).find((row) => row.code === "RTSP")!.usedBy >= 1);
  assert.equal((await call("/devices", "POST", { branchId, deviceType: "x", iotTopic: `t/${run}`, deviceModelCode: "NOT-THERE" })).status, 400);
  const device = await call("/devices", "POST", { branchId, deviceType: "x", iotTopic: `t/${run}`, deviceModelCode: deviceModel });
  assert.equal(device.status, 201, JSON.stringify(device.body));
  assert.deepEqual([device.body.deviceType, device.body.manufacturer, device.body.model], ["Camera biển số", "Hãng thử", "Cam X1"]);
  assert.equal((await call(`${catalogs}/device-models/${deviceModel}`, "PATCH", { status: "suspended" })).status, 200);
  assert.equal((await call(`/devices/${device.body.id}`, "PATCH", { deviceModelCode: deviceModel, firmwareVersion: "2" })).status, 200, "an installed device keeps a retired model");
  assert.equal((await call("/devices", "POST", { branchId, deviceType: "x", iotTopic: `t2/${run}`, deviceModelCode: deviceModel })).status, 400);
});
