import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo, Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import express from "express";
import { and, asc, eq, inArray } from "drizzle-orm";
import {
  appUsersTable, branchesTable, db, deviceConnectionProfilesTable, deviceConnectionTestsTable, deviceCredentialsTable, deviceEventsTable, deviceRequirementAssignmentsTable, devicesTable, locationBaysTable, locationLanesTable, locationsTable,
  locationZonesTable, machineCommandsTable, machineSessionsTable, organizationsTable, partnersTable, pool, rolesTable, stationResourceGenerationsTable, stationResourceItemsTable, vehicleRecognitionResultsTable, washServicesTable,
} from "@workspace/db";
import { StationGateway } from "../../station-gateway/src/gateway";
import { McuSimulator } from "../../station-gateway/src/simulator";
import { syncBuiltInAccessControl } from "../src/routes/auth";
import { grantAccess } from "../src/lib/accessGrants";
import { watchConnections } from "../src/lib/deviceGateway";
import { encryptDeviceSecret } from "../src/lib/deviceSecrets";
import { formatDeviceToken, hashDeviceSecret, newDeviceSecret, tokenPrefix } from "../src/lib/deviceTokens";
import { stationResources } from "../src/lib/stationResources";
import deviceApiRouter, { setSiteGateForTests } from "../src/routes/deviceApi";
import deviceMonitorRouter from "../src/routes/deviceMonitor";
import devicesRouter from "../src/routes/devices";

// The real gateway program and a simulated controller run against the real API: nothing between them is mocked.
type Json = Record<string, any>;
type Who = "kiosk" | "gateway" | "mcu" | "anpr" | "foreign";
const run = randomUUID().slice(0, 6).toUpperCase(), SECRET = `mcu-key-${run}`, CAMERA = `camera-${run}`, SEPAY = `sepay-${run}`, ACCOUNT = "0011003333333", data = mkdtempSync(join(tmpdir(), "gateway-"));
const ids = {} as Record<Who, number>, tokens = {} as Record<Who, string>, users: Record<string, string> = {};
let server: Server, base = "", locationId = "", otherId = "", branchId = 0, mcuPort = 0, txNo = Date.now() % 1e9, apiDown = false;
let gateway: StationGateway, mcu: McuSimulator;

async function call(path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(`${base}/api${path}`, { method, headers: { "content-type": "application/json", ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  return { status: response.status, body: (text ? JSON.parse(text) : null) as Json };
}
const device = (who: Who, path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) => call(`/device${path}`, method, body, { authorization: `Bearer ${tokens[who]}`, ...headers });
const person = (name: string, path: string, method = "GET", body?: unknown) => call(path, method, body, { "x-test-user": users[name]! });
const monitor = async (who = "partner") => (await person(who, `/v1/device-monitor?locationId=${locationId}`)).body;
const send = (type: string, payload?: Json) => person("partner", `/devices/${ids.mcu}/commands`, "POST", { type, ...(payload ? { payload } : {}) });
const events = (...types: string[]) => db.select().from(deviceEventsTable).where(and(eq(deviceEventsTable.deviceId, ids.mcu), inArray(deviceEventsTable.eventType, types))).orderBy(asc(deviceEventsTable.id));
const session = async (visitId: number) => (await db.select().from(machineSessionsTable).where(eq(machineSessionsTable.visitId, visitId)))[0]!;
const command = async (id: string) => (await db.select().from(machineCommandsTable).where(eq(machineCommandsTable.id, id)))[0]!;
const live = async () => (await db.select().from(devicesTable).where(eq(devicesTable.id, ids.mcu)))[0]!;

async function until(what: string, check: () => Promise<unknown> | unknown, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 50))) if (await check()) return;
  assert.fail(`Timed out: ${what}`);
}
async function buy() {
  const made = await device("kiosk", "/visits", "POST", { packageId: "wash", expectedAmount: 50000, vehicleType: "car", plateNumber: `51K${10000 + Math.floor(Math.random() * 89999)}`, plateSource: "manual" }, { "idempotency-key": randomUUID() });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  txNo += 1;
  const paid = await call("/payment-webhooks/sepay", "POST", { id: txNo, gateway: "VCB", transactionDate: "2026-12-29 10:00:00", accountNumber: ACCOUNT, subAccount: "", code: null, content: made.body.code, transferType: "in", description: "", transferAmount: 50000, accumulated: 0, referenceCode: `FT${txNo}` }, { authorization: `Apikey ${SEPAY}` });
  assert.equal(paid.status, 200);
  return made.body.id as number;
}

