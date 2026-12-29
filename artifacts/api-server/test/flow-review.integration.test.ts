import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { and, eq } from "drizzle-orm";
import {
  anprEventsTable, appUsersTable, branchesTable, branchSettlementTermsTable, branchTransactionsTable, dailySettlementsTable, db, deviceCredentialsTable, devicesTable,
  kioskCreditsTable, locationBaysTable, locationZonesTable, locationsTable, machineSessionsTable, operationShiftsTable, paymentWebhookEventsTable, pool, rolesTable,
  userDataScopesTable, userRoleAssignmentsTable, washOrdersTable, washServicesTable, washVisitsTable,
} from "@workspace/db";
import dashboardRouter from "../src/routes/dashboard";
import deviceApiRouter, { setSiteGateForTests } from "../src/routes/deviceApi";
import devicesRouter from "../src/routes/devices";
import operationFinanceRouter from "../src/routes/operationFinance";
import operationsRouter from "../src/routes/operations";
import stationRouter from "../src/routes/stationOperations";
import { syncBuiltInAccessControl } from "../src/routes/auth";
import { requirePermission } from "../src/lib/access-control";
import { formatDeviceToken, hashDeviceSecret, newDeviceSecret, tokenPrefix } from "../src/lib/deviceTokens";
import { apiRateLimit } from "../src/middlewares/security";

const runId = randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase();
const SEPAY_KEY = `sepay-f-${runId}`;
const ACCOUNT = `77${Date.now()}`;
const BASIC = `FBASIC_${runId}`;
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
let limited: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
let baseUrl = "";
let limitedUrl = "";
let siteId = "";
let otherSiteId = "";
let branchId = 0;
let otherBranchId = 0;
let cashier: typeof appUsersTable.$inferSelect;
let txNo = (Date.now() % 1e9) + 5e8;
type Who = "k1" | "k2" | "m1";
const devices = {} as Record<Who, { id: number; token: string }>;

