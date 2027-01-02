import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { and, eq, inArray } from "drizzle-orm";
import {
  appUsersTable, auditLogsTable, branchesTable, branchTransactionsTable, configReleaseDevicesTable, db, deviceCredentialsTable, deviceEventsTable, devicesTable, locationBaysTable, locationsTable, locationZonesTable, machineSessionsTable,
  organizationsTable, partnersTable, pool, rolesTable, washOrdersTable, washServicesTable, washVisitsTable,
} from "@workspace/db";
import { syncBuiltInAccessControl } from "../src/routes/auth";
import { grantAccess } from "../src/lib/accessGrants";
import { formatDeviceToken, hashDeviceSecret, newDeviceSecret, tokenPrefix } from "../src/lib/deviceTokens";
import configReleasesRouter from "../src/routes/configReleases";
import deviceApiRouter, { setSiteGateForTests } from "../src/routes/deviceApi";
import networkReportRouter, { downtime } from "../src/routes/networkReport";

type Json = Record<string, any>;
type Who = "k1" | "k2" | "k3" | "gw";
const run = randomUUID().slice(0, 6).toUpperCase(), DAY = 86_400_000;
const users: Record<string, string> = {}, ids = {} as Record<Who | "machine", number>, tokens = {} as Record<Who, string>, partners: string[] = [], locations: string[] = [], branches: number[] = [];
let server: ReturnType<ReturnType<typeof express>["listen"]>, base = "";

async function call(path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  return { status: response.status, body: (text ? JSON.parse(text) : null) as Json };
}
const as = (name: string, path: string, method = "GET", body?: unknown) => call(path, method, body, { "x-test-user": users[name]! });
const beat = async (who: Who, extra: Json = {}) => (await call("/device/heartbeat", "POST", { status: "online", softwareVersion: "test 1", ...extra }, { authorization: `Bearer ${tokens[who]}` })).body;
const config = async (who: Who) => (await call("/device/config", "GET", undefined, { authorization: `Bearer ${tokens[who]}` })).body;
const target = async (releaseId: string, who: Who) => (await db.select().from(configReleaseDevicesTable).where(and(eq(configReleaseDevicesTable.releaseId, releaseId), eq(configReleaseDevicesTable.deviceId, ids[who]))))[0]!;
const draft = (settings: Json, over: Json = {}) => ({ name: `Bản thử ${run}`, notes: "", settings, target: { scope: "partners", partnerIds: [partners[0]], locationIds: [] }, ...over });
const release = async (settings: Json, over: Json = {}) => {
  const made = await as("root", "/v1/config-releases", "POST", draft(settings, over));
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const published = await as("root", `/v1/config-releases/${made.body.id}/publish`, "POST");
  assert.equal(published.status, 200, JSON.stringify(published.body));
  return published.body;
};

let visitNo = 0;
async function wash(station: number, over: { plate?: string; type?: string; amount?: number; discount?: number; payment?: string; status?: string; finishedAt?: Date; wait?: number; service?: number; refund?: number } = {}) {
  const end = over.finishedAt ?? new Date(Date.now() - 3_600_000), started = new Date(end.getTime() - (over.service ?? 600) * 1000), called = new Date(started.getTime() - 30_000), paid = new Date(called.getTime() - (over.wait ?? 120) * 1000), amount = over.amount ?? 50000, payment = over.payment ?? "paid";
  const [visit] = await db.insert(washVisitsTable).values({ publicId: `NO-${run}-${visitNo += 1}`, branchId: branches[station]!, locationId: locations[station]!, plateNumber: over.plate ?? `51K${10000 + visitNo}`, lane: "1", vehicleType: over.type ?? "car", customerName: "", customerKind: "guest", washMode: "automatic", status: "exited", arrivedAt: paid, exitedAt: end, createdAt: paid }).returning();
  const [order] = await db.insert(washOrdersTable).values({ publicId: `NOO-${run}-${visitNo}`, visitId: visit!.id, services: [{ id: "wash", name: "Rửa", price: amount }, { id: "wax", name: "Phủ bóng", price: amount }], totalAmount: String(amount * 2 - (over.discount ?? 0)), discountAmount: String(over.discount ?? 0), paymentMethod: "cash", paymentStatus: payment, createdAt: paid }).returning();
  await db.insert(machineSessionsTable).values({ deviceId: ids.machine, branchId: branches[station]!, locationId: locations[station]!, visitId: visit!.id, orderId: order!.id, status: over.status ?? "completed", serviceCode: "wash", createIdempotencyKey: randomUUID(), paymentExpiresAt: end, paidAt: paid, calledAt: called, startedAt: started, endedAt: end });
  const money = (transactionType: string, value: number) => ({ publicId: `NOT-${run}-${visitNo}-${transactionType}`, branchId: branches[station]!, visitId: visit!.id, orderId: order!.id, transactionType, paymentMethod: "cash", amount: String(value), status: "recorded", createdAt: end });
  if (payment !== "unpaid") await db.insert(branchTransactionsTable).values([money("payment", amount * 2 - (over.discount ?? 0)), ...(over.refund ? [money("refund", -over.refund)] : [])]);
}