before(async () => {
  process.env.SEPAY_WEBHOOK_API_KEY = SEPAY;
  process.env.DEVICE_CREDENTIALS_KEY ??= randomBytes(32).toString("base64");
  setSiteGateForTests(async () => true);
  await syncBuiltInAccessControl();
  const [organization] = await db.insert(organizationsTable).values({ organizationCode: `DG-${run}`, organizationName: "Device gateway" }).returning();
  const partners: string[] = [], locations: string[] = [], branches: number[] = [];
  for (const key of ["own", "other"]) {
    const [partner] = await db.insert(partnersTable).values({ organizationId: organization!.id, partnerCode: `DG-${key}-${run}`, partnerName: `Partner ${key}`, status: "active", onboardingStatus: "approved" }).returning();
    const [branch] = await db.insert(branchesTable).values({ name: `Gateway ${key} ${run}`, address: "1 Đường Thử", district: "", city: "", phone: "", openTime: "00:00", closeTime: "23:59" }).returning();
    const [location] = await db.insert(locationsTable).values({
      partnerId: partner!.id, locationCode: `DG${key.slice(0, 2).toUpperCase()}${run}`, locationName: `Trạm ${key}`, address: "1 Đường Thử", status: "active", legacyBranchId: branch!.id,
      developmentProfile: { englishName: "", siteType: "", siteCategory: "", timezone: "Asia/Ho_Chi_Minh", expectedStaffCount: null, contacts: [], holidaySchedule: [], managementNotes: "", bankQr: { bankBin: "970436", accountNumber: ACCOUNT, accountName: "TRAM THU" } } as never,
    }).returning();
    partners.push(partner!.id); locations.push(location!.id); branches.push(branch!.id);
  }
  locationId = locations[0]!; otherId = locations[1]!; branchId = branches[0]!;
  for (const [name, roleCode, scopeType, scopeId] of [["root", "platform_super_admin", "PLATFORM", null], ["partner", "partner_admin", "PARTNER", partners[0]!], ["other", "partner_admin", "PARTNER", partners[1]!]] as const) {
    const [user] = await db.insert(appUsersTable).values({ clerkUserId: `dg-${name}-${run}`, email: `dg-${name}-${run}@station.test`.toLowerCase(), displayName: name, status: "active" }).returning();
    users[name] = user!.id;
    const [role] = await db.select().from(rolesTable).where(eq(rolesTable.roleCode, roleCode));
    await db.transaction((tx) => grantAccess(tx, { userId: user!.id, roleId: role!.id, scopeType, scopeId, accessLevel: "ADMIN", grantedBy: null }));
  }

  mcu = new McuSimulator({ serial: `MCU-${run}`, secret: SECRET, speed: 300 });
  mcuPort = await mcu.start();
  const generations = await db.insert(stationResourceGenerationsTable).values(locations.map((id) => ({ locationId: id, version: 1, requestKey: randomUUID(), input: { operatingModel: "", vehicleTypeCodes: [], units: [], deviceQuantities: [] }, profileVersions: [] }))).returning();
  const add = async (who: Who, station: number, deviceType: string, deviceTypeCode: string | null, role: string | null, configuration: Json = {}, key = false, parentId: string | null = null) => {
    const [row] = await db.insert(devicesTable).values({ branchId: branches[station]!, deviceType, deviceTypeCode, serialNumber: `${who.toUpperCase()}-${run}`, iotTopic: `wc/dg/${run}/${who}`, configuration }).returning();
    ids[who] = row!.id;
    if (role) {
      const [item] = await db.insert(stationResourceItemsTable).values({ locationId: locations[station]!, generationId: generations[station]!.id, parentId, itemKey: who, kind: "device", resourceCode: `${who.toUpperCase()}-01`, name: who, deviceTypeCode, role, safetyCritical: role === "controller" }).returning();
      await db.insert(deviceRequirementAssignmentsTable).values({ itemId: item!.id, deviceId: row!.id });
    }
    if (key) {
      const id = randomUUID(), secret = newDeviceSecret();
      tokens[who] = formatDeviceToken(id, secret);
      await db.insert(deviceCredentialsTable).values({ id, deviceId: row!.id, tokenPrefix: tokenPrefix(tokens[who]), secretHash: hashDeviceSecret(secret) });
    }
  };
  await add("kiosk", 0, "kiosk", "KIOSK", null, { kiosk: { mode: "shared", vehicleTypes: ["car"], ownerInfo: "off" } }, true);
  await add("gateway", 0, "gateway", "NETWORK_GATEWAY", "gateway", {}, true);
  await add("mcu", 0, "wash_machine", "MCU_PLC", "controller", { bay: { sharedQueue: true } });
  const [lane] = await db.insert(locationLanesTable).values({ locationId, laneCode: "LANE-IN", laneName: "Làn vào", direction: "entry" }).returning();
  const [laneItem] = await db.insert(stationResourceItemsTable).values({ locationId, generationId: generations[0]!.id, itemKey: "lane", kind: "lane", resourceCode: "LANE-01", name: "Làn vào", laneDirection: "entry", laneId: lane!.id }).returning();
  await add("anpr", 0, "camera", "ANPR_CAMERA", "anpr", {}, false, laneItem!.id);
  await add("foreign", 1, "wash_machine", "MCU_PLC", "controller");
  await db.insert(deviceConnectionProfilesTable).values([
    { deviceId: ids.mcu, protocolCode: "WC_MCU", host: "127.0.0.1", port: mcuPort, secretCiphertext: encryptDeviceSecret(ids.mcu, SECRET) },
    { deviceId: ids.anpr, protocolCode: "HTTP_API", host: "127.0.0.1", port: 1, username: "cam", secretCiphertext: encryptDeviceSecret(ids.anpr, CAMERA) },
  ]);
  const [zone] = await db.insert(locationZonesTable).values({ locationId, zoneCode: "Z1", zoneName: "Khu 1", zoneType: "service" }).returning();
  await db.insert(locationBaysTable).values({ locationId, zoneId: zone!.id, bayCode: "B1", bayName: "Khoang 1", bayType: "AUTOMATIC_BAY", machineId: ids.mcu });
  await db.insert(washServicesTable).values({ branchId, code: "wash", name: "Rửa", modes: ["automatic"], vehicleTypes: ["car"], pricingRules: [{ vehicleType: "car", mode: "automatic", price: 50000 }] });

  const app = express();
  app.use((_req, res, next) => { if (apiDown) res.status(503).end(); else next(); });
  app.use(express.json());
  app.use(async (req, res, next) => { const id = req.header("x-test-user"); if (id) [res.locals.appUser] = await db.select().from(appUsersTable).where(eq(appUsersTable.id, id)); next(); });
  app.use("/api", deviceApiRouter, devicesRouter, deviceMonitorRouter);
  server = app.listen(0, "127.0.0.1") as unknown as Server;
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  gateway = newGateway();
  await gateway.start();
});
const newGateway = () => new StationGateway({ url: base, key: tokens.gateway, dataDir: data, listenPort: 0, commandEveryMs: 100, statusEveryMs: 400, devicesEveryMs: 500, log: () => {} });
after(async () => { await gateway.stop(); await mcu.stop(); server.close(); rmSync(data, { recursive: true, force: true }); await pool.end(); });

