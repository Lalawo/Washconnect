import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  appUsersTable, auditLogsTable, branchesTable, countriesTable, db, deviceConnectionProfilesTable, deviceConnectionTestsTable, deviceCredentialsTable, deviceEventsTable, deviceModelsTable,
  deviceRequirementAssignmentsTable, devicesTable, equipmentManufacturersTable, locationBaysTable, locationsTable, locationWashModelsTable, organizationsTable, partnersTable,
  partnerWashModelPermissionsTable, platformWashModelsTable, provincesTable, regionsTable, resourceProfilesTable, rolesTable, siteDevelopmentTasksTable, siteWashModelVehicleTypesTable,
  stationResourceGenerationsTable, stationResourceItemsTable, washModelsTable,
} from "@workspace/db";
import { grantAccess } from "../src/lib/accessGrants";
import { decryptDeviceSecret } from "../src/lib/deviceSecrets";
import { formatDeviceToken, hashDeviceSecret, newDeviceSecret, tokenPrefix } from "../src/lib/deviceTokens";
import { syncBuiltInAccessControl } from "../src/routes/auth";
import deviceApiRouter from "../src/routes/deviceApi";
import partnerSiteDeleteRouter from "../src/routes/partnerSiteDelete";
import resourceProfilesRouter from "../src/routes/resourceProfiles";
import siteDevelopmentRouter from "../src/routes/siteDevelopment";
import stationResourcesRouter from "../src/routes/stationResources";
import tenancyRouter from "../src/routes/tenancy";

process.env.DEVICE_CREDENTIALS_KEY = randomBytes(32).toString("base64");
const run = crypto.randomUUID().slice(0, 6).toUpperCase();
type Json = Record<string, any>;
let server: ReturnType<ReturnType<typeof express>["listen"]>, base = "", provinceId = "", organizationId = "";
const users: Record<string, string> = {}, partners: Record<string, string> = {}, stations: Record<string, string> = {};
const maker = `MK-${run}`, modelOf = (type: string) => `${type}-${run}`.slice(0, 50);
const TYPES: Record<string, string> = { gateway: "NETWORK_GATEWAY", anpr: "ANPR_CAMERA", overview: "OVERVIEW_CAMERA", controller: "MCU_PLC", safety: "SAFETY_SENSOR", kiosk: "KIOSK" };
const MODELS = ["2W-SW", "4W-SW", "4W-TW"];
const before0: { platform: Array<typeof platformWashModelsTable.$inferSelect>; wash: Array<typeof washModelsTable.$inferSelect> } = { platform: [], wash: [] };