before(async () => {
  setSiteGateForTests(async () => true);
  await syncBuiltInAccessControl();
  const [organization] = await db.insert(organizationsTable).values({ organizationCode: `NO-${run}`, organizationName: "Network" }).returning();
  for (const [index, key] of ["own", "other"].entries()) {
    const [partner] = await db.insert(partnersTable).values({ organizationId: organization!.id, partnerCode: `NO-${key}-${run}`, partnerName: `Partner ${key}`, status: "active", onboardingStatus: "approved" }).returning();
    const [branch] = await db.insert(branchesTable).values({ name: `Network ${key} ${run}`, address: "1 Đường Thử", district: "", city: "", phone: "", openTime: "00:00", closeTime: "23:59" }).returning();
    const [location] = await db.insert(locationsTable).values({ partnerId: partner!.id, locationCode: `NO${index}${run}`, locationName: `Trạm ${key}`, address: "1 Đường Thử", status: "active", legacyBranchId: branch!.id,
      developmentProfile: { englishName: "", siteType: "", siteCategory: "", timezone: "Asia/Ho_Chi_Minh", expectedStaffCount: null, contacts: [], holidaySchedule: [], managementNotes: "", bankQr: { bankBin: "970436", accountNumber: "0011004444444", accountName: "TRAM THU" } } as never }).returning();
    partners.push(partner!.id); branches.push(branch!.id); locations.push(location!.id);
  }
  for (const [name, roleCode, scopeType, scopeId] of [["root", "platform_super_admin", "PLATFORM", null], ["partner", "partner_admin", "PARTNER", partners[0]!], ["other", "partner_admin", "PARTNER", partners[1]!]] as const) {
    const [user] = await db.insert(appUsersTable).values({ clerkUserId: `no-${name}-${run}`, email: `no-${name}-${run}@station.test`.toLowerCase(), displayName: name, status: "active" }).returning();
    users[name] = user!.id;
    const [role] = await db.select().from(rolesTable).where(eq(rolesTable.roleCode, roleCode));
    await db.transaction((tx) => grantAccess(tx, { userId: user!.id, roleId: role!.id, scopeType, scopeId, accessLevel: "ADMIN", grantedBy: null }));
  }
  const add = async (who: Who | "machine", station: number, deviceType: string, configuration: Json = {}) => {
    const [row] = await db.insert(devicesTable).values({ branchId: branches[station]!, deviceType, iotTopic: `wc/no/${run}/${who}`, configuration, createdAt: new Date(Date.now() - 10 * DAY) }).returning();
    ids[who] = row!.id;
    if (who === "machine") return;
    const id = randomUUID(), secret = newDeviceSecret();
    tokens[who] = formatDeviceToken(id, secret);
    await db.insert(deviceCredentialsTable).values({ id, deviceId: row!.id, tokenPrefix: tokenPrefix(tokens[who]), secretHash: hashDeviceSecret(secret) });
  };
  const kiosk = { kiosk: { mode: "shared", vehicleTypes: ["car"], ownerInfo: "off", screen: { welcome: "Cũ", notice: "Giữ nguyên" } } };
  await add("k1", 0, "kiosk", { ...kiosk, other: 1 }); await add("k2", 0, "kiosk", kiosk); await add("k3", 1, "kiosk", kiosk); await add("gw", 0, "gateway"); await add("machine", 0, "wash_machine");
  const [zone] = await db.insert(locationZonesTable).values({ locationId: locations[0]!, zoneCode: "Z1", zoneName: "Khu 1", zoneType: "service" }).returning();
  await db.insert(locationBaysTable).values({ locationId: locations[0]!, zoneId: zone!.id, bayCode: "B1", bayName: "Khoang 1", bayType: "AUTOMATIC_BAY", machineId: ids.machine });
  await db.insert(washServicesTable).values({ branchId: branches[0]!, code: "wash", name: "Rửa", modes: ["automatic"], vehicleTypes: ["car"], pricingRules: [{ vehicleType: "car", mode: "automatic", price: 50000 }] });
  const app = express();
  app.use(express.json());
  app.use(async (req, res, next) => { const id = req.header("x-test-user"); if (id) [res.locals.appUser] = await db.select().from(appUsersTable).where(eq(appUsersTable.id, id)); next(); });
  app.use(deviceApiRouter, configReleasesRouter, networkReportRouter);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => { server.close(); await pool.end(); });

test("a heartbeat does not make the configuration look new", async () => {
  const first = await beat("k1"), same = await config("k1");
  await beat("k1");
  assert.equal((await config("k1")).configVersion, same.configVersion);
  assert.equal(first.configVersion, same.configVersion);
});

test("a release is checked, published, taken by free devices and confirmed by them", async () => {
  await beat("k1", { appliedConfigVersion: (await config("k1")).configVersion });
  const made = await as("root", "/v1/config-releases", "POST", draft({ kiosk: { welcome: "Mới", idleSeconds: 60 }, gateway: { statusSeconds: 10 } }));
  const id = made.body.id as string, look = (await as("root", `/v1/config-releases/${id}`)).body;
  assert.deepEqual(look.devices.map((row: Json) => row.deviceId).sort(), [ids.k1, ids.k2, ids.gw].sort(), "only kiosks and gateways of the chosen partner");
  assert.ok(look.devices.every((row: Json) => row.compatible && row.status === null));
  assert.equal((await as("root", `/v1/config-releases/${id}/publish`, "POST")).status, 200);
  assert.equal((await as("root", `/v1/config-releases/${id}`, "PUT", draft({ kiosk: { welcome: "Sửa" } }))).body.code, "NOT_A_DRAFT", "a published version never changes");

  // k1 is serving somebody: nothing changes until it is free.
  const before = (await config("k1")).configVersion;
  assert.equal((await beat("k1", { status: "busy", appliedConfigVersion: before })).configVersion, before);
  assert.equal((await target(id, "k1")).status, "pending");
  const answer = await beat("k1", { appliedConfigVersion: before });
  assert.notEqual(answer.configVersion, before);
  assert.equal((await target(id, "k1")).status, "sent", "saved for the device is not the same as applied");
  const now = await config("k1");
  assert.deepEqual([now.screen.welcome, now.screen.notice, now.screen.idleSeconds, now.device.configuration.other], ["Mới", "Giữ nguyên", 60, 1], "what the release does not name stays");
  await beat("k1", { appliedConfigVersion: now.configVersion });
  const done = await target(id, "k1");
  assert.equal(done.status, "applied");
  assert.equal((done.previous as Json).screen.welcome, "Cũ");

  // k2 cannot use it and says why, the gateway takes its own part.
  await beat("k2"); await beat("k2", { appliedConfigVersion: "old", configError: "Hỏng" });
  assert.deepEqual([(await target(id, "k2")).status, (await target(id, "k2")).message], ["failed", "Hỏng"]);
  await beat("gw");
  assert.equal((await config("gw")).device.configuration.gateway.statusSeconds, 10);
  await beat("gw", { appliedConfigVersion: (await config("gw")).configVersion });
  assert.deepEqual((await as("root", `/v1/config-releases/${id}`)).body.release.counts, { total: 3, applied: 2, waiting: 0, failed: 1, skipped: 0 });
  await beat("k2", { appliedConfigVersion: (await config("k2")).configVersion });
  assert.equal((await target(id, "k2")).status, "applied", "a later success counts");
  assert.equal((await db.select().from(deviceEventsTable).where(and(eq(deviceEventsTable.deviceId, ids.k2), inArray(deviceEventsTable.eventType, ["configuration_failed", "configuration_applied"])))).length, 2);
  assert.ok((await db.select().from(auditLogsTable).where(and(eq(auditLogsTable.entityId, id), eq(auditLogsTable.action, "publish")))).length);
});

test("an open wash or payment keeps the old configuration", async () => {
  const [visit] = await db.insert(washVisitsTable).values({ publicId: `NO-${run}-open`, branchId: branches[0]!, locationId: locations[0]!, plateNumber: `29A${Math.floor(Math.random() * 89999) + 10000}`, lane: "1", vehicleType: "car", customerName: "", customerKind: "guest", washMode: "automatic" }).returning();
  const [order] = await db.insert(washOrdersTable).values({ publicId: `NOO-${run}-open`, visitId: visit!.id, totalAmount: "50000", paymentMethod: "cash" }).returning();
  const [session] = await db.insert(machineSessionsTable).values({ deviceId: ids.k1, branchId: branches[0]!, locationId: locations[0]!, visitId: visit!.id, orderId: order!.id, serviceCode: "wash", createIdempotencyKey: randomUUID(), paymentExpiresAt: new Date(Date.now() + 600_000) }).returning();
  const { release: row } = await release({ kiosk: { qrExpiresSeconds: 120 } });
  await beat("k1");
  assert.equal((await target(row.id, "k1")).status, "pending", "the server checks for itself, whatever the kiosk says");
  const next = await release({ kiosk: { qrExpiresSeconds: 240 } });
  assert.equal((await target(row.id, "k1")).status, "superseded");
  await db.update(machineSessionsTable).set({ status: "cancelled", endedAt: new Date() }).where(eq(machineSessionsTable.id, session!.id));
  await beat("k1");
  assert.equal((await target(next.release.id, "k1")).status, "sent");
  const stopped = await as("root", `/v1/config-releases/${next.release.id}/cancel`, "POST");
  assert.deepEqual([stopped.status, (await target(next.release.id, "k2")).status, (await target(next.release.id, "k1")).status], [200, "cancelled", "sent"]);
});

test("a release that leaves a kiosk without a way to pay is refused for that kiosk", async () => {
  const off = ["vietqr", "momo", "zalopay", "vnpay", "cash"];
  const made = await as("root", "/v1/config-releases", "POST", draft({ kiosk: { disabledMethods: off } }));
  assert.match((await as("root", `/v1/config-releases/${made.body.id}`)).body.devices[0].message, /cách thanh toán/);
  assert.equal((await as("root", `/v1/config-releases/${made.body.id}/publish`, "POST")).body.code, "NO_DEVICE");
  assert.equal((await as("root", "/v1/config-releases", "POST", draft({ kiosk: {} }))).status, 400);
  assert.equal((await as("root", "/v1/config-releases", "POST", draft({ kiosk: { welcome: "x" } }, { target: { scope: "stations", partnerIds: [], locationIds: [] } }))).status, 400);
  assert.equal((await as("partner", "/v1/config-releases")).status, 403);
  assert.equal((await as("partner", "/v1/config-releases", "POST", draft({ kiosk: { welcome: "x" } }))).status, 403);
});

test("the sync list shows who is offline, behind or has messages waiting", async () => {
  await beat("k1", { appliedConfigVersion: (await config("k1")).configVersion, outboxPending: 3 });
  await beat("gw", { appliedConfigVersion: (await config("gw")).configVersion });
  await beat("k2", { appliedConfigVersion: "old" });
  const [stored] = await db.select().from(devicesTable).where(eq(devicesTable.id, ids.k2));
  await db.update(devicesTable).set({ syncState: { ...stored!.syncState!, behindSince: new Date(Date.now() - 20 * 60_000).toISOString() } }).where(eq(devicesTable.id, ids.k2));
  const view = (await as("partner", "/v1/network-sync")).body, row = (who: Who) => view.devices.find((item: Json) => item.deviceId === ids[who]);
  assert.deepEqual([row("k1").sync, row("k1").outboxPending, row("k2").sync, row("gw").sync, row("k3")], ["synced", 3, "behind", "synced", undefined]);
  assert.deepEqual([view.stations, view.stationsBehind, view.stationsOffline], [1, 1, 0]);
  assert.equal((await as("other", "/v1/network-sync")).body.devices[0].sync, "offline", "a kiosk that never connected");
});

test("downtime counts overlapping causes once", () => {
  const at = (minute: number) => minute * 60_000, minutes = (events: Array<[string, number]>) => downtime(events.map(([type, minute]) => ({ type, at: at(minute) })), at(10), at(100)) / 60_000;
  assert.equal(minutes([]), 0);
  assert.equal(minutes([["connection.lost", 20], ["connection.restored", 30]]), 10);
  assert.equal(minutes([["connection.lost", 20], ["machine.estop", 25], ["connection.restored", 30], ["machine.estop_released", 40]]), 20);
  assert.equal(minutes([["machine.error", 0], ["machine.recovered", 15]]), 5, "already down when the period begins");
  assert.equal(minutes([["device.disconnected", 90]]), 10, "still down when it ends");
  assert.equal(minutes([["connection.restored", 50], ["wash.started", 60]]), 0);
});

test("the network report adds up by station, partner, vehicle and service", async () => {
  const regular = `30A${10000 + Math.floor(Math.random() * 89999)}`;
  await wash(0, { plate: regular, finishedAt: new Date(Date.now() - 40 * DAY) });
  await wash(0, { plate: regular.replace("30A", "30a-"), wait: 60, service: 300, discount: 20000 });
  await wash(0, { type: "motorcycle", amount: 15000, wait: 180, service: 500 });
  await wash(0, { payment: "refunded", refund: 100000 });
  await wash(0, { status: "faulted", payment: "unpaid" });
  await wash(1, { type: "commercial", amount: 100000 });
  await db.insert(deviceEventsTable).values([["connection.lost", 2 * DAY], ["connection.restored", DAY]].map(([eventType, ago]) => ({ deviceId: ids.machine, branchId: branches[0]!, eventType: String(eventType), message: "x", createdAt: new Date(Date.now() - Number(ago)) })));
  await db.update(devicesTable).set({ lastOnline: new Date(Date.now() - DAY), status: "offline" }).where(eq(devicesTable.id, ids.k3));
  const report = (await as("partner", "/v1/network-report")).body, { total } = report;
  assert.deepEqual([total.washes, total.value, total.discount, total.netCollected, total.refunds], [3, 110000, 20000, 110000, 100000]);
  assert.deepEqual([total.waitSeconds, total.serviceSeconds], [120, Math.round((300 + 500 + 600) / 3)]);
  assert.deepEqual([total.newCustomers, total.returningCustomers], [2, 1], "a known plate is a returning customer, however it was written");
  assert.deepEqual(report.vehicles.map((row: Json) => [row.group, row.washes, row.value]).sort(), [["four_wheel", 2, 80000], ["two_wheel", 1, 30000]]);
  assert.deepEqual(report.services.map((row: Json) => [row.code, row.washes, row.value]).sort(), [["wash", 3, 55000], ["wax", 3, 55000]], "a discount is shared by the services");
  const paid = (status: string) => report.payments.find((row: Json) => row.status === status);
  assert.deepEqual([paid("paid").orders, paid("refunded").orders, paid("failed").orders >= 1], [2, 1, true]);
  assert.equal(total.downtimePercent, 10, "one of the ten days since the machine was installed");
  assert.ok(total.utilizationPercent > 0);
  assert.deepEqual([report.stations.length, report.partners.length, report.overview.stations], [1, 1, { total: 1, operating: 1, offline: 0, inactive: 0 }]);
  assert.deepEqual(report.overview.kiosks, { total: 2, online: 2, offline: 0 });

  const both = (await as("root", "/v1/network-report")).body, mine = both.partners.filter((row: Json) => partners.includes(row.partnerId));
  assert.equal(mine.length, 2);
  assert.equal(both.stations.find((row: Json) => row.branchId === branches[1]).state, "offline");
  const one = (await as("root", `/v1/network-report?partnerId=${partners[1]}`)).body;
  assert.deepEqual([one.total.washes, one.vehicles[0].group, one.overview.partners], [1, "other", 1]);
  assert.equal((await as("partner", `/v1/network-report?partnerId=${partners[1]}`)).body.total.washes, 0, "another partner stays out of sight");
  assert.equal((await as("root", "/v1/network-report?from=2020-01-01&to=2026-01-01")).status, 400);
});