async function http(path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}, url = baseUrl) {
  const response = await fetch(`${url}${path}`, { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}
const as = (who: Who, path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) =>
  http(`/api/device${path}`, method, body, { authorization: `Bearer ${devices[who].token}`, ...headers });
const admin = (path: string, method = "GET", body?: unknown) => http(`/api${path}`, method, body, { "x-washconnect-dev-portal": "super_admin" });
const staff = (path: string, method = "GET", body?: unknown) => http(`/api${path}`, method, body, { "x-test-actor": "cashier" });
const newPlate = () => `59F${10000 + Math.floor(Math.random() * 89999)}`;
const order = (who: Who, plateNumber = newPlate()) =>
  as(who, "/visits", "POST", { packageId: BASIC, expectedAmount: 50000, vehicleType: "car", plateNumber, plateSource: "manual" }, { "idempotency-key": randomUUID() });
async function transfer(content: string, amount = 50000) {
  txNo += 1;
  const result = await http("/api/payment-webhooks/sepay", "POST", {
    id: txNo, gateway: "VCB", transactionDate: "2026-12-29 10:00:00", accountNumber: ACCOUNT, subAccount: "", code: null, content,
    transferType: "in", description: "", transferAmount: amount, accumulated: 0, referenceCode: `FT${txNo}`,
  }, { authorization: `Apikey ${SEPAY_KEY}` });
  assert.equal(result.status, 200);
  const [event] = await db.select().from(paymentWebhookEventsTable).where(and(eq(paymentWebhookEventsTable.provider, "sepay"), eq(paymentWebhookEventsTable.providerTransactionId, String(txNo))));
  return event!;
}
async function send(who: Who, type: string, visitId: number, eventId: string = randomUUID(), data: Record<string, unknown> = {}) {
  const result = await as(who, "/events", "POST", { events: [{ eventId, type, visitId, occurredAt: new Date().toISOString(), data }] });
  return result.body.results[0] as { status: string; error: string | null };
}
async function buy(who: Who, plate = newPlate()) {
  const created = await order(who, plate);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  await transfer(created.body.code);
  return created.body.id as number;
}
const session = async (visitId: number) => (await db.select().from(machineSessionsTable).where(eq(machineSessionsTable.visitId, visitId)))[0]!;
const credits = (visitId: number) => db.select().from(kioskCreditsTable).where(eq(kioskCreditsTable.visitId, visitId));
const ledger = (visitId: number) => db.select().from(branchTransactionsTable).where(eq(branchTransactionsTable.visitId, visitId));

async function addDevice(who: Who, deviceType: string, configuration: Record<string, unknown>) {
  const [device] = await db.insert(devicesTable).values({ branchId, deviceType, iotTopic: `wc/f/${runId}/${who}`, status: "online", configuration }).returning();
  const id = randomUUID();
  const secret = newDeviceSecret();
  const token = formatDeviceToken(id, secret);
  await db.insert(deviceCredentialsTable).values({ id, deviceId: device!.id, tokenPrefix: tokenPrefix(token), secretHash: hashDeviceSecret(secret) });
  devices[who] = { id: device!.id, token };
}

before(async () => {
  process.env.NODE_ENV = "development";
  process.env.SEPAY_WEBHOOK_API_KEY = SEPAY_KEY;
  await syncBuiltInAccessControl();
  setSiteGateForTests(async () => true);
  const [branch, other] = await db.insert(branchesTable).values([{ name: `Flow ${runId}`, address: "Test" }, { name: `Other ${runId}`, address: "Test" }]).returning();
  branchId = branch!.id;
  otherBranchId = other!.id;
  const [location, otherSite] = await db.insert(locationsTable).values([{
    locationCode: `F${runId}`, locationName: `Trạm rà soát ${runId}`, legacyBranchId: branchId, status: "active",
    developmentProfile: {
      englishName: "", siteType: "", siteCategory: "", timezone: "Asia/Ho_Chi_Minh", expectedStaffCount: null, contacts: [], holidaySchedule: [], managementNotes: "",
      bankQr: { bankBin: "970436", accountNumber: ACCOUNT, accountName: "Tram F" },
    } as never,
  }, { locationCode: `G${runId}`, locationName: `Trạm khác ${runId}`, legacyBranchId: otherBranchId, status: "active" }]).returning();
  siteId = location!.id;
  otherSiteId = otherSite!.id;
  const [zone] = await db.insert(locationZonesTable).values({ locationId: siteId, zoneCode: "Z1", zoneName: "Zone 1" } as never).returning();
  const kiosk = { vehicleTypes: ["car"], ownerInfo: "off", cash: { staff: true } };
  await addDevice("k1", "kiosk", { kiosk });
  await addDevice("k2", "kiosk", { kiosk });
  await addDevice("m1", "wash_machine", {});
  for (const [who, code] of [["k1", "B1"], ["k2", "B2"], ["m1", "B3"]] as const) {
    await db.insert(locationBaysTable).values({ locationId: siteId, zoneId: zone!.id, bayCode: code, bayName: `Khoang ${code}`, bayType: "AUTOMATIC_BAY", machineId: devices[who].id });
  }
  await db.insert(washServicesTable).values({
    branchId, code: BASIC, name: "Rửa cơ bản", modes: ["automatic"], vehicleTypes: ["car"], pricingRules: [{ vehicleType: "car", mode: "automatic", price: 50000 }],
  });
  [cashier] = await db.insert(appUsersTable).values({ clerkUserId: `flow-cashier:${runId}`, email: `flow-${runId}@example.test`, displayName: "Thu ngân", status: "active" }).returning() as [typeof cashier];
  const [role] = await db.select().from(rolesTable).where(eq(rolesTable.roleCode, "cashier"));
  await db.insert(userRoleAssignmentsTable).values({ userId: cashier.id, roleId: role!.id });
  await db.insert(userDataScopesTable).values({ userId: cashier.id, scopeType: "LOCATION", scopeId: siteId, accessLevel: "MANAGE" });

  const app = express();
  app.use(express.json({ verify: (req, _res, buf) => { (req as unknown as { rawBody?: Buffer }).rawBody = Buffer.from(buf); } }));
  app.use("/api", deviceApiRouter);
  app.use((req, res, next) => {
    if (req.header("x-test-actor") === "cashier") res.locals.appUser = cashier;
    next();
  });
  app.use("/api", stationRouter);
  // Same guard as routes/index.ts.
  app.use("/api/operations", (req, res, next) => requirePermission(req.method === "GET" ? "operations.read" : "operations.write", { branchDomain: "operations", requireBranch: true })(req, res, next));
  app.use("/api/dashboard", requirePermission("reports.read"));
  app.use("/api/devices", requirePermission("devices.read"));
  for (const router of [operationsRouter, operationFinanceRouter, dashboardRouter, devicesRouter]) app.use("/api", router);
  server = app.listen(0);
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  process.env.API_RATE_LIMIT_PER_MINUTE = "20";
  const small = express();
  small.use("/api", apiRateLimit());
  small.use("/api", (_req, res) => { res.json({}); });
  delete process.env.API_RATE_LIMIT_PER_MINUTE;
  limited = small.listen(0);
  await once(limited, "listening");
  limitedUrl = `http://127.0.0.1:${(limited.address() as AddressInfo).port}`;
});
after(async () => {
  server?.close();
  limited?.close();
  await pool.end();
});

test("station staff cannot reach another partner's branch by mixing branch ids or respelling the path", async () => {
  const open = (path: string, id: number) => staff(path, "POST", { branchId: id, openingCash: 0 });
  const denied = [
    await open(`/operations/shifts/open?branchId=${branchId}`, otherBranchId),
  ];
  const [visit] = await db.insert(washVisitsTable).values({
    publicId: `WV-F-${runId}`, branchId: otherBranchId, plateNumber: newPlate(), lane: "1", vehicleType: "car", customerName: "Khách trạm khác", customerKind: "walkin", washMode: "manual",
  }).returning();
  const [own] = await db.insert(washVisitsTable).values({
    publicId: `WV-G-${runId}`, branchId, plateNumber: newPlate(), lane: "1", vehicleType: "car", customerName: "Khách", customerKind: "walkin", washMode: "manual",
  }).returning();
  denied.push(await open(`/operations/shifts/open?x=/operations/visits/${own!.id}`, otherBranchId));
  const escaped = `%3${String(visit!.id)[0]}${String(visit!.id).slice(1)}`;
  for (const path of [`/operations/VISITS/${visit!.id}`, `/operations/visits/${escaped}`, `/operations/visits/${visit!.id}`]) {
    denied.push(await staff(`${path}?branchId=${branchId}`, "PATCH", { customer: "Đổi tên" }));
  }
  assert.deepEqual(denied.map((item) => item.status), [404, 404, 404, 404, 404]);
  assert.equal((await db.select().from(operationShiftsTable).where(eq(operationShiftsTable.branchId, otherBranchId))).length, 0);
  assert.equal((await staff(`/operations/visits/${own!.id}`, "PATCH", { customer: "Tên mới" })).status, 200, "own station still works");
  await db.delete(washVisitsTable).where(eq(washVisitsTable.id, visit!.id));
});

test("a day cannot be closed while kiosks still sell in it", async () => {
  await db.insert(branchSettlementTermsTable).values({ branchId, platformFeePercent: "10", partnerSharePercent: "90" });
  await db.insert(branchSettlementTermsTable).values({ branchId: otherBranchId, platformFeePercent: "10", partnerSharePercent: "90" });
  const close = (id: number, businessDate: string) => admin("/operations/settlements/close", "POST", { branchId: id, businessDate });
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 864e5).toISOString().slice(0, 10);
  assert.equal((await close(branchId, today)).status, 409);
  assert.equal((await close(otherBranchId, tomorrow)).status, 409, "a future day is never closed");
  assert.equal((await close(branchId, yesterday)).status, 200);
  assert.equal((await close(otherBranchId, today)).status, 200, "a station without kiosks closes in the evening as before");
  assert.equal((await db.select().from(dailySettlementsTable).where(eq(dailySettlementsTable.branchId, branchId))).length, 1);
});

test("a transfer still pays the wash when the customer switched to cash while sending it", async () => {
  const created = await order("k1");
  const visitId = created.body.id as number;
  assert.equal((await as("k1", `/visits/${visitId}/payment-intents`, "POST", { method: "cash" }, { "idempotency-key": randomUUID() })).status, 201);
  assert.equal((await transfer(created.body.code)).matchStatus, "matched");
  assert.equal((await session(visitId)).status, "paid");
  assert.equal((await credits(visitId)).length, 0);
  assert.equal((await send("k1", "wash.completed", visitId)).status, "accepted");
});

test("an event refused too early is applied when the kiosk sends it again", async () => {
  const created = await order("k1");
  const visitId = created.body.id as number;
  const eventId = randomUUID();
  assert.deepEqual(await send("k1", "wash.started", visitId, eventId), { eventId, status: "rejected", error: "PAYMENT_REQUIRED" });
  await transfer(created.body.code);
  assert.equal((await send("k1", "wash.started", visitId, eventId)).status, "accepted");
  assert.equal((await session(visitId)).status, "washing");
  assert.equal((await send("k1", "wash.started", visitId, eventId)).status, "duplicate");
  assert.equal((await send("k1", "wash.completed", visitId)).status, "accepted");
});

test("an unpaid visit left on one kiosk does not block the car anywhere else", async () => {
  const plate = newPlate();
  const first = await order("k1", plate);
  assert.equal((await order("k2", plate)).status, 409, "still being paid at kiosk 1");
  await db.update(machineSessionsTable).set({ paymentExpiresAt: new Date(Date.now() - 10 * 60_000) }).where(eq(machineSessionsTable.visitId, first.body.id));
  const second = await order("k2", plate);
  assert.equal(second.status, 201, JSON.stringify(second.body));
  assert.equal((await session(first.body.id)).status, "cancelled");
  assert.equal((await as("k2", `/visits/${second.body.id}/cancel`, "POST", {})).status, 200);
});

test("a refund and a machine fault never pay the customer twice", async () => {
  assert.equal((await staff("/operations/shifts/open", "POST", { branchId, openingCash: 0 })).status, 201);
  const refund = async (visitId: number, amount: number) => {
    const payment = (await ledger(visitId)).find((row) => row.transactionType === "payment" && row.orderId !== null)!;
    return staff(`/operations/transactions/${payment.id}/refund`, "POST", { branchId, amount, reason: "Khách khiếu nại", idempotencyKey: randomUUID() });
  };
  // Refunded in part while washing, then the machine fails: only the rest is owed.
  const partly = await buy("k1");
  await send("k1", "wash.started", partly);
  assert.equal((await refund(partly, 20000)).status, 201);
  await send("k1", "wash.faulted", partly);
  assert.deepEqual((await credits(partly)).map((row) => [Number(row.amount), row.status]), [[30000, "open"]]);
  // Fault first, then staff refund the payment: the debt is settled with it.
  const faulted = await buy("k1");
  await send("k1", "wash.started", faulted);
  await send("k1", "wash.faulted", faulted);
  assert.equal((await refund(faulted, 50000)).status, 201);
  assert.deepEqual((await credits(faulted)).map((row) => row.status), ["refunded"]);
});

test("reports count kiosk washes, keep refunded sales right and use Vietnamese days", async () => {
  const visitId = await buy("k1");
  await send("k1", "wash.started", visitId);
  await send("k1", "wash.completed", visitId);
  await send("k1", "visit.rated", visitId, randomUUID(), { stars: 4 });
  const report = (await admin(`/dashboard/bi?branchId=${branchId}&from=${today}&to=${today}`)).body;
  const rows = await db.select().from(branchTransactionsTable).where(eq(branchTransactionsTable.branchId, branchId));
  const total = (type: string) => rows.filter((row) => row.transactionType === type).reduce((sum, row) => sum + Math.abs(Number(row.amount)), 0);
  assert.equal(report.summary.grossCollected, total("payment"));
  assert.equal(report.summary.refunds, total("refund"));
  assert.equal(report.summary.netCollected, total("payment") - total("refund"));
  const completed = await db.select({ id: machineSessionsTable.id }).from(machineSessionsTable).where(and(eq(machineSessionsTable.branchId, branchId), eq(machineSessionsTable.status, "completed")));
  assert.equal(report.summary.completedWashes, completed.length);
  assert.equal(report.summary.revenue, completed.length * 50000);
  assert.deepEqual(report.byMode.map((item: { mode: string }) => item.mode), ["automatic"]);
  // 00:30 in Viet Nam belongs to that day, not to the day before.
  await db.insert(branchTransactionsTable).values({
    publicId: `BT-F-${runId}`, branchId, transactionType: "payment", paymentMethod: "cash", amount: "7000.00", status: "recorded", idempotencyKey: `flow-night-${runId}`,
    createdAt: new Date("2026-11-10T00:30:00+07:00"),
  });
  const night = (await admin(`/dashboard/bi?branchId=${branchId}&from=2026-11-10&to=2026-11-10`)).body;
  assert.equal(night.summary.grossCollected, 7000);
  assert.deepEqual(night.trend.map((item: { date: string; grossCollected: number }) => [item.date.slice(0, 10), item.grossCollected]), [["2026-11-10", 7000]]);
  const branch = (await admin("/dashboard/branch-performance")).body.find((item: { branchId: number }) => item.branchId === branchId);
  assert.equal(branch.avgRating, 4);
});

test("many kiosks behind one address do not use up each other's request limit", async () => {
  const hit = (token?: string) => http("/api/device/heartbeat", "POST", {}, token ? { authorization: `Bearer ${token}` } : {}, limitedUrl);
  for (const who of ["k1", "k2", "m1"] as const) {
    for (let i = 0; i < 15; i += 1) assert.equal((await hit(devices[who].token)).status, 200, `${who} ${i}`);
  }
  const statuses = [];
  for (let i = 0; i < 10; i += 1) statuses.push((await hit(devices.k1.token)).status);
  assert.ok(statuses.includes(429), "one kiosk is still limited");
});

test("a kiosk that lost power or network is shown as disconnected", async () => {
  await as("k1", "/heartbeat", "POST", { status: "online", occurredAt: new Date().toISOString() });
  const old = new Date(Date.now() - 20 * 60_000);
  await db.update(devicesTable).set({ status: "online", lastOnline: old }).where(eq(devicesTable.id, devices.k2.id));
  await db.update(deviceCredentialsTable).set({ lastUsedAt: old }).where(eq(deviceCredentialsTable.deviceId, devices.k2.id));
  const list = (await admin(`/devices?branchId=${branchId}`)).body as Array<{ id: number; status: string }>;
  assert.equal(list.find((item) => item.id === devices.k2.id)?.status, "offline");
  assert.equal(list.find((item) => item.id === devices.k1.id)?.status, "online");
  assert.equal(list.find((item) => item.id === devices.m1.id)?.status, "online", "a machine without a connected agent keeps the status staff set");
  const station = (await admin(`/v1/operations/station?locationId=${siteId}`)).body;
  assert.equal(station.kiosks.find((item: { deviceId: number }) => item.deviceId === devices.k2.id).status, "offline");
});

test("staff see and settle money owed, transfers without a code, single-bay washes and cars leaving unwashed", async () => {
  await db.update(kioskCreditsTable).set({ status: "void" }).where(and(eq(kioskCreditsTable.branchId, branchId), eq(kioskCreditsTable.status, "open")));
  const view = async () => (await staff(`/v1/operations/station?locationId=${siteId}`)).body;
  // Money without a code: staff tie it to the car on the screen.
  const waiting = await order("k1");
  const lost = await transfer("NGUYEN VAN A CHUYEN TIEN");
  assert.equal(lost.matchStatus, "unmatched");
  let station = await view();
  assert.deepEqual(station.attention.transfers.map((item: { id: string; amount: number }) => [item.id, item.amount]), [[lost.id, 50000]]);
  const assign = (id: string, body: unknown) => staff(`/v1/operations/station/transfers/${id}`, "POST", { locationId: siteId, ...(body as object) });
  assert.equal((await assign(lost.id, { action: "assign", visitCode: "WC999999999" })).status, 404);
  const assigned = await assign(lost.id, { action: "assign", visitCode: waiting.body.code });
  assert.equal(assigned.status, 200, JSON.stringify(assigned.body));
  assert.equal(assigned.body.attention.transfers.length, 0);
  assert.equal((await assign(lost.id, { action: "assign", visitCode: waiting.body.code })).status, 409, "only once");
  const visitId = waiting.body.id as number;
  assert.equal((await session(visitId)).status, "paid");
  const spam = await transfer("TIEN DIEN THANG 12", 120000);
  assert.equal((await assign(spam.id, { action: "dismiss" })).status, 422, "needs a note");
  assert.equal((await assign(spam.id, { action: "dismiss", note: "Tiền điện" })).status, 200);
  // The wash of a kiosk with its own bay is on the page too.
  station = await view();
  assert.deepEqual(station.singles.map((item: { visitId: number; state: string; bayCode: string }) => [item.visitId, item.state, item.bayCode]), [[visitId, "called", "B1"]]);
  assert.equal((await staff(`/v1/operations/station/sessions/${station.singles[0].sessionId}`, "POST", { action: "fault" })).status, 200);
  // The fault becomes a debt staff can pay back.
  station = await view();
  assert.equal(station.singles.length, 0);
  const [debt] = station.attention.credits;
  assert.deepEqual([debt.visitId, debt.amount, debt.reason], [visitId, 50000, "faulted"]);
  const settle = (id: string, body: unknown) => staff(`/v1/operations/station/credits/${id}`, "POST", { locationId: siteId, ...(body as object) });
  const refunded = await settle(debt.id, { action: "refund", note: "Trả tiền mặt cho khách" });
  assert.equal(refunded.status, 200, JSON.stringify(refunded.body));
  assert.equal(refunded.body.attention.credits.length, 0);
  assert.equal((await settle(debt.id, { action: "refund", note: "Trả lần hai" })).status, 409);
  assert.deepEqual((await ledger(visitId)).filter((row) => row.transactionType === "refund").map((row) => Number(row.amount)), [-50000]);
  assert.equal((await db.select().from(washOrdersTable).where(eq(washOrdersTable.visitId, visitId)))[0]!.paymentStatus, "refunded");
  // Late money is a debt of its own; a free wash settles it without touching the ledger.
  const late = await order("k1");
  await as("k1", `/visits/${late.body.id}/cancel`, "POST", {});
  await transfer(late.body.code);
  const [owed] = (await view()).attention.credits;
  assert.equal(owed.reason, "late_payment");
  assert.equal((await settle(owed.id, { action: "rewash", note: "Đã rửa bù" })).status, 200);
  assert.deepEqual((await credits(late.body.id)).map((row) => row.status), ["redeemed"]);
  assert.equal((await ledger(late.body.id)).filter((row) => row.transactionType === "refund").length, 0);
  // Exit camera.
  const plate = newPlate();
  const leaving = await buy("k1", plate);
  await as("k1", "/anpr/events", "POST", { externalEventId: randomUUID(), rawPlate: plate, confidence: 95, capturedAt: new Date().toISOString(), direction: "exit" });
  station = await view();
  assert.equal(station.attention.exits.length, 1);
  assert.match(station.attention.exits[0].message, /chưa rửa/);
  await send("k1", "wash.completed", leaving);
  // Staff of another station see none of it.
  await db.update(userDataScopesTable).set({ scopeId: otherSiteId }).where(eq(userDataScopesTable.userId, cashier.id));
  assert.equal((await staff(`/v1/operations/station?locationId=${siteId}`)).status, 404);
  assert.equal((await settle(owed.id, { action: "rewash", note: "Thử lại" })).status, 404);
});

test("kiosk visits stay with the kiosk: staff take the cash there, everything else is refused, and the owner sees what is open", async () => {
  await db.delete(dailySettlementsTable).where(eq(dailySettlementsTable.branchId, branchId));
  const opened = await admin("/operations/shifts/open", "POST", { branchId, openingCash: 0 });
  assert.ok([200, 201, 409].includes(opened.status), JSON.stringify(opened.body));
  const plate = newPlate();
  const created = await order("k2", plate);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const visitId = created.body.id as number;
  assert.ok((await as("k2", `/visits/${visitId}/payment-intents`, "POST", { method: "cash" }, { "idempotency-key": randomUUID() })).status < 300);
  const view = async () => (await admin(`/v1/operations/station?locationId=${siteId}`)).body;
  assert.deepEqual((await view()).attention.cash.map((item: { visitId: number; amount: number }) => [item.visitId, item.amount]), [[visitId, 50000]]);
  const act = (action: string) => admin(`/operations/visits/${visitId}/actions`, "POST", { action });
  const refused = await act("start_wash");
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /kiosk/i);
  assert.equal((await act("mark_paid")).status, 200);
  const after = await view();
  assert.equal(after.attention.cash.length, 0);
  assert.equal((await as("k2", `/visits/${visitId}`)).body.order.paymentStatus, "paid");
  const [listed] = (await admin(`/operations/visits?branchId=${branchId}`)).body.filter((item: { id: number }) => item.id === visitId);
  assert.equal(listed.kiosk, true);
  // A machine fault leaves money owed: the dashboard names it and points at the station page.
  await send("k2", "wash.started", visitId);
  await send("k2", "wash.faulted", visitId, randomUUID(), { errorCode: "E1" });
  const alerts = (await admin("/dashboard/alerts")).body as Array<{ message: string; locationId: string | null }>;
  assert.ok(alerts.some((item) => item.locationId === siteId && /khoản tiền của khách/.test(item.message)), JSON.stringify(alerts));
});