async function call(path: string, method = "GET", body?: unknown, as = "root", token?: string) {
  const response = await fetch(`${base}${path}`, {
    method, headers: { "content-type": "application/json", "x-test-user": users[as] ?? "", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: (text ? JSON.parse(text) : null) as Json };
}
const setup = (operatingModel: string, vehicleTypeCodes: string[], units: Record<string, number>, deviceQuantities: Record<string, number> = {}) => ({
  operatingModel, vehicleTypeCodes, units: Object.entries(units).map(([modelCode, quantity]) => ({ modelCode, quantity })),
  deviceQuantities: Object.entries(deviceQuantities).map(([requirementKey, quantity]) => ({ requirementKey, quantity })),
});
const profile = (code: string, partnerId = partners.own) => ({
  partnerId, locationCode: `${code}${run}`, locationName: `Trạm ${code}`, address: "1 Đường Thử", googleMapsUrl: "https://maps.google.com/?q=10,106", contactName: "Liên hệ", contactPhone: "0900000000",
  provinceId, developmentType: "franchise", propertyOwnership: "leased", plannedBayCount: 2, expectedDailyCapacity: 50, latitude: 10.1, longitude: 106.1,
});
async function create(key: string, input: ReturnType<typeof setup>, requestKey = crypto.randomUUID()) {
  const answer = await call("/v1/tenancy/station-setup", "POST", { requestKey, location: profile(key), setup: input });
  if (answer.body?.locationId) stations[key] = answer.body.locationId;
  return answer;
}
const resources = async (key: string, as = "root") => (await call(`/v1/tenancy/locations/${stations[key]}/resources`, "GET", undefined, as)).body;
const activeItems = (view: Json, kind?: string): Json[] => view.items.filter((item: Json) => item.status === "active" && (!kind || item.kind === kind));
const counts = (view: Json) => activeItems(view).reduce<Record<string, number>>((all, item) => ({ ...all, [item.role ?? item.kind]: (all[item.role ?? item.kind] ?? 0) + 1 }), {});
const pair = (item: Json, values: Json = {}, as = "root") => call(`/v1/installation/items/${item.id}/device`, "PUT", {
  serialNumber: `SN-${item.resourceCode}-${run}`, deviceModelCode: modelOf(item.deviceTypeCode), connection: { protocolCode: "MQTT", host: "10.0.0.5" }, ...values,
}, as);
async function token(deviceId: number) {
  const id = crypto.randomUUID(), secret = newDeviceSecret(), value = formatDeviceToken(id, secret);
  await db.insert(deviceCredentialsTable).values({ id, deviceId, tokenPrefix: tokenPrefix(value), secretHash: hashDeviceSecret(secret) });
  return value;
}

/** A database without imported stations has no province yet. */
async function addProvince() {
  const [country] = await db.select({ id: countriesTable.id }).from(countriesTable).limit(1);
  const [region] = await db.insert(regionsTable).values({ regionCode: `SR-${run}`, regionName: "Vùng thử" }).returning();
  const [row] = await db.insert(provincesTable).values({ regionId: region!.id, countryId: country!.id, provinceCode: `SR-${run}`, provinceName: "Tỉnh thử" }).returning();
  return row!.id;
}

before(async () => {
  await syncBuiltInAccessControl();
  const [organization] = await db.insert(organizationsTable).values({ organizationCode: `SR-${run}`, organizationName: "Station resources" }).returning();
  organizationId = organization!.id;
  const [province] = await db.select({ id: provincesTable.id }).from(provincesTable).where(eq(provincesTable.status, "active")).limit(1);
  provinceId = province?.id ?? await addProvince();
  for (const key of ["own", "other"]) {
    const [partner] = await db.insert(partnersTable).values({ organizationId, partnerCode: `SR-${key}-${run}`, partnerName: `Partner ${key}`, status: "active", onboardingStatus: "approved" }).returning();
    partners[key] = partner!.id;
  }
  // The roadmap's wash models are seeded as drafts; this test needs three of them approved.
  before0.platform = await db.select().from(platformWashModelsTable).where(inArray(platformWashModelsTable.modelCode, MODELS));
  before0.wash = await db.select().from(washModelsTable).where(inArray(washModelsTable.platformModelCode, MODELS));
  await db.update(platformWashModelsTable).set({ status: "active", approvalStatus: "approved" }).where(inArray(platformWashModelsTable.modelCode, MODELS));
  await db.update(washModelsTable).set({ status: "active" }).where(inArray(washModelsTable.platformModelCode, MODELS));
  await db.insert(partnerWashModelPermissionsTable).values(MODELS.map((platformModelCode) => ({ partnerId: partners.own!, platformModelCode, permissionStatus: "active", validFrom: new Date(0) })));
  await db.insert(equipmentManufacturersTable).values({ code: maker, name: "Hãng thử" });
  await db.insert(deviceModelsTable).values(Object.values(TYPES).map((type) => ({ code: modelOf(type), name: `Mẫu ${type}`, deviceTypeCode: type, manufacturerCode: maker, protocolCodes: ["MQTT", "RTSP"] })));
  for (const [name, roleCode, scopeType, scopeId] of [["root", "platform_super_admin", "PLATFORM", null], ["partner", "partner_admin", "PARTNER", partners.own], ["other", "partner_admin", "PARTNER", partners.other]] as const) {
    await addUser(name, roleCode, scopeType, scopeId ?? null);
  }
  const app = express();
  app.use(express.json());
  app.use("/api", deviceApiRouter);
  app.use(async (req, res, next) => {
    const [user] = await db.select().from(appUsersTable).where(eq(appUsersTable.id, String(req.header("x-test-user"))));
    res.locals.appUser = user; next();
  });
  app.use("/api", tenancyRouter, resourceProfilesRouter, stationResourcesRouter, siteDevelopmentRouter, partnerSiteDeleteRouter);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

async function addUser(name: string, roleCode: string, scopeType: string, scopeId: string | null) {
  const [user] = await db.insert(appUsersTable).values({ clerkUserId: `sr-${name}-${run}`, email: `${name}-${run}@station.test`.toLowerCase(), displayName: name, status: "active" }).returning();
  users[name] = user!.id;
  const [role] = await db.select().from(rolesTable).where(eq(rolesTable.roleCode, roleCode));
  await db.transaction((tx) => grantAccess(tx, { userId: user!.id, roleId: role!.id, scopeType: scopeType as "PARTNER", scopeId, accessLevel: "ADMIN", grantedBy: null }));
}

after(async () => {
  const places = Object.values(stations);
  const branches = places.length ? (await db.select({ id: locationsTable.legacyBranchId }).from(locationsTable).where(inArray(locationsTable.id, places))).map((row) => row.id!) : [];
  const devices = branches.length ? (await db.select({ id: devicesTable.id }).from(devicesTable).where(inArray(devicesTable.branchId, branches))).map((row) => row.id) : [];
  const ids = sql.join(places.map((id) => sql`${id}::uuid`), sql`, `);
  if (places.length) {
    await db.update(locationBaysTable).set({ machineId: null }).where(inArray(locationBaysTable.locationId, places));
    await db.execute(sql`delete from device_requirement_assignments where item_id in (select id from station_resource_generation_items where location_id in (${ids}))`);
    await db.execute(sql`update wash_machines set controller_device_id = null where location_id in (${ids})`);
    if (devices.length) for (const table of [deviceConnectionTestsTable, deviceConnectionProfilesTable, deviceCredentialsTable, deviceEventsTable]) await db.delete(table).where(inArray(table.deviceId, devices));
    if (devices.length) await db.delete(devicesTable).where(inArray(devicesTable.id, devices));
    await db.execute(sql`delete from user_data_scopes where scope_type = 'LOCATION' and scope_id::text in (${sql.join(places.map((id) => sql`${id}`), sql`, `)})`);
    const removed = await call("/v1/tenancy/locations/delete", "POST", { ids: places });
    assert.equal(removed.body?.deletedCount, places.length, JSON.stringify(removed.body));
  }
  await db.delete(auditLogsTable).where(inArray(auditLogsTable.userId, Object.values(users)));
  await db.delete(partnerWashModelPermissionsTable).where(inArray(partnerWashModelPermissionsTable.partnerId, Object.values(partners)));
  await db.delete(deviceModelsTable).where(eq(deviceModelsTable.manufacturerCode, maker));
  await db.delete(equipmentManufacturersTable).where(eq(equipmentManufacturersTable.code, maker));
  await db.delete(resourceProfilesTable).where(eq(resourceProfilesTable.code, `T-${run}`));
  for (const row of before0.platform) await db.update(platformWashModelsTable).set({ status: row.status, approvalStatus: row.approvalStatus }).where(eq(platformWashModelsTable.modelCode, row.modelCode));
  for (const row of before0.wash) await db.update(washModelsTable).set({ status: row.status }).where(eq(washModelsTable.id, row.id));
  await db.delete(appUsersTable).where(inArray(appUsersTable.id, Object.values(users)));
  await db.delete(partnersTable).where(inArray(partnersTable.id, Object.values(partners)));
  await db.delete(organizationsTable).where(eq(organizationsTable.id, organizationId));
  server?.close();
});

test("a two-wheel station gets lanes, bays, shared devices and one installation task per device", async () => {
  const input = setup("self_service", ["MOTORCYCLE"], { "2W-SW": 3 }, { "STATION/SITE/KIOSK": 2 });
  const preview = await call("/v1/tenancy/station-setup/preview", "POST", { partnerId: partners.own, locationCode: `M2${run}`, setup: input });
  assert.deepEqual(preview.body.problems, []);
  assert.equal((await create("M2", input)).status, 201);
  const view = await resources("M2");
  assert.equal(view.status, "setup");
  assert.deepEqual(counts(view), { lane: 2, anpr: 2, gateway: 1, kiosk: 2, overview: 1, bay: 3, controller: 3 });
  assert.deepEqual(activeItems(view, "bay").map((item) => item.resourceCode), [1, 2, 3].map((number) => `M2${run}-BAY-2W-0${number}`));
  assert.deepEqual(activeItems(view).map((item) => item.resourceCode).sort(), preview.body.items.map((item: Json) => item.resourceCode).sort(), "the preview is what gets created");
  const bays = await db.select().from(locationBaysTable).where(eq(locationBaysTable.locationId, stations.M2!));
  assert.ok(bays.length === 3 && bays.every((bay) => bay.status === "maintenance" && bay.bayType === "SELF_SERVICE_BAY" && bay.washModelId));
  const tasks = await db.select().from(siteDevelopmentTasksTable).where(eq(siteDevelopmentTasksTable.locationId, stations.M2!));
  assert.equal(tasks.length, 9);
});

test("a four-wheel automatic station gets machines with safety sensors", async () => {
  assert.equal((await create("M4", setup("automatic", ["CAR"], { "4W-TW": 1 }))).status, 201);
  const view = await resources("M4");
  assert.deepEqual(counts(view), { lane: 2, anpr: 2, gateway: 1, kiosk: 1, overview: 1, bay: 1, machine: 1, controller: 1, safety: 1 });
  const machine = activeItems(view, "machine")[0]!, bay = activeItems(view, "bay")[0]!;
  assert.equal(machine.parentId, bay.id);
  assert.ok(activeItems(view).filter((item) => ["controller", "safety"].includes(item.role)).every((item) => item.parentId === machine.id));
});

test("a hybrid station runs several wash models and both vehicle types", async () => {
  assert.equal((await create("HY", setup("hybrid", ["MOTORCYCLE", "CAR"], { "2W-SW": 2, "4W-SW": 1, "4W-TW": 2 }))).status, 201);
  const view = await resources("HY");
  assert.deepEqual(activeItems(view, "bay").map((item) => item.resourceCode.slice(`HY${run}-`.length)).sort(), ["BAY-2W-01", "BAY-2W-02", "BAY-4W-01", "BAY-4W-02", "BAY-4W-03"]);
  assert.equal(counts(view).gateway, 1, "infrastructure is generated once");
  const models = await db.select().from(locationWashModelsTable).where(eq(locationWashModelsTable.locationId, stations.HY!));
  assert.equal(models.length, 3);
  const types = await db.select().from(siteWashModelVehicleTypesTable).where(inArray(siteWashModelVehicleTypesTable.assignmentId, models.map((row) => row.id)));
  assert.deepEqual(types.map((row) => row.vehicleTypeCode).sort(), ["CAR", "CAR", "MOTORCYCLE"]);
});

test("the same request never creates a second station or a second set of resources", async () => {
  const requestKey = crypto.randomUUID(), input = setup("self_service", ["CAR"], { "4W-SW": 1 });
  const answers = await Promise.all([create("ID", input, requestKey), create("ID", input, requestKey)]);
  assert.deepEqual(new Set(answers.map((row) => row.body.locationId)).size, 1, JSON.stringify(answers));
  assert.deepEqual(answers.map((row) => row.body.created).sort(), [false, true]);
  assert.equal((await create("ID", input, requestKey)).body.created, false);
  assert.equal((await call(`/v1/tenancy/locations/${stations.ID}/resources/generate`, "POST", { requestKey: crypto.randomUUID(), setup: input })).body.code, "RESOURCES_EXIST");
  assert.equal((await db.select().from(stationResourceGenerationsTable).where(eq(stationResourceGenerationsTable.locationId, stations.ID!))).length, 1);
  assert.equal(activeItems(await resources("ID"), "bay").length, 1);
});

test("a plan that breaks a rule is refused with the reason and creates nothing", async () => {
  const wrong: Array<[ReturnType<typeof setup>, RegExp]> = [
    [setup("self_service", ["CAR"], { "4W-TW": 1 }), /mô hình vận hành/],
    [setup("self_service", ["CAR"], { "2W-SW": 1 }), /không phục vụ loại xe/],
    [setup("self_service", ["CAR", "MOTORCYCLE"], { "4W-SW": 1 }), /Chưa có mô hình rửa nào phục vụ Xe máy/],
    [setup("automatic", ["CAR"], { "4W-RW": 1 }), /chưa được duyệt/],
    [setup("self_service", ["CAR"], { "4W-SW": 1 }, { "STATION/SITE/KIOSK": 0 }), /cần ít nhất 1/],
  ];
  for (const [input, reason] of wrong) {
    const answer = await call("/v1/tenancy/station-setup", "POST", { requestKey: crypto.randomUUID(), location: profile("NO"), setup: input });
    assert.equal(answer.status, 409);
    assert.match(answer.body.error, reason);
  }
  const foreign = await call("/v1/tenancy/station-setup", "POST", { requestKey: crypto.randomUUID(), location: profile("NO", partners.other), setup: setup("self_service", ["CAR"], { "4W-SW": 1 }) });
  assert.match(foreign.body.error, /chưa được cấp quyền/);
  assert.equal((await db.select().from(locationsTable).where(eq(locationsTable.locationCode, `NO${run}`))).length, 0);
});

test("the wizard only offers models the partner may use", async () => {
  const options = await call(`/v1/tenancy/station-setup/options?partnerId=${partners.own}`);
  assert.equal(options.status, 200);
  const reason = (view: Json, code: string) => view.models.find((row: Json) => row.code === code)?.unavailableReason;
  assert.equal(reason(options.body, "2W-SW"), null);
  assert.ok(reason(options.body, "4W-DW"));
  const other = await call(`/v1/tenancy/station-setup/options?partnerId=${partners.other}`);
  assert.equal(reason(other.body, "2W-SW"), "Đối tác chưa được cấp quyền");
  assert.equal((await call(`/v1/tenancy/station-setup/options?partnerId=${partners.other}`, "GET", undefined, "partner")).status, 404);
  const catalog = await call("/v1/installation/catalog", "GET", undefined, "partner");
  assert.ok(catalog.body.deviceModels.some((row: Json) => row.code === modelOf("KIOSK")));
});

test("partners and technicians only reach their own stations", async () => {
  const input = setup("self_service", ["CAR"], { "4W-SW": 1 });
  assert.equal((await call("/v1/tenancy/station-setup", "POST", { requestKey: crypto.randomUUID(), location: profile("XX"), setup: input }, "partner")).status, 403);
  assert.equal((await call("/v1/tenancy/resource-profiles", "POST", {}, "partner")).status, 403);
  await addUser("technician", "technician", "LOCATION", stations.M4!);
  for (const [as, key, status] of [["partner", "M4", 200], ["other", "M4", 404], ["technician", "M4", 200], ["technician", "M2", 404]] as const) {
    assert.equal((await call(`/v1/tenancy/locations/${stations[key]}/resources`, "GET", undefined, as)).status, status, `${as} ${key}`);
  }
  const list = await call("/v1/installation/stations", "GET", undefined, "technician");
  assert.deepEqual((list.body as unknown as Json[]).map((row) => row.locationId), [stations.M4]);
  const foreignItem = activeItems(await resources("M2")).find((item) => item.role === "gateway")!;
  assert.equal((await pair(foreignItem, {}, "technician")).status, 404);
  assert.equal((await pair(foreignItem, {}, "other")).status, 404);
  assert.equal((await call(`/v1/tenancy/locations/${stations.M4}/resource-changes/preview`, "POST", input, "other")).status, 404);
});

test("pairing checks the device type, protocol, serial number and station", async () => {
  const items = activeItems(await resources("M4"));
  const role = (name: string) => items.find((item) => item.role === name)!;
  const wrongType = await pair(role("gateway"), { deviceModelCode: modelOf("KIOSK") });
  assert.equal(wrongType.body.code, "DEVICE_INCOMPATIBLE");
  assert.equal((await pair(role("gateway"), { connection: { protocolCode: "MODBUS_RTU" } })).body.code, "DEVICE_INCOMPATIBLE");
  assert.equal((await db.select().from(devicesTable).where(eq(devicesTable.serialNumber, `SN-${role("gateway").resourceCode}-${run}`))).length, 0, "a refused device is not registered");

  const gateway = await pair(role("gateway"), {}, "technician");
  assert.equal(gateway.status, 200, JSON.stringify(gateway.body));
  const twice = await pair(role("controller"), { serialNumber: gateway.body.device.serialNumber, deviceModelCode: modelOf("MCU_PLC") });
  assert.equal(twice.status, 409);
  const elsewhere = await pair(activeItems(await resources("M2")).find((item) => item.role === "gateway")!, { serialNumber: gateway.body.device.serialNumber });
  assert.equal(elsewhere.body.code, "SERIAL_TAKEN");

  const camera = await pair(items.find((item) => item.role === "anpr")!, { connection: { protocolCode: "RTSP", host: "192.168.1.20", port: 554, username: "admin", password: "s3cret-cam" } });
  assert.equal(camera.body.device.hasSecret, true);
  assert.ok(!JSON.stringify(camera.body).includes("s3cret-cam") && !JSON.stringify(await resources("M4")).includes("s3cret-cam"));
  const [stored] = await db.select().from(deviceConnectionProfilesTable).where(eq(deviceConnectionProfilesTable.deviceId, camera.body.device.id));
  assert.ok(!stored!.secretCiphertext!.includes("s3cret-cam"));
  assert.equal(decryptDeviceSecret(camera.body.device.id, stored!.secretCiphertext!), "s3cret-cam");
  assert.equal(decryptDeviceSecret(camera.body.device.id + 1, stored!.secretCiphertext!), null);
  const logs = await db.select().from(auditLogsTable).where(eq(auditLogsTable.entityId, stations.M4!));
  assert.ok(!JSON.stringify(logs).includes("s3cret-cam"));

  for (const item of items.filter((row) => row.kind === "device" && !["gateway"].includes(row.role) && row.id !== camera.body.id)) assert.equal((await pair(item)).status, 200);
  const [bay] = await db.select().from(locationBaysTable).where(eq(locationBaysTable.locationId, stations.M4!));
  const controller = activeItems(await resources("M4")).find((item) => item.role === "controller")!;
  assert.equal(bay!.machineId, controller.device.id, "the controller runs its bay");
  const [kiosk] = await db.select().from(devicesTable).where(eq(devicesTable.id, activeItems(await resources("M4")).find((item) => item.role === "kiosk")!.device.id));
  assert.deepEqual(kiosk!.configuration, { kiosk: { mode: "shared", laneCode: `M4${run}-LANE-IN-01`, vehicleTypes: ["car"] } });
});

test("a station is ready only after real answers from every required device", async () => {
  const validate = () => call(`/v1/tenancy/locations/${stations.M4}/resources/validate`, "POST", undefined, "technician");
  const failed = (answer: { body: Json }) => answer.body.checks.filter((row: Json) => !row.passed && row.mandatory).map((row: Json) => row.code);
  process.env.DEVICE_SIMULATOR = "true";
  const first = await validate();
  assert.equal(first.body.passed, false);
  assert.deepEqual(failed(first), ["machines", "connection", "safety"]);
  assert.equal(first.body.status, "setup");

  const items = activeItems(await resources("M4"), "device");
  for (const item of items) {
    const answer = await call(`/v1/installation/items/${item.id}/test`, "POST", { simulate: true }, "technician");
    assert.equal(answer.body.simulatedTest.simulated, true);
    assert.equal(answer.body.realTest, null);
  }
  const simulated = await validate();
  assert.deepEqual(failed(simulated), ["machines", "connection", "safety"]);
  assert.match(simulated.body.checks.find((row: Json) => row.code === "connection").detail, /mô phỏng/);

  const gateway = items.find((item) => item.role === "gateway")!, safety = items.find((item) => item.role === "safety")!;
  const silent = await call(`/v1/installation/items/${safety.id}/test`, "POST", {}, "technician");
  assert.equal(silent.body.realTest.passed, false, "no signal is a failure");
  const task = async (item: Json) => (await db.select().from(siteDevelopmentTasksTable).where(and(eq(siteDevelopmentTasksTable.locationId, stations.M4!), eq(siteDevelopmentTasksTable.code, item.resourceCode))))[0]!;
  const pending = await task(safety);
  assert.equal(pending.status, "in_progress");
  assert.equal((await call(`/v1/franchise/site-development/tasks/${pending.id}`, "PATCH", { status: "completed" }, "partner")).body.code, "INSTALLATION_TASK_AUTOMATIC");

  const key = await token(gateway.device.id), cameraKey = await token(items.find((item) => item.role === "anpr")!.device.id);
  assert.equal((await call("/device/station/devices", "GET", undefined, "", cameraKey)).status, 403);
  const reachable = await call("/device/station/devices", "GET", undefined, "", key);
  assert.equal(reachable.body.length, items.length - 1);
  assert.ok((reachable.body as unknown as Json[]).some((row) => row.password === "s3cret-cam"));
  assert.equal((await call("/device/heartbeat", "POST", { status: "online" }, "", key)).status, 200);
  assert.equal((await call(`/v1/installation/items/${gateway.id}/test`, "POST", {}, "technician")).body.realTest.passed, true);

  const machine = activeItems(await resources("M4"), "machine")[0]!;
  assert.equal((await call(`/v1/installation/items/${machine.id}/machine`, "PUT", { serialNumber: `MC-${run}`, machineModelCode: null }, "technician")).body.machine.serialNumber, `MC-${run}`);
  const report = (safetyOk: boolean) => call("/device/station/connection-tests", "POST", {
    results: [...items.filter((item) => item !== gateway).map((item) => ({ deviceId: item.device.id, passed: true, latencyMs: 12, ...(item.safetyCritical ? { safetyOk } : {}) })), { deviceId: 999999999, passed: true }],
  }, "", key);
  assert.deepEqual((await report(false)).body, { accepted: items.length - 1, unknown: [999999999] });
  assert.deepEqual(failed(await validate()), ["safety"], "an answering sensor that is not safe does not pass");
  assert.equal((await task(safety)).status, "in_progress");
  await report(true);
  assert.equal((await task(safety)).status, "completed");
  const passed = await validate();
  assert.equal(passed.body.passed, true, JSON.stringify(passed.body.checks));
  assert.equal(passed.body.status, "ready");
  const [bay] = await db.select().from(locationBaysTable).where(eq(locationBaysTable.locationId, stations.M4!));
  assert.equal(bay!.status, "active");
  assert.equal((await call(`/v1/tenancy/locations/${stations.M4}`, "PATCH", { status: "active", statusReason: "Mở" })).body.code, "SITE_LAUNCH_NOT_APPROVED", "ready is not open");

  const removed = await call(`/v1/installation/items/${safety.id}/unpair`, "POST", { reason: "Cảm biến hỏng" }, "technician");
  assert.equal(removed.body.device, null);
  assert.equal((await resources("M4")).status, "setup", "losing a required device closes the readiness");
});

test("resources change only through an approved request and keep their history", async () => {
  const path = `/v1/tenancy/locations/${stations.HY}/resource-changes`;
  const next = setup("hybrid", ["MOTORCYCLE", "CAR"], { "2W-SW": 1, "4W-SW": 2, "4W-TW": 2 }, { "STATION/SITE/KIOSK": 2 });
  const preview = await call(`${path}/preview`, "POST", next, "partner");
  const list = (change: string) => preview.body.diff.filter((row: Json) => row.change === change).map((row: Json) => row.itemKey).sort();
  assert.deepEqual(list("added"), ["4W-SW/2/BAY/1", "4W-SW/2/BAY/1/CONTROLLER/1", "STATION/SITE/KIOSK/2"]);
  assert.deepEqual(list("removed"), ["2W-SW/2/BAY/1", "2W-SW/2/BAY/1/CONTROLLER/1"]);
  const same = (await resources("HY")).setup;
  assert.equal((await call(path, "POST", { setup: same, reason: "Không đổi" }, "partner")).body.code, "NO_CHANGE");
  const sent = await call(path, "POST", { setup: next, reason: "Đổi một khoang" }, "partner");
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  assert.equal((await call(path, "POST", { setup: next, reason: "Gửi lại" }, "partner")).body.code, "CHANGE_PENDING");
  assert.equal(activeItems(await resources("HY"), "bay").length, 5, "nothing changes before approval");
  const decide = (action: string, as = "root") => call(`/v1/tenancy/resource-changes/${sent.body.id}/decision`, "POST", { action }, as);
  assert.equal((await decide("apply", "partner")).status, 403);
  assert.equal((await decide("apply", "other")).status, 404);
  const controller = activeItems(await resources("HY"), "device").find((item) => item.itemKey === "2W-SW/2/BAY/1/CONTROLLER/1")!;
  const paired = await pair(controller);
  assert.equal((await decide("apply")).body.status, "applied");
  assert.equal((await decide("apply")).body.code, "INVALID_STATUS");
  const view = await resources("HY");
  assert.equal(view.version, 2);
  assert.deepEqual(activeItems(view, "bay").map((item) => item.resourceCode.slice(`HY${run}-`.length)).sort(), ["BAY-2W-01", "BAY-4W-01", "BAY-4W-02", "BAY-4W-03", "BAY-4W-04"], "a new bay gets a new number");
  const gone = view.items.find((item: Json) => item.itemKey === "2W-SW/2/BAY/1");
  assert.equal(gone.status, "removed");
  const [assignment] = await db.select().from(deviceRequirementAssignmentsTable).where(eq(deviceRequirementAssignmentsTable.deviceId, paired.body.device.id));
  assert.equal(assignment!.status, "ended");
  const [task] = await db.select().from(siteDevelopmentTasksTable).where(and(eq(siteDevelopmentTasksTable.locationId, stations.HY!), eq(siteDevelopmentTasksTable.code, controller.resourceCode)));
  assert.equal(task!.status, "cancelled");
  const [removedItem] = await db.select().from(stationResourceItemsTable).where(eq(stationResourceItemsTable.id, gone.id));
  const [bay] = await db.select().from(locationBaysTable).where(eq(locationBaysTable.id, removedItem!.bayId!));
  assert.equal(bay!.status, "suspended");
});

test("profiles are versioned and an approved version never changes", async () => {
  const requirement = { requirementKey: "CONTROLLER", name: "Bộ điều khiển", deviceTypeCode: "MCU_PLC", role: "controller", quantity: 1, adjustable: false, required: true, safetyCritical: false, protocolCodes: [], deviceModelCodes: [], capabilities: [], notes: "" };
  const input = {
    code: `T-${run}`, name: "Khoang thử", scope: "wash_model", platformModelCode: "2W-HAW", description: "",
    items: [{ itemKey: "BAY", kind: "bay", name: "Khoang", parentKey: null, vehicleTypeCode: "MOTORCYCLE", bayType: "MANUAL_BAY", laneDirection: null, machineTypeCode: null, quantity: 1, capacity: 1, requirements: [requirement] }],
  };
  const path = "/v1/tenancy/resource-profiles";
  const draft = await call(path, "POST", input);
  assert.equal(draft.status, 201, JSON.stringify(draft.body));
  assert.equal((await call(path, "POST", input)).status, 409, "one draft at a time");
  assert.equal((await call(path, "POST", { ...input, items: [{ ...input.items[0], requirements: [{ ...requirement, deviceTypeCode: "NOPE" }] }] })).status, 400);
  assert.equal((await call(`${path}/${draft.body.id}`, "PUT", { ...input, name: "Khoang thử 2" })).body.name, "Khoang thử 2");
  assert.equal((await call(`${path}/${draft.body.id}/decision`, "POST", { action: "approve" })).body.status, "approved");
  assert.equal((await call(`${path}/${draft.body.id}`, "PUT", input)).status, 409);
  assert.equal((await call(`${path}/${draft.body.id}`, "DELETE")).status, 409);
  const second = await call(path, "POST", input);
  assert.equal(second.body.version, 2);
  await call(`${path}/${second.body.id}/decision`, "POST", { action: "approve" });
  const list = (await call(path)).body as unknown as Json[];
  assert.deepEqual(list.filter((row) => row.code === input.code).map((row) => [row.version, row.status]), [[2, "approved"], [1, "retired"]]);
});