test("the gateway signs in, reaches the controller and reports what it is", async () => {
  await until("controller online", async () => (await live()).liveState?.connected);
  const row = await live();
  assert.deepEqual([row.status, row.simulated, row.gatewayDeviceId, row.firmwareVersion, row.liveState?.machineState], ["online", true, ids.gateway, "1.0.0-sim", "idle"]);
  assert.deepEqual(row.liveState?.safety, { estop: false, interlockOk: true, vehicleInPosition: false });
  await until("connection test", async () => (await db.select().from(deviceConnectionTestsTable).where(eq(deviceConnectionTestsTable.deviceId, ids.mcu))).length);
  const { items } = await stationResources(db, locationId), paired = items.find((item) => item.paired?.device.id === ids.mcu)!;
  assert.equal(paired.realTest, null, "a simulator never proves a device for the installation check");
  assert.ok(paired.simulatedTest?.passed);
  const view = await monitor();
  assert.equal(view.gateway.status, "online");
  const shown = view.devices.find((item: Json) => item.id === ids.mcu);
  assert.deepEqual([shown.link, shown.simulated, shown.blockedReason], ["gateway", true, null]);
  assert.ok(!JSON.stringify(view).includes(SECRET), "the page never carries a connection key");
});

test("a person's command reaches the controller and its answer comes back", async () => {
  const made = await send("test_program", { programId: 1 });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  await until("test done", async () => (await command(made.body.id)).status === "verified");
  assert.ok((await command(made.body.id)).acknowledgedAt);
  const unknown = await send("test_program", { programId: 99 });
  await until("refused", async () => (await command(unknown.body.id)).status === "rejected");
  assert.match((await command(unknown.body.id)).message, /UNKNOWN_PROGRAM/);
  assert.equal((await send("authorize_wash", { visitId: 1 })).status, 400, "nobody can open a bay by hand");
  assert.equal((await person("other", `/devices/${ids.mcu}/commands`, "POST", { type: "request_status" })).status, 404);
});