test("only cars staff receive by hand wait for a plate check", async () => {
  const [camera] = await db.insert(devicesTable).values({ branchId, deviceType: "camera", iotTopic: `wc/f/${runId}/cam`, status: "online", configuration: {} }).returning();
  const id = randomUUID();
  const secret = newDeviceSecret();
  const token = formatDeviceToken(id, secret);
  await db.insert(deviceCredentialsTable).values({ id, deviceId: camera!.id, tokenPrefix: tokenPrefix(token), secretHash: hashDeviceSecret(secret) });
  const read = async (extra: object) => {
    const result = await http("/api/device/anpr/events", "POST", { externalEventId: randomUUID(), rawPlate: newPlate(), confidence: 95, capturedAt: new Date().toISOString(), ...extra }, { authorization: `Bearer ${token}` });
    assert.equal(result.status, 201, JSON.stringify(result.body));
    return (await db.select().from(anprEventsTable).where(eq(anprEventsTable.id, result.body.eventId)))[0]!.processingStatus;
  };
  assert.equal(await read({ direction: "exit" }), "accepted", "an exit camera needs neither a bay nor a lane");
  assert.equal(await read({ direction: "entry", bayCode: "B1" }), "accepted", "the customer checks the plate at the kiosk");
  assert.equal(await read({ direction: "entry", laneCode: "QUAY" }), "review_required");
});