test("a paid car gets permission, and the controller starts only when the car is in place", async () => {
  const visit = await buy();
  await until("armed", async () => (await live()).liveState?.machineState === "armed");
  assert.equal((await session(visit)).status, "paid", "permission is not a start");
  const permits = mcu.received.filter((item) => item.type === "authorize_wash");
  assert.equal(permits.length, 1, "one permission for one car");
  assert.equal(permits[0]!.payload.visitId, visit);
  mcu.vehicle(true);
  await until("completed", async () => (await session(visit)).status === "completed");
  const washed = await session(visit);
  assert.ok(washed.startedAt && washed.endedAt);
  mcu.vehicle(false);
  assert.ok((await events("wash.started", "wash.completed")).every((event) => event.simulated), "its events are marked as simulated");
});

test("an emergency stop blocks every moving command on the server and in the controller", async () => {
  mcu.estop(true);
  await until("estop seen", async () => (await live()).liveState?.safety?.estop);
  assert.deepEqual([(await live()).status, (await events("machine.estop")).at(-1)?.severity], ["error", "critical"]);
  for (const type of ["test_program", "reset_error"]) {
    const refused = await send(type, { programId: 1 });
    assert.deepEqual([refused.status, refused.body.code], [409, "ESTOP"]);
  }
  assert.match((await monitor()).devices.find((item: Json) => item.id === ids.mcu).blockedReason, /dừng khẩn cấp/);
  // A command that slipped through is still stopped: first when it leaves the server, then by the controller itself.
  const [slipped] = await db.insert(machineCommandsTable).values({ deviceId: ids.mcu, branchId, commandType: "test_program", payload: { programId: 1 }, expiresAt: new Date(Date.now() + 60_000) }).returning();
  await until("dropped", async () => (await command(slipped!.id)).status === "failed");
  assert.ok(!mcu.received.some((item) => item.id === slipped!.id));
  mcu.estop(false);
  await until("released but latched", async () => (await live()).liveState?.machineState === "fault");
  const reset = await send("reset_error");
  assert.equal(reset.status, 201, JSON.stringify(reset.body));
  await until("idle again", async () => (await live()).liveState?.machineState === "idle");
  assert.equal((await live()).status, "online");
  mcu.interlock(false);
  await until("interlock seen", async () => (await live()).liveState?.safety?.interlockOk === false);
  assert.equal((await send("test_program", { programId: 1 })).body.code, "INTERLOCK_OPEN");
  mcu.interlock(true);
  await until("interlock closed", async () => (await live()).liveState?.safety?.interlockOk);
  assert.equal((await events("interlock.opened", "interlock.closed")).length, 2);
});

test("a lost link is logged, drops moving commands, and the wash result arrives after the link is back", async () => {
  const visit = await buy();
  await until("armed", async () => (await live()).liveState?.machineState === "armed");
  mcu.vehicle(true);
  await until("washing", async () => (await session(visit)).status === "washing" || (await session(visit)).status === "completed");
  await mcu.unplug();
  await until("offline", async () => (await live()).liveState?.connected === false);
  assert.ok((await events("device.disconnected")).length);
  const refused = await send("test_program", { programId: 1 });
  assert.deepEqual([refused.status, refused.body.code], [409, "DEVICE_NOT_CONNECTED"]);
  assert.equal((await send("stop_wash")).status, 409, "a stop that cannot arrive is not promised");
  const [waiting] = await db.insert(machineCommandsTable).values({ deviceId: ids.mcu, branchId, commandType: "test_program", payload: { programId: 1 }, expiresAt: new Date(Date.now() + 60_000) }).returning();
  await until("dropped", async () => (await command(waiting!.id)).status === "failed");
  await mcu.start();
  await until("back", async () => (await live()).liveState?.connected, 15_000);
  await until("result", async () => (await session(visit)).status === "completed");
  assert.ok(!mcu.received.some((item) => item.id === waiting!.id), "nothing old runs after a reconnect");
  mcu.vehicle(false);
});

test("messages wait on disk while the server is away and survive a restart of the gateway", async () => {
  const visit = await buy();
  await until("armed", async () => (await live()).liveState?.machineState === "armed");
  apiDown = true;
  mcu.vehicle(true);
  await until("stored", () => gateway.waiting >= 2);
  await gateway.stop();
  gateway = newGateway();
  assert.ok(gateway.waiting >= 2, "read back from disk");
  apiDown = false;
  await gateway.start();
  await until("completed", async () => (await session(visit)).status === "completed");
  await until("outbox empty", () => gateway.waiting === 0);
  mcu.vehicle(false);
});

test("a car that is cancelled loses its permission before the next car gets one", async () => {
  await until("idle", async () => (await live()).liveState?.machineState === "idle");
  const visit = await buy();
  await until("armed", async () => (await live()).liveState?.machineState === "armed");
  await db.update(machineSessionsTable).set({ status: "cancelled", endedAt: new Date() }).where(eq(machineSessionsTable.visitId, visit));
  await until("disarmed", async () => (await live()).liveState?.machineState === "idle");
  assert.ok(mcu.received.some((item) => item.type === "cancel_wash" && item.payload.visitId === visit));
  mcu.vehicle(true);
  assert.notEqual((await session(visit)).status, "washing");
  mcu.vehicle(false);
});

test("a camera behind the gateway sends its reads to the server", async () => {
  const push = (password: string, body: unknown) => fetch(`http://127.0.0.1:${gateway.cameraPort}/cameras/${ids.anpr}/events`, { method: "POST", headers: { authorization: `Basic ${Buffer.from(`cam:${password}`).toString("base64")}` }, body: JSON.stringify(body) });
  const plate = `51H${10000 + Math.floor(Math.random() * 89999)}`;
  assert.equal((await push("wrong", { plate, confidence: 98 })).status, 401);
  assert.equal((await push(CAMERA, { plate })).status, 400);
  assert.equal((await push(CAMERA, { plate, confidence: 98, eventId: randomUUID(), simulated: true })).status, 202);
  await until("read stored", async () => (await db.select().from(vehicleRecognitionResultsTable).where(eq(vehicleRecognitionResultsTable.normalizedPlate, plate)))[0]?.resultPayload?.demoOnly === true);
  await until("sent", () => gateway.waiting === 0);
});

test("a gateway speaks only for its own station, and simulated data needs a test server", async () => {
  const report = (who: Who, deviceId: number, simulated = false) => device(who, "/station/status", "POST", { devices: [{ deviceId, connected: true, machineState: "idle", safety: { estop: false, interlockOk: true }, simulated }] });
  assert.deepEqual((await report("gateway", ids.foreign)).body, { accepted: 0, unknown: [ids.foreign] });
  assert.equal((await report("kiosk", ids.mcu)).status, 403);
  const event = { events: [{ eventId: randomUUID(), type: "wash.completed", visitId: 1, occurredAt: new Date().toISOString() }] };
  for (const [who, target] of [["gateway", ids.foreign], ["gateway", ids.kiosk], ["kiosk", ids.mcu]] as const) assert.equal((await device(who, "/events", "POST", event, { "x-device-id": String(target) })).status, 403);
  const mode = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    assert.equal((await report("gateway", ids.mcu, true)).body.code, "SIMULATOR_DISABLED");
    assert.equal((await device("gateway", "/events", "POST", event, { "x-device-id": String(ids.mcu), "x-device-simulated": "true" })).body.code, "SIMULATOR_DISABLED");
  } finally { process.env.NODE_ENV = mode; }
});

test("the monitor page is limited to the people of the station", async () => {
  assert.equal((await person("other", `/v1/device-monitor?locationId=${locationId}`)).status, 404);
  assert.equal((await person("partner", `/v1/device-monitor?locationId=${otherId}`)).status, 404);
  assert.equal((await person("root", `/v1/device-monitor?locationId=${locationId}`)).status, 200);
  const errors = (await person("partner", `/v1/device-monitor?locationId=${locationId}&severity=error`)).body.events;
  assert.ok(errors.length && errors.every((event: Json) => event.severity === "error"));
});

test("a gateway that goes silent is logged once, and once again when it is back", async () => {
  await gateway.stop();
  const old = new Date(Date.now() - 600_000);
  await db.update(devicesTable).set({ lastOnline: old }).where(inArray(devicesTable.id, [ids.mcu, ids.gateway]));
  await db.update(deviceCredentialsTable).set({ lastUsedAt: old }).where(eq(deviceCredentialsTable.deviceId, ids.gateway));
  await watchConnections(); await watchConnections();
  assert.equal((await events("connection.lost")).length, 1);
  gateway = newGateway();
  await gateway.start();
  await until("reported again", async () => Date.now() - (await live()).lastOnline!.getTime() < 60_000);
  await watchConnections(); await watchConnections();
  assert.equal((await events("connection.restored")).length, 1);
});