test("a camera clock running ahead cannot pin an old plate on the kiosk", async () => {
  const read = (plate: string, capturedAt: Date) => as("k2", "/anpr/events", "POST", { externalEventId: randomUUID(), rawPlate: plate, confidence: 95, capturedAt: capturedAt.toISOString() });
  await read("59F11111", new Date(Date.now() + 3 * 3600_000));
  await new Promise((done) => setTimeout(done, 20));
  await read("59F22222", new Date());
  assert.equal((await as("k2", "/anpr/latest")).body.detection.plateNumber, "59F22222");
});

test("a customer can follow one wash from the kiosk's QR code without signing in", async () => {
  const created = await order("k2");
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const track = () => http(`/api/public/washes/${created.body.trackId}`);
  const visitId = created.body.id as number;
  let page = await track();
  assert.equal(page.status, 200);
  assert.deepEqual([page.body.phase, page.body.amount, page.body.paidAt, page.body.code], ["unpaid", 50000, null, created.body.code]);
  await transfer(created.body.code);
  page = await track();
  assert.equal(page.body.phase, "called");
  assert.equal(page.body.callEndsAt, null, "only a shared queue can pass a called car over");
  assert.equal(page.body.paidMethod, "vietqr");
  await send("k2", "wash.started", visitId);
  assert.equal((await track()).body.phase, "washing");
  await send("k2", "wash.faulted", visitId, randomUUID(), { errorCode: "E01" });
  page = await track();
  assert.equal(page.body.phase, "problem");
  assert.deepEqual(page.body.credits, [{ amount: 50000, reason: "faulted", status: "open" }]);
  assert.doesNotMatch(JSON.stringify(page.body), /phone|customer|sessionId|branch/i);
  assert.equal((await http(`/api/public/washes/${randomUUID()}`)).status, 404);
  assert.equal((await http(`/api/public/washes/${visitId}`)).status, 404, "a visit number is no key");
  await db.update(machineSessionsTable).set({ createdAt: new Date(Date.now() - 91 * 86_400_000) }).where(eq(machineSessionsTable.visitId, visitId));
  assert.equal((await track()).status, 404, "the page closes after 90 days");
});
