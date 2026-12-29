import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { after, before, test } from "node:test";
import { createContext, runInContext } from "node:vm";
import express from "express";
import { and, eq } from "drizzle-orm";
import {
  branchTransactionsTable,
  branchesTable,
  db,
  deviceCredentialsTable,
  devicesTable,
  kioskCreditsTable,
  locationBaysTable,
  locationZonesTable,
  anprEventsTable,
  anprReviewDecisionsTable,
  customerConsentsTable,
  locationsTable,
  machineCommandsTable,
  membershipsTable,
  usersTable,
  vehicleCustomerLinksTable,
  vehiclePlateHistoryTable,
  vehiclesTable,
  washVisitEventsTable,
  machineSessionsTable,
  pool,
  washOrdersTable,
  washServicesTable,
  washVisitStatusHistoriesTable,
  washVisitsTable,
  serviceCatalogItemsTable,
  serviceMasterDetailsTable,
} from "@workspace/db";
import deviceApiRouter, { setSiteGateForTests } from "../src/routes/deviceApi";
import { formatDeviceToken, hashDeviceSecret, newDeviceSecret, tokenPrefix } from "../src/lib/deviceTokens";
import { cassoSignature } from "../src/lib/bankWebhooks";

const runId = randomUUID().replaceAll("-", "").slice(0, 10);
const SEPAY_KEY = `sepay-test-${runId}`;
const CASSO_SECRET = `casso-test-${runId}`;
const ACCOUNT = "0011001234567";

let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
let baseUrl = "";
let token = "";
let deviceId = 0;
let branchId = 0;
let credentialId = "";

async function call(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string>; auth?: string | null } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json", ...(init.headers ?? {}) };
  const auth = init.auth === undefined ? token : init.auth;
  if (auth) headers.authorization = `Bearer ${auth}`;
  const response = await fetch(`${baseUrl}${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

function sepay(visitCode: string, amount: number, id: number) {
  return call("/api/payment-webhooks/sepay", {
    method: "POST",
    auth: null,
    headers: { authorization: `Apikey ${SEPAY_KEY}` },
    body: {
      id,
      gateway: "Vietcombank",
      transactionDate: "2026-12-05 14:00:00",
      accountNumber: ACCOUNT,
      subAccount: "",
      code: null,
      content: `NGUYEN VAN A chuyen tien ${visitCode}`,
      transferType: "in",
      description: "",
      transferAmount: amount,
      accumulated: 0,
      referenceCode: `FT${id}`,
    },
  });
}

function event(type: string, visitId: number | null, data: Record<string, unknown> = {}, eventId = randomUUID()) {
  return { eventId, type, occurredAt: new Date().toISOString(), visitId, data };
}

async function postEvents(...events: ReturnType<typeof event>[]) {
  return call("/api/device/events", { method: "POST", body: { events } });
}

async function createVisit(expectedAmount = 60000, key = randomUUID()) {
  return call("/api/device/visits", {
    method: "POST",
    headers: { "idempotency-key": key },
    body: { packageId: `BASIC_${runId}`, optionCodes: [`WAX_${runId}`], expectedAmount, localSessionId: "local-1" },
  });
}

before(async () => {
  process.env.SEPAY_WEBHOOK_API_KEY = SEPAY_KEY;
  process.env.CASSO_WEBHOOK_SECRET = CASSO_SECRET;
  setSiteGateForTests(async () => true);

  const [branch] = await db.insert(branchesTable).values({ name: `Kiosk test ${runId}`, address: "Test" }).returning();
  branchId = branch!.id;
  const [location] = await db.insert(locationsTable).values({
    locationCode: `KT${runId}`,
    locationName: `Kiosk test ${runId}`,
    legacyBranchId: branchId,
    status: "active",
    developmentProfile: {
      englishName: "", siteType: "", siteCategory: "", timezone: "Asia/Ho_Chi_Minh", expectedStaffCount: null,
      contacts: [], holidaySchedule: [], managementNotes: "",
      bankQr: { bankBin: "970436", accountNumber: ACCOUNT, accountName: "Tram Test" },
    } as never,
  }).returning();
  const [zone] = await db.insert(locationZonesTable).values({ locationId: location!.id, zoneCode: "Z1", zoneName: "Zone 1" } as never).returning();
  const [device] = await db.insert(devicesTable).values({
    branchId,
    deviceType: "kiosk",
    iotTopic: `wc/test/${runId}`,
    status: "offline",
    configuration: {
      kiosk: {
        vehicleTypes: ["car"],
        ownerInfo: "optional",
        options: { [`WAX_${runId}`]: { bit: 2 } },
        packages: { [`BASIC_${runId}`]: { programId: 3, durationSeconds: 300, steps: ["Xịt", "Bọt", "Sấy"] } },
      },
    },
  }).returning();
  deviceId = device!.id;
  await db.insert(locationBaysTable).values({
    locationId: location!.id,
    zoneId: zone!.id,
    bayCode: "B1",
    bayName: "Làn tự động 1",
    bayType: "AUTOMATIC_BAY",
    machineId: deviceId,
  });
  await db.insert(washServicesTable).values([
    { branchId, code: `BASIC_${runId}`, name: "Rửa cơ bản", modes: ["automatic"], vehicleTypes: ["car"], pricingRules: [{ vehicleType: "car", mode: "automatic", price: 50000 }] },
    { branchId, code: `WAX_${runId}`, name: "Phủ wax", modes: ["automatic"], vehicleTypes: ["car"], pricingRules: [{ vehicleType: "car", mode: "automatic", price: 10000 }] },
  ]);
  credentialId = randomUUID();
  const secret = newDeviceSecret();
  token = formatDeviceToken(credentialId, secret);
  await db.insert(deviceCredentialsTable).values({ id: credentialId, deviceId, tokenPrefix: tokenPrefix(token), secretHash: hashDeviceSecret(secret) });

  const app = express();
  app.use(express.json({
    verify: (req, _res, buf) => { (req as unknown as { rawBody?: Buffer }).rawBody = Buffer.from(buf); },
  }));
  app.use("/api", deviceApiRouter);
  server = app.listen(0);
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server?.close();
  await pool.end();
});

test("device token is required and checked", async () => {
  assert.equal((await call("/api/device/config", { auth: null })).status, 401);
  assert.equal((await call("/api/device/config", { auth: `wcd_${"0".repeat(32)}_${"x".repeat(43)}` })).status, 401);
  const ok = await call("/api/device/config");
  assert.equal(ok.status, 200);
  assert.equal(ok.body.saleEnabled, true, ok.body.saleDisabledReason);
  assert.equal(ok.body.bay.code, "B1");
  assert.deepEqual(ok.body.payment.methods, ["vietqr"]);
  assert.equal(ok.body.payment.autoConfirm, true);
  const pkg = ok.body.packages.find((item: { id: string }) => item.id === `BASIC_${runId}`);
  assert.equal(pkg.price, 50000);
  assert.equal(pkg.programId, 3);
  assert.deepEqual(pkg.options, [{ code: `WAX_${runId}`, name: "Phủ wax", price: 10000, bit: 2 }]);
  assert.ok(!ok.body.packages.some((item: { id: string }) => item.id === `WAX_${runId}`), "options are not sold as packages");
});

test("heartbeat marks the device online", async () => {
  const response = await call("/api/device/heartbeat", { method: "POST", body: { status: "online", machineState: "ready", softwareVersion: "0.1.0" } });
  assert.equal(response.status, 200);
  assert.equal(response.body.saleEnabled, true);
  const [device] = await db.select().from(devicesTable).where(eq(devicesTable.id, deviceId));
  assert.equal(device!.status, "online");
  assert.ok(device!.lastOnline);
});

test("happy path: create, pay by SePay webhook, start, complete", async () => {
  assert.equal((await createVisit(55000)).status, 422, "price mismatch is refused");
  const key = randomUUID();
  const created = await createVisit(60000, key);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const visit = created.body;
  assert.equal(visit.status, "waiting");
  assert.equal(visit.order.amount, 60000);
  assert.equal(visit.optionsMask, 4);
  assert.equal(visit.programId, 3);
  assert.equal(visit.code, `WC${visit.id}`);
  assert.match(visit.payment.qrString, /^000201010212.*6304[0-9A-F]{4}$/);
  assert.equal((await createVisit(60000, key)).body.id, visit.id, "same Idempotency-Key replays");
  const busy = await createVisit();
  assert.equal(busy.status, 409);
  assert.equal(busy.body.code, "BAY_BUSY");

  const early = await postEvents(event("wash.started", visit.id));
  assert.equal(early.body.results[0].status, "rejected");
  assert.equal(early.body.results[0].error, "PAYMENT_REQUIRED");

  const badKey = await call("/api/payment-webhooks/sepay", { method: "POST", auth: null, headers: { authorization: "Apikey nope" }, body: {} });
  assert.equal(badKey.status, 401);
  const paid = await sepay(visit.code, 60000, Number(`1${Date.now() % 1e9}`));
  assert.equal(paid.status, 200);
  assert.equal(paid.body.processed, 1);
  const status = await call(`/api/device/visits/${visit.id}/payment`);
  assert.equal(status.body.paymentStatus, "paid");
  assert.equal(status.body.confirmedBy, "webhook");
  assert.equal(status.body.paidMethod, "vietqr");

  const startId = randomUUID();
  const started = await postEvents(event("wash.started", visit.id, { sessionSeq: 7, programId: 3, optionsMask: 4 }, startId));
  assert.equal(started.body.results[0].status, "accepted");
  assert.equal((await postEvents(event("wash.started", visit.id, {}, startId))).body.results[0].status, "duplicate");
  assert.equal((await call(`/api/device/visits/${visit.id}`)).body.status, "washing");
  const tooEarly = await postEvents(event("vehicle.exited", visit.id, { source: "machine", waitedSeconds: 0 }));
  assert.equal(tooEarly.body.results[0].error, "VISIT_NOT_FINISHED");
  const done = await postEvents(event("wash.progress", visit.id, { step: "Sấy", remainingSeconds: 20 }), event("wash.completed", visit.id, { counters: { washes: 1 } }));
  assert.deepEqual(done.body.results.map((r: { status: string }) => r.status), ["accepted", "accepted"]);
  const closed = await call(`/api/device/visits/${visit.id}`);
  assert.equal(closed.body.status, "exited");
  assert.equal(closed.body.outcome, "completed");
  const [completedVisit] = await db.select().from(washVisitsTable).where(eq(washVisitsTable.id, visit.id));
  await new Promise((resolve) => setTimeout(resolve, 20));
  const leftAt = new Date();
  const exitEvent = { ...event("vehicle.exited", visit.id, { source: "machine", waitedSeconds: 42 }), occurredAt: leftAt.toISOString() };
  assert.equal((await postEvents(exitEvent)).body.results[0].status, "accepted");
  assert.equal((await postEvents(exitEvent)).body.results[0].status, "duplicate");
  const earlier = { ...event("vehicle.exited", visit.id, { source: "machine" }), occurredAt: new Date(completedVisit!.exitedAt!.getTime() - 60_000).toISOString() };
  assert.equal((await postEvents(earlier)).body.results[0].status, "accepted");
  const [leftVisit] = await db.select().from(washVisitsTable).where(eq(washVisitsTable.id, visit.id));
  assert.equal(leftVisit!.status, "exited");
  assert.equal(leftVisit!.exitedAt!.getTime(), leftAt.getTime(), "later machine exit replaces the completion time, earlier never moves it back");
  const exitLogs = await db.select().from(washVisitEventsTable).where(and(eq(washVisitEventsTable.visitId, visit.id), eq(washVisitEventsTable.eventType, "machine_exit")));
  assert.equal(exitLogs.length, 2);
  assert.ok(exitLogs.some((row) => row.message.includes("42 giây")));
  assert.equal((await postEvents(event("vehicle.exited", null))).body.results[0].error, "VISIT_REQUIRED");
  assert.equal((await postEvents(event("vehicle.exited", 2_000_000_000))).body.results[0].error, "VISIT_NOT_FOUND");
  const history = await db.select().from(washVisitStatusHistoriesTable).where(eq(washVisitStatusHistoriesTable.visitId, visit.id));
  assert.deepEqual(history.map((row) => row.nextStatus).sort(), ["exited", "waiting", "washing"]);
  const [order] = await db.select().from(washOrdersTable).where(eq(washOrdersTable.visitId, visit.id));
  assert.equal(order!.paymentStatus, "paid");
  const receipts = await db.select().from(branchTransactionsTable).where(eq(branchTransactionsTable.visitId, visit.id));
  assert.equal(receipts.length, 1);
  assert.equal(Number(receipts[0]!.amount), 60000);
});

test("gateway retries are idempotent", async () => {
  const created = await createVisit();
  const id = Number(`2${Date.now() % 1e9}`);
  await sepay(created.body.code, 60000, id);
  const retry = await sepay(created.body.code, 60000, id);
  assert.equal(retry.body.processed, 0);
  const receipts = await db.select().from(branchTransactionsTable).where(eq(branchTransactionsTable.visitId, created.body.id));
  assert.equal(receipts.length, 1);
  // Paid customer never drove in: abandoned -> credit.
  const abandoned = await postEvents(event("wash.abandoned", created.body.id));
  assert.equal(abandoned.body.results[0].status, "accepted");
  const view = await call(`/api/device/visits/${created.body.id}`);
  assert.equal(view.body.outcome, "abandoned");
  assert.equal(view.body.order.paymentStatus, "credited");
  const credits = await db.select().from(kioskCreditsTable).where(eq(kioskCreditsTable.visitId, created.body.id));
  assert.equal(credits.length, 1);
  assert.equal(credits[0]!.reason, "abandoned");
});

test("cancelled visit: money arriving late becomes a credit", async () => {
  const created = await createVisit();
  const cancelled = await call(`/api/device/visits/${created.body.id}/cancel`, { method: "POST", body: { reason: "payment_timeout" } });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.status, "cancelled");
  const late = await sepay(created.body.code, 60000, Number(`3${Date.now() % 1e9}`));
  assert.equal(late.body.processed, 1);
  const credits = await db.select().from(kioskCreditsTable).where(eq(kioskCreditsTable.visitId, created.body.id));
  assert.equal(credits.length, 1);
  assert.equal(credits[0]!.reason, "late_payment");
  const [order] = await db.select().from(washOrdersTable).where(eq(washOrdersTable.visitId, created.body.id));
  assert.equal(order!.paymentStatus, "unpaid");
});

test("short transfer is credited; Casso full payment then a machine fault credits the customer", async () => {
  const created = await createVisit();
  const visit = created.body;
  await sepay(visit.code, 20000, Number(`4${Date.now() % 1e9}`));
  assert.equal((await call(`/api/device/visits/${visit.id}/payment`)).body.paymentStatus, "unpaid");

  const body = {
    error: 0,
    data: {
      id: Number(`5${Date.now() % 1e9}`),
      reference: "FT-CASSO",
      description: `${visit.code} thanh toan`,
      amount: 60000,
      runningBalance: 0,
      transactionDateTime: "2026-12-05 14:05:00",
      accountNumber: ACCOUNT,
      bankName: "VCB",
      bankAbbreviation: "VCB",
      virtualAccountNumber: "",
      virtualAccountName: "",
      counterAccountName: "",
      counterAccountNumber: "",
      counterAccountBankId: "",
      counterAccountBankName: "",
    },
  };
  const t = String(Date.now());
  const bad = await call("/api/payment-webhooks/casso", { method: "POST", auth: null, headers: { "x-casso-signature": `t=${t},v1=${"0".repeat(128)}` }, body });
  assert.equal(bad.status, 401);
  const ok = await call("/api/payment-webhooks/casso", { method: "POST", auth: null, headers: { "x-casso-signature": `t=${t},v1=${cassoSignature(CASSO_SECRET, t, body)}` }, body });
  assert.equal(ok.status, 200);
  assert.equal((await call(`/api/device/visits/${visit.id}/payment`)).body.paymentStatus, "paid");

  await postEvents(event("wash.started", visit.id));
  const faulted = await postEvents({ ...event("wash.faulted", visit.id), errorCode: "E42" } as never);
  assert.equal(faulted.body.results[0].status, "accepted");
  const credits = await db.select().from(kioskCreditsTable).where(eq(kioskCreditsTable.visitId, visit.id));
  assert.deepEqual(credits.map((c) => c.reason).sort(), ["faulted", "underpayment"]);
  const [session] = await db.select().from(machineSessionsTable).where(eq(machineSessionsTable.visitId, visit.id));
  assert.equal(session!.status, "faulted");
  assert.equal(session!.errorCode, "E42");
  const [row] = await db.select().from(washVisitsTable).where(eq(washVisitsTable.id, visit.id));
  assert.equal(row!.status, "exited");
});

test("transfer into another account is not trusted", async () => {
  const created = await createVisit();
  const response = await call("/api/payment-webhooks/sepay", {
    method: "POST",
    auth: null,
    headers: { authorization: `Apikey ${SEPAY_KEY}` },
    body: { id: Number(`6${Date.now() % 1e9}`), transactionDate: "2026-12-05 14:00:00", accountNumber: "999999", content: created.body.code, transferType: "in", transferAmount: 60000 },
  });
  assert.equal(response.status, 200);
  assert.equal((await call(`/api/device/visits/${created.body.id}/payment`)).body.paymentStatus, "unpaid");
  await call(`/api/device/visits/${created.body.id}/cancel`, { method: "POST", body: {} });
});

test("commands are delivered once and acknowledged", async () => {
  const [command] = await db.insert(machineCommandsTable).values({
    deviceId,
    branchId,
    commandType: "test_program",
    payload: { programId: 2 },
    expiresAt: new Date(Date.now() + 60_000),
  }).returning();
  const heartbeat = await call("/api/device/heartbeat", { method: "POST", body: { status: "online" } });
  assert.equal(heartbeat.body.pendingCommands, 1);
  const pulled = await call("/api/device/commands");
  assert.equal(pulled.body.commands.length, 1);
  assert.equal(pulled.body.commands[0].status, "sent");
  assert.equal((await call(`/api/device/commands/${command!.id}/ack`, { method: "POST", body: { status: "acknowledged" } })).body.status, "acknowledged");
  assert.equal((await call(`/api/device/commands/${command!.id}/ack`, { method: "POST", body: { status: "verified", message: "OK" } })).body.status, "verified");
  assert.equal((await call(`/api/device/commands/${command!.id}/ack`, { method: "POST", body: { status: "acknowledged" } })).status, 409);
  assert.equal((await call("/api/device/commands")).body.commands.length, 0);
});


test("rating after exit is stored; credits carry phone and plate", async () => {
  token = await (async () => {
    const id = randomUUID();
    const secret = newDeviceSecret();
    const fresh = formatDeviceToken(id, secret);
    await db.insert(deviceCredentialsTable).values({ id, deviceId, tokenPrefix: tokenPrefix(fresh), secretHash: hashDeviceSecret(secret) });
    return fresh;
  })();
  const created = await call("/api/device/visits", {
    method: "POST",
    headers: { "idempotency-key": randomUUID() },
    body: { packageId: `BASIC_${runId}`, expectedAmount: 50000, plateNumber: `51K-${runId.slice(0, 5)}`, customerPhone: "0901 234 567" },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  await sepay(created.body.code, 50000, Number(`7${Date.now() % 1e9}`));
  await postEvents(event("wash.abandoned", created.body.id));
  const rated = await postEvents(event("visit.rated", created.body.id, { stars: 4 }));
  assert.equal(rated.body.results[0].status, "accepted");
  assert.equal((await postEvents(event("visit.rated", created.body.id, { stars: 9 }))).body.results[0].error, "INVALID_RATING");
  const [session] = await db.select().from(machineSessionsTable).where(eq(machineSessionsTable.visitId, created.body.id));
  assert.equal(session!.rating, 4);
  const [credit] = await db.select().from(kioskCreditsTable).where(eq(kioskCreditsTable.visitId, created.body.id));
  assert.equal(credit!.customerPhone, "0901234567");
  assert.equal(credit!.plateNumber, `51K-${runId.slice(0, 5)}`.toUpperCase());
});

test("wallet payments: MoMo, ZaloPay and VNPay intents are confirmed by signed callbacks", async () => {
  const wallet = await import("../src/lib/walletPayments");
  Object.assign(process.env, {
    MOMO_PARTNER_CODE: "MOMOTEST", MOMO_ACCESS_KEY: "ak", MOMO_SECRET_KEY: "sk",
    ZALOPAY_APP_ID: "2553", ZALOPAY_KEY1: "k1", ZALOPAY_KEY2: "k2",
    VNPAY_TMN_CODE: "TMNTEST", VNPAY_HASH_SECRET: "vnsecret",
    PUBLIC_BASE_URL: "https://wc.example",
  });
  const requests: Array<{ url: string; body: string }> = [];
  wallet.setWalletFetcherForTests(async (url, init) => {
    requests.push({ url, body: init.body });
    if (url.includes("momo")) {
      const body = JSON.parse(init.body);
      return { ok: true, status: 200, json: async () => ({ resultCode: 0, orderId: body.orderId, qrCodeUrl: "momo://qr", deeplink: "momo://app", payUrl: "https://test-payment.momo.vn/pay" }) };
    }
    return { ok: true, status: 200, json: async () => ({ return_code: 1, order_url: "https://zp/order", qr_code: "zp-qr", zp_trans_token: "tok" }) };
  });
  const config = await call("/api/device/config");
  assert.deepEqual(config.body.payment.methods, ["vietqr", "momo", "zalopay", "vnpay"]);

  // MoMo
  let created = await createVisit();
  let visitId = created.body.id;
  const momo = await call(`/api/device/visits/${visitId}/payment-intents`, { method: "POST", headers: { "idempotency-key": randomUUID() }, body: { method: "momo" } });
  assert.equal(momo.status, 201, JSON.stringify(momo.body));
  assert.equal(momo.body.method, "momo");
  assert.equal(momo.body.qrString, "momo://qr");
  const momoCreate = JSON.parse(requests.at(-1)!.body);
  assert.equal(momoCreate.ipnUrl, "https://wc.example/api/payment-callbacks/momo");
  assert.equal(momoCreate.signature, wallet.momoSignature("sk", { ...momoCreate, accessKey: "ak" }, ["accessKey", "amount", "extraData", "ipnUrl", "orderId", "orderInfo", "partnerCode", "redirectUrl", "requestId", "requestType"]));
  const ipn: Record<string, unknown> = {
    partnerCode: "MOMOTEST", orderId: momoCreate.orderId, requestId: momoCreate.requestId, amount: 60000, orderInfo: momoCreate.orderInfo,
    orderType: "momo_wallet", transId: 4088878653, resultCode: 0, message: "Thành công.", payType: "qr", responseTime: Date.now(), extraData: "",
  };
  ipn.signature = wallet.momoSignature("sk", { ...ipn, accessKey: "ak" }, ["accessKey", "amount", "extraData", "message", "orderId", "orderInfo", "orderType", "partnerCode", "payType", "requestId", "responseTime", "resultCode", "transId"]);
  assert.equal((await call("/api/payment-callbacks/momo", { method: "POST", auth: null, body: { ...ipn, signature: "00" } })).status, 400);
  assert.equal((await call("/api/payment-callbacks/momo", { method: "POST", auth: null, body: ipn })).status, 204);
  let status = await call(`/api/device/visits/${visitId}/payment`);
  assert.equal(status.body.paymentStatus, "paid");
  assert.equal(status.body.paidMethod, "momo");
  assert.equal((await call("/api/payment-callbacks/momo", { method: "POST", auth: null, body: ipn })).status, 204, "retry is acknowledged");
  assert.equal((await db.select().from(branchTransactionsTable).where(eq(branchTransactionsTable.visitId, visitId))).length, 1);
  await postEvents(event("wash.started", visitId), event("wash.completed", visitId));

  // ZaloPay
  created = await createVisit();
  visitId = created.body.id;
  const zp = await call(`/api/device/visits/${visitId}/payment-intents`, { method: "POST", headers: { "idempotency-key": randomUUID() }, body: { method: "zalopay" } });
  assert.equal(zp.status, 201);
  assert.equal(zp.body.qrString, "zp-qr");
  const zpForm = new URLSearchParams(requests.at(-1)!.body);
  assert.match(zpForm.get("app_trans_id")!, /^\d{6}_WC\d+X/);
  assert.equal(zpForm.get("mac"), wallet.zalopayOrderMac("k1", {
    app_id: "2553", app_trans_id: zpForm.get("app_trans_id")!, app_user: zpForm.get("app_user")!, amount: 60000,
    app_time: Number(zpForm.get("app_time")), embed_data: "{}", item: "[]",
  }));
  const data = JSON.stringify({ app_id: 2553, app_trans_id: zpForm.get("app_trans_id"), amount: 60000, zp_trans_id: 240101000000001, server_time: Date.now() });
  const { createHmac } = await import("node:crypto");
  const bad = await call("/api/payment-callbacks/zalopay", { method: "POST", auth: null, body: { data, mac: "00", type: 1 } });
  assert.equal(bad.body.return_code, -1);
  const good = await call("/api/payment-callbacks/zalopay", { method: "POST", auth: null, body: { data, mac: createHmac("sha256", "k2").update(data).digest("hex"), type: 1 } });
  assert.equal(good.body.return_code, 1);
  status = await call(`/api/device/visits/${visitId}/payment`);
  assert.equal(status.body.paidMethod, "zalopay");
  await postEvents(event("wash.started", visitId), event("wash.completed", visitId));

  // VNPay: URL is the QR; IPN arrives as a signed GET.
  created = await createVisit();
  visitId = created.body.id;
  const vn = await call(`/api/device/visits/${visitId}/payment-intents`, { method: "POST", headers: { "idempotency-key": randomUUID() }, body: { method: "vnpay" } });
  assert.equal(vn.status, 201);
  const url = new URL(vn.body.qrString);
  assert.equal(url.searchParams.get("vnp_Amount"), "6000000");
  const signed: Record<string, string> = {};
  url.searchParams.forEach((value, key) => { if (key !== "vnp_SecureHash") signed[key] = value; });
  assert.equal(url.searchParams.get("vnp_SecureHash"), wallet.vnpaySignature("vnsecret", signed));
  const ipnParams: Record<string, string> = {
    vnp_TmnCode: "TMNTEST", vnp_Amount: "6000000", vnp_TxnRef: url.searchParams.get("vnp_TxnRef")!, vnp_OrderInfo: "Rua xe thanh toan",
    vnp_ResponseCode: "00", vnp_TransactionStatus: "00", vnp_TransactionNo: "14000001", vnp_PayDate: "20261205140000", vnp_BankCode: "NCB",
  };
  const query = `${wallet.vnpayQuery(ipnParams)}&vnp_SecureHash=${wallet.vnpaySignature("vnsecret", ipnParams)}`;
  assert.equal((await call(`/api/payment-callbacks/vnpay?${query.replace("vnp_Amount=6000000", "vnp_Amount=100")}`, { auth: null })).body.RspCode, "97");
  assert.equal((await call(`/api/payment-callbacks/vnpay?${query}`, { auth: null })).body.RspCode, "00");
  assert.equal((await call(`/api/payment-callbacks/vnpay?${query}`, { auth: null })).body.RspCode, "02");
  status = await call(`/api/device/visits/${visitId}/payment`);
  assert.equal(status.body.paidMethod, "vnpay");
  assert.equal(status.body.confirmedBy, "vnpay");
  await postEvents(event("wash.started", visitId), event("wash.completed", visitId));

  // Switching back to VietQR cancels the pending wallet intent.
  created = await createVisit();
  visitId = created.body.id;
  await call(`/api/device/visits/${visitId}/payment-intents`, { method: "POST", headers: { "idempotency-key": randomUUID() }, body: { method: "momo" } });
  const back = await call(`/api/device/visits/${visitId}/payment-intents`, { method: "POST", headers: { "idempotency-key": randomUUID() }, body: { method: "vietqr" } });
  assert.equal(back.body.method, "vietqr");
  assert.match(back.body.qrString, /^000201/);
  await call(`/api/device/visits/${visitId}/cancel`, { method: "POST", body: {} });
  wallet.setWalletFetcherForTests(null);
});

test("ANPR: camera read pre-fills the kiosk, links the visit and logs the exit", async () => {
  const digits = String(10000 + Math.floor(Math.random() * 89999));
  const key = `51A${digits}`;
  const [user] = await db.insert(usersTable).values({
    name: "Nguyễn Văn An", phone: `09${digits}${runId.replace(/\D/g, "").padEnd(3, "7").slice(0, 3)}`, passwordHash: "x",
  }).returning();
  await db.insert(membershipsTable).values({ userId: user!.id, tier: "gold" });
  const [vehicle] = await db.insert(vehiclesTable).values({ customerId: user!.id, plateNumber: `51A-${digits.slice(0, 3)}.${digits.slice(3)}`, vehicleType: "car" }).returning();
  await db.insert(vehiclePlateHistoryTable).values({ vehicleId: vehicle!.id, plateNumber: vehicle!.plateNumber, normalizedPlate: key });

  const read = { externalEventId: `cam-${runId}-1`, rawPlate: `51A ${digits.slice(0, 3)}.${digits.slice(3)}`, confidence: 82.5, capturedAt: new Date().toISOString() };
  const stored = await call("/api/device/anpr/events", { method: "POST", body: read });
  assert.equal(stored.status, 201, JSON.stringify(stored.body));
  assert.equal(stored.body.plateNumber, key);
  assert.equal(stored.body.displayPlate, `51A-${digits.slice(0, 3)}.${digits.slice(3)}`);
  assert.equal(stored.body.needsConfirmation, true);
  assert.equal(stored.body.direction, "entry");
  assert.deepEqual(stored.body.vehicle, { id: vehicle!.id, vehicleType: "car" });
  assert.equal(stored.body.customer.displayName, "Nguyễn V. A.");
  assert.equal(stored.body.customer.tier, "gold");
  assert.match(stored.body.customer.phoneMasked, /^09\d\*+\d{3}$/);
  const replay = await call("/api/device/anpr/events", { method: "POST", body: read });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.eventId, stored.body.eventId);

  const latest = await call("/api/device/anpr/latest");
  assert.equal(latest.status, 200);
  assert.equal(latest.body.detection.eventId, stored.body.eventId);

  const missing = await call("/api/device/visits", {
    method: "POST", headers: { "idempotency-key": randomUUID() },
    body: { packageId: `BASIC_${runId}`, expectedAmount: 50000, anprEventId: randomUUID() },
  });
  assert.equal(missing.status, 422);
  assert.equal(missing.body.code, "ANPR_NOT_FOUND");
  const noPlate = await call("/api/device/visits", {
    method: "POST", headers: { "idempotency-key": randomUUID() },
    body: { packageId: `BASIC_${runId}`, expectedAmount: 50000, anprEventId: stored.body.eventId, plateSource: "anpr_corrected" },
  });
  assert.equal(noPlate.status, 422);
  assert.equal(noPlate.body.code, "PLATE_REQUIRED");

  const created = await call("/api/device/visits", {
    method: "POST", headers: { "idempotency-key": randomUUID() },
    body: { packageId: `BASIC_${runId}`, expectedAmount: 50000, anprEventId: stored.body.eventId, plateSource: "anpr" },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const [visit] = await db.select().from(washVisitsTable).where(eq(washVisitsTable.id, created.body.id));
  assert.equal(visit!.anprEventId, stored.body.eventId);
  assert.equal(visit!.customerId, user!.id);
  assert.equal(visit!.vehicleId, vehicle!.id);
  assert.equal(visit!.confidence, 83);
  const [session] = await db.select().from(machineSessionsTable).where(eq(machineSessionsTable.visitId, created.body.id));
  assert.equal(session!.customerPhone, user!.phone);
  const [anprEvent] = await db.select().from(anprEventsTable).where(eq(anprEventsTable.id, stored.body.eventId));
  assert.equal(anprEvent!.processingStatus, "accepted");
  const [decision] = await db.select().from(anprReviewDecisionsTable).where(eq(anprReviewDecisionsTable.eventId, stored.body.eventId));
  assert.equal(decision!.decision, "accepted");
  assert.equal((await call("/api/device/anpr/latest")).body.detection, null);

  assert.equal((await call(`/api/device/visits/${created.body.id}/cancel`, { method: "POST", body: { reason: "customer_cancelled" } })).status, 200);
  const reused = await call("/api/device/visits", {
    method: "POST", headers: { "idempotency-key": randomUUID() },
    body: { packageId: `BASIC_${runId}`, expectedAmount: 50000, anprEventId: stored.body.eventId },
  });
  assert.equal(reused.status, 409);
  assert.equal(reused.body.code, "ANPR_ALREADY_USED");

  const exit = await call("/api/device/anpr/events", {
    method: "POST",
    body: { externalEventId: `cam-${runId}-2`, rawPlate: key, confidence: 95, capturedAt: new Date().toISOString(), direction: "exit" },
  });
  assert.equal(exit.status, 201, JSON.stringify(exit.body));
  assert.equal(exit.body.direction, "exit");
  assert.equal(exit.body.needsConfirmation, false);
  const logs = await db.select().from(washVisitEventsTable).where(and(eq(washVisitEventsTable.visitId, created.body.id), eq(washVisitEventsTable.eventType, "anpr_exit")));
  assert.equal(logs.length, 1);
  assert.equal((await call("/api/device/anpr/latest")).body.detection, null);
});

test("unregistered plate: kiosk captures the owner, registered plates ignore it", async () => {
  const digits = String(10000 + Math.floor(Math.random() * 89999));
  const plate = `30K-${digits.slice(0, 3)}.${digits.slice(3)}`;
  const key = `30K${digits}`;
  const phone = `08${digits}${String(Math.floor(Math.random() * 900) + 100)}`;
  const visitWith = (body: Record<string, unknown>, idem = randomUUID()) => call("/api/device/visits", {
    method: "POST", headers: { "idempotency-key": idem },
    body: { packageId: `BASIC_${runId}`, expectedAmount: 50000, plateNumber: plate, ...body },
  });
  const cancel = async (id: number) => assert.equal((await call(`/api/device/visits/${id}/cancel`, { method: "POST", body: { reason: "customer_cancelled" } })).status, 200);

  const setOwnerInfo = async (ownerInfo: string | undefined) => {
    const [row] = await db.select().from(devicesTable).where(eq(devicesTable.id, deviceId));
    const cfg = row!.configuration as { kiosk: Record<string, unknown> };
    const kiosk = { ...cfg.kiosk };
    if (ownerInfo) kiosk.ownerInfo = ownerInfo; else delete kiosk.ownerInfo;
    await db.update(devicesTable).set({ configuration: { ...cfg, kiosk }, updatedAt: new Date() }).where(eq(devicesTable.id, deviceId));
  };
  await setOwnerInfo(undefined);
  assert.equal((await call("/api/device/config")).body.ownerInfo, "required", "required by default");
  await setOwnerInfo("optional");
  assert.equal((await call("/api/device/config")).body.ownerInfo, "optional");
  for (const owner of [
    { name: "A", phone, consent: true },
    { name: "Trần Bình", phone: "12345", consent: true },
    { name: "Trần Bình", phone, consent: false },
    { name: "   ", phone, consent: true },
  ]) {
    const bad = await visitWith({ owner });
    assert.equal(bad.status, 422, JSON.stringify(owner));
    assert.equal(bad.body.code, "OWNER_INVALID");
  }

  // Optional mode: no owner is fine and registers nothing.
  const walkin = await visitWith({});
  assert.equal(walkin.status, 201, JSON.stringify(walkin.body));
  assert.equal(walkin.body.customerName ?? "Khách tự phục vụ", "Khách tự phục vụ");
  await cancel(walkin.body.id);
  assert.equal((await db.select().from(vehiclePlateHistoryTable).where(eq(vehiclePlateHistoryTable.normalizedPlate, key))).length, 0);

  // Required mode refuses an unregistered plate without owner.
  await setOwnerInfo(undefined);
  assert.equal((await call("/api/device/config")).body.ownerInfo, "required");
  const missing = await visitWith({});
  assert.equal(missing.status, 422);
  assert.equal(missing.body.code, "OWNER_REQUIRED");

  // Owner typed on the kiosk: customer, consent, vehicle, plate history and link are created once.
  const idem = randomUUID();
  const created = await visitWith({ owner: { name: "  Trần   Bình ", phone, consent: true } }, idem);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const replay = await visitWith({ owner: { name: "Trần Bình", phone, consent: true } }, idem);
  assert.equal(replay.status, 200);
  assert.equal(replay.body.id, created.body.id);
  const [visit] = await db.select().from(washVisitsTable).where(eq(washVisitsTable.id, created.body.id));
  const [customer] = await db.select().from(usersTable).where(eq(usersTable.phone, phone));
  assert.equal(customer!.name, "Trần Bình");
  assert.equal(customer!.role, "customer");
  assert.equal(visit!.customerId, customer!.id);
  assert.equal(visit!.customerName, "Trần Bình");
  const history = await db.select().from(vehiclePlateHistoryTable).where(eq(vehiclePlateHistoryTable.normalizedPlate, key));
  assert.equal(history.length, 1);
  assert.equal(history[0]!.source, "kiosk");
  assert.equal(visit!.vehicleId, history[0]!.vehicleId);
  const [vehicle] = await db.select().from(vehiclesTable).where(eq(vehiclesTable.id, history[0]!.vehicleId));
  assert.equal(vehicle!.customerId, customer!.id);
  assert.equal(vehicle!.vehicleType, "car");
  assert.equal((await db.select().from(vehicleCustomerLinksTable).where(eq(vehicleCustomerLinksTable.vehicleId, vehicle!.id))).length, 1);
  const consents = await db.select().from(customerConsentsTable).where(eq(customerConsentsTable.customerId, customer!.id));
  assert.equal(consents.length, 1);
  assert.equal(consents[0]!.source, "kiosk");
  assert.equal(consents[0]!.decision, "granted");
  const [session] = await db.select().from(machineSessionsTable).where(eq(machineSessionsTable.visitId, created.body.id));
  assert.equal(session!.customerPhone, phone);
  await cancel(created.body.id);

  // Next time the plate is registered: owner is ignored and nothing is overwritten.
  const again = await visitWith({ owner: { name: "Người Khác", phone: `07${phone.slice(2)}`, consent: true } });
  assert.equal(again.status, 201, JSON.stringify(again.body));
  const [secondVisit] = await db.select().from(washVisitsTable).where(eq(washVisitsTable.id, again.body.id));
  assert.equal(secondVisit!.customerId, customer!.id);
  assert.equal(secondVisit!.vehicleId, vehicle!.id);
  assert.equal(secondVisit!.customerName, "Trần Bình");
  assert.equal((await db.select().from(usersTable).where(eq(usersTable.phone, `07${phone.slice(2)}`))).length, 0);
  assert.equal((await db.select().from(vehiclePlateHistoryTable).where(eq(vehiclePlateHistoryTable.normalizedPlate, key))).length, 1);
  await cancel(again.body.id);

  // The kiosk can ask about a typed plate: the owner comes back masked, and nothing is recorded.
  const known = await call(`/api/device/vehicles/lookup?plate=${encodeURIComponent(plate)}`);
  assert.equal(known.status, 200, JSON.stringify(known.body));
  assert.equal(known.body.plateNumber, key);
  assert.equal(known.body.vehicle.vehicleType, "car");
  assert.equal(known.body.customer.displayName, "Trần B.");
  assert.equal(known.body.customer.hasApp, false);
  assert.ok(!JSON.stringify(known.body).includes(phone), "the full phone never reaches the kiosk");
  assert.equal(known.body.lastWash, null, "cancelled visits are not a wash");
  const unknown = await call("/api/device/vehicles/lookup?plate=99Z00001");
  assert.equal(unknown.body.vehicle, null);
  assert.equal(unknown.body.customer, null);
  assert.equal((await call("/api/device/vehicles/lookup?plate=--")).status, 400);
  assert.equal((await call(`/api/device/vehicles/lookup?plate=${key}`, { auth: null })).status, 401);

  const washed = await visitWith({});
  await sepay(washed.body.code, 50000, Number(`8${Date.now() % 1e9}`));
  await postEvents(event("wash.started", washed.body.id));
  await postEvents(event("wash.completed", washed.body.id));
  assert.equal((await call(`/api/device/vehicles/lookup?plate=${key}`)).body.lastWash.packageId, `BASIC_${runId}`);

  await setOwnerInfo("optional");
});

test("a package can be limited to some vehicle types, and the kiosk can call staff", async () => {
  const [row] = await db.select().from(devicesTable).where(eq(devicesTable.id, deviceId));
  const cfg = row!.configuration as { kiosk: { packages: Record<string, object> } };
  const code = `BASIC_${runId}`;
  const save = (vehicleTypes?: string[]) => db.update(devicesTable).set({
    configuration: { ...cfg, kiosk: { ...cfg.kiosk, packages: { ...cfg.kiosk.packages, [code]: { ...cfg.kiosk.packages[code], ...(vehicleTypes ? { vehicleTypes } : {}) } } } },
    updatedAt: new Date(),
  }).where(eq(devicesTable.id, deviceId));
  const sold = async () => (await call("/api/device/config")).body.packages.some((item: { id: string }) => item.id === code);
  await save(["motorcycle"]);
  assert.equal(await sold(), false);
  await save(["car"]);
  assert.equal(await sold(), true);
  await save();
  const help = await postEvents(event("kiosk.help_requested", null, { step: "pay" }));
  assert.equal(help.body.results[0].status, "accepted");
});

test("photos: the newest car picture of a camera, package photo from the catalog, station photos", async () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(`car ${runId}`)]);
  const read = async (n: number, photo?: string) => (await call("/api/device/anpr/events", {
    method: "POST", body: { externalEventId: `photo-${runId}-${n}`, rawPlate: `51F${20000 + n}`, confidence: 97, capturedAt: new Date().toISOString(), ...(photo ? { photo } : {}) },
  })).body as { eventId: string; hasPhoto: boolean };
  const picture = (id: string, auth = token) => fetch(`${baseUrl}/api/device/anpr/events/${id}/photo`, { headers: { authorization: `Bearer ${auth}` } });
  const first = await read(1, jpeg.toString("base64"));
  assert.equal(first.hasPhoto, true);
  const shown = await picture(first.eventId);
  assert.equal(shown.headers.get("content-type"), "image/jpeg");
  assert.equal(shown.headers.get("cache-control"), "no-store");
  assert.deepEqual(Buffer.from(await shown.arrayBuffer()), jpeg);
  assert.equal((await call("/api/device/anpr/latest")).body.detection.hasPhoto, true);
  assert.equal((await picture(first.eventId, "wcd_x")).status, 401);

  const second = await read(2, Buffer.from("<svg onload=alert(1)>").toString("base64"));
  assert.equal(second.hasPhoto, false, "only a JPEG is kept, the plate read itself still counts");
  assert.equal((await picture(first.eventId)).status, 404, "the picture of the car before is dropped");
  assert.equal((await call("/api/device/anpr/latest")).body.detection.hasPhoto, false);

  const code = `BASIC_${runId}`;
  const [item] = await db.insert(serviceCatalogItemsTable).values({ code, itemType: "service", name: "Rửa cơ bản" }).returning();
  await db.insert(serviceMasterDetailsTable).values({ catalogItemId: item!.id, imageUrl: "http://example.com/plain.jpg" });
  const config = async () => (await call("/api/device/config")).body;
  const plain = await config();
  assert.equal(plain.packages[0].imageUrl, null, "the kiosk page cannot show a picture that is not https");
  await db.update(serviceMasterDetailsTable).set({ imageUrl: "https://example.com/basic.jpg" }).where(eq(serviceMasterDetailsTable.catalogItemId, item!.id));
  const withPhoto = await config();
  assert.equal(withPhoto.packages[0].imageUrl, "https://example.com/basic.jpg");
  assert.notEqual(withPhoto.configVersion, plain.configVersion, "kiosks notice a new photo");
  assert.deepEqual(withPhoto.station.photos, { welcome: "", motorcycle: "", car: "", commercial: "" });
});

// ----- kiosk web app (artifacts/washconnect/public/kiosk) against the real device API -----

type WebKiosk = {
  S: { clock: number; outbox: Array<{ path: string }>; customers: unknown[]; orders: unknown[] };
  k: { step: string; err: string; net: boolean; paused: boolean; sid: string | null; code: string; form: unknown };
  m: { status: string };
  cfgNow: { configVersion: string } | null;
  onRestart?: () => void;
  loadConfig(): Promise<unknown>;
  heartbeat(): Promise<unknown>;
  watchCamera(tap: boolean): Promise<boolean>;
  watchPayment(force: boolean): Promise<void>;
  watchVisit(): Promise<void>;
  come(): Promise<void>;
  flushOut(): Promise<void>;
  tick(ms: number): void;
  confirmPlate(k: string): void;
  field(k: string, at: string): void;
  key(k: string, ch: string): void;
  register(k: string): void;
  pick(k: string, code: string): void;
  toOrder(k: string): void;
  choose(k: string, method: string): Promise<void>;
  start(m: string): boolean;
  finish(m: string, by?: string): void;
  cancel(k: string): void;
  help(k: string): void;
  orderOf(sid: string | null): { visit: number; code: string; status: string } | null;
  current(order: unknown): { qr: string } | null;
};

/** Loads the browser files as the kiosk page does; `net.up = false` pulls the network cable. */
async function webKiosk() {
  const folder = resolve(process.cwd(), "../washconnect/public/kiosk");
  const page: Record<string, unknown> = { crypto: globalThis.crypto };
  const context = createContext({ window: page, console, setTimeout, clearTimeout, Date });
  for (const file of ["core.js", "live-station.js"]) runInContext(await readFile(resolve(folder, file), "utf8"), context);
  const net = { up: true };
  const request = async (method: string, path: string, body: unknown, headers: Record<string, string>) => {
    if (!net.up) throw new Error("offline");
    return call(path, { method, body, headers });
  };
  const Station = page.LiveStation as new (state: unknown, request: unknown) => WebKiosk;
  const kiosk = new Station(null, request);
  await kiosk.loadConfig();
  return { kiosk, net, type: (text: string) => { for (const ch of text) kiosk.key(kiosk.k.code, ch === " " ? "SPACE" : ch); } };
}

async function cameraReads(plate: string, confidence = 97) {
  const response = await call("/api/device/anpr/events", {
    method: "POST",
    body: { externalEventId: randomUUID(), rawPlate: plate, confidence, capturedAt: new Date().toISOString(), direction: "entry" },
  });
  assert.equal(response.status, 201, JSON.stringify(response.body));
}

test("kiosk web: new car registers, pays and washes; the next visit is recognised", async () => {
  const digits = String(10000 + Math.floor(Math.random() * 89999));
  const phone = `09${digits}${String(Math.floor(Math.random() * 900) + 100)}`;
  const code = `BASIC_${runId}`;
  const { kiosk, type } = await webKiosk();
  const k = kiosk.k;
  assert.equal(k.paused, false);
  await kiosk.heartbeat();

  await cameraReads(`51K${digits}`);
  assert.equal(await kiosk.watchCamera(false), true, "the car at the line opens a session by itself");
  kiosk.tick(1500);
  assert.equal(k.step, "found");
  kiosk.tick(10_000);
  assert.equal(k.step, "found", "an unknown car waits for the customer to confirm the plate");
  kiosk.confirmPlate("K01");
  assert.equal(k.step, "join");
  type("LAN ANH");
  kiosk.field("K01", "phone");
  type(phone);
  kiosk.register("K01");
  assert.equal(k.step, "service", k.err);
  kiosk.pick("K01", code);
  kiosk.toOrder("K01");
  await kiosk.choose("K01", "QR");
  assert.equal(k.step, "pay", k.err);
  const order = kiosk.orderOf(k.sid)!;
  assert.match(kiosk.current(order)!.qr, /^000201010212.*6304[0-9A-F]{4}$/, "the QR is the bank's own code");
  assert.equal(kiosk.start("M01"), false, "no wash before the money arrives");
  await kiosk.watchPayment(false);
  assert.equal(k.step, "pay");

  await sepay(order.code, 50000, Number(`81${Date.now() % 1e8}`));
  await kiosk.watchPayment(false);
  assert.equal(k.step, "paid");
  kiosk.tick(3000);
  assert.equal(k.step, "follow");
  assert.equal(kiosk.start("M01"), true);
  await kiosk.flushOut();
  assert.equal((await call(`/api/device/visits/${order.visit}`)).body.status, "washing");
  await kiosk.watchVisit();
  assert.equal(k.step, "follow");
  kiosk.tick(299_000);
  assert.equal(order.status, "IN_PROGRESS");
  kiosk.tick(1_000);
  assert.equal(order.status, "COMPLETED");
  await kiosk.flushOut();
  const [visit] = await db.select().from(washVisitsTable).where(eq(washVisitsTable.id, order.visit));
  assert.equal(visit!.status, "exited");
  assert.equal(visit!.customerName, "Lan Anh");
  assert.ok(visit!.anprEventId, "the visit keeps the camera read");
  assert.equal((await db.select().from(usersTable).where(eq(usersTable.phone, phone))).length, 1);
  for (let i = 0; i < 6; i++) kiosk.tick(5000);
  assert.equal(k.step, "welcome");
  assert.ok(!JSON.stringify(kiosk.S).includes(phone), "customer data leaves the screen with the customer");

  await cameraReads(`51K${digits}`);
  assert.equal(await kiosk.watchCamera(false), true);
  kiosk.tick(1500);
  assert.equal(k.step, "found");
  kiosk.tick(4100);
  assert.equal(k.step, "service", "a known car goes on without typing anything");
  kiosk.cancel("K01");
  assert.equal(await kiosk.watchCamera(false), false, "the same read does not reopen by itself");
  await kiosk.come();
  assert.equal(k.step, "detecting", "touching start takes the car at the line");
  kiosk.cancel("K01");
});

test("kiosk web: cancel, late money, lost network and staff closing the visit", async () => {
  const digits = String(10000 + Math.floor(Math.random() * 89999));
  const { kiosk, net } = await webKiosk();
  const k = kiosk.k;
  const code = `BASIC_${runId}`;
  const buy = async (plate: string) => {
    await cameraReads(plate);
    assert.equal(await kiosk.watchCamera(false), true);
    kiosk.tick(1500);
    kiosk.confirmPlate("K01");
    (kiosk as unknown as { skipJoin(c: string): void }).skipJoin("K01");
    kiosk.pick("K01", code);
    kiosk.toOrder("K01");
    await kiosk.choose("K01", "QR");
    assert.equal(k.step, "pay", k.err);
    return kiosk.orderOf(k.sid)!;
  };

  // Cancelled at the kiosk: cancelled in WashConnect, so the bay is free again.
  const first = await buy(`60A${digits}`);
  kiosk.cancel("K01");
  await kiosk.flushOut();
  assert.equal((await call(`/api/device/visits/${first.visit}`)).body.status, "cancelled");

  // Money lands at the very moment of cancelling: the paid wash comes back on screen.
  const second = await buy(`61A${digits}`);
  await sepay(second.code, 50000, Number(`82${Date.now() % 1e8}`));
  kiosk.cancel("K01");
  await kiosk.flushOut();
  assert.equal(k.step, "paid");
  kiosk.tick(3000);

  // Network down during the wash: events wait on the kiosk and are replayed in order, once.
  net.up = false;
  assert.equal(kiosk.start("M01"), true);
  await kiosk.flushOut();
  assert.equal(k.net, false);
  kiosk.tick(300_000);
  await kiosk.flushOut();
  assert.ok(kiosk.S.outbox.length >= 2);
  assert.equal((await call(`/api/device/visits/${second.visit}`)).body.status, "waiting");
  net.up = true;
  await kiosk.flushOut();
  await kiosk.flushOut();
  assert.equal(kiosk.S.outbox.length, 0);
  assert.equal(k.net, true);
  assert.equal((await call(`/api/device/visits/${second.visit}`)).body.outcome, "completed");
  for (let i = 0; i < 6; i++) kiosk.tick(5000);
  assert.equal(k.step, "welcome");

  // WashConnect closes the paid visit elsewhere: the kiosk follows.
  const third = await buy(`62A${digits}`);
  await sepay(third.code, 50000, Number(`83${Date.now() % 1e8}`));
  await kiosk.watchPayment(false);
  kiosk.tick(3000);
  await postEvents(event("wash.abandoned", third.visit));
  await kiosk.watchVisit();
  assert.equal(k.step, "welcome");
  assert.equal(kiosk.m.status, "idle");

  // Unpaid until the QR expires: cancelled as a timeout.
  const fourth = await buy(`63A${digits}`);
  kiosk.tick(241_000);
  await kiosk.flushOut();
  assert.equal(k.step, "welcome");
  const [session] = await db.select().from(machineSessionsTable).where(eq(machineSessionsTable.visitId, fourth.visit));
  assert.equal(session!.endReason, "payment_timeout");

  // A command from WashConnect the browser cannot carry out is refused, not silently accepted.
  const [command] = await db.insert(machineCommandsTable).values({ deviceId, branchId, commandType: "test_program", payload: { programId: 1 }, expiresAt: new Date(Date.now() + 60_000) }).returning();
  await kiosk.heartbeat();
  const [handled] = await db.select().from(machineCommandsTable).where(eq(machineCommandsTable.id, command!.id));
  assert.equal(handled!.status, "rejected");
});

test("machine link: the machine starts, times and ends the wash; kiosk, bay screen and server show the same", async () => {
  const [before] = await db.select().from(devicesTable).where(eq(devicesTable.id, deviceId));
  const configuration = before!.configuration as { kiosk: Record<string, unknown> };
  await db.update(devicesTable).set({ configuration: { ...configuration, kiosk: { ...configuration.kiosk, machineLink: true } }, lastOnline: null, status: "offline", updatedAt: new Date() }).where(eq(devicesTable.id, deviceId));
  const machine = (status: string) => call("/api/device/heartbeat", { method: "POST", body: { status, softwareVersion: "plc-gateway 1.0" } });
  const bay = async () => (await call("/api/device/bay")).body;

  // The kiosk screen alone does not make the station sellable: the machine has to be there.
  assert.equal((await call("/api/device/config")).body.saleDisabledReason, "MACHINE_OFFLINE");
  const { kiosk } = await webKiosk();
  const k = kiosk.k;
  assert.equal(k.paused, true);
  await kiosk.heartbeat();
  assert.equal((await bay()).bay.status, "stopped", "a heartbeat of the screen does not count as the machine");
  assert.equal((await machine("online")).body.machineStatus, "online");
  await kiosk.loadConfig();
  assert.equal(k.paused, false);
  assert.equal((await bay()).bay.status, "free");

  const buy = async (plate: string, id: number) => {
    await cameraReads(plate);
    assert.equal(await kiosk.watchCamera(false), true);
    kiosk.tick(1500);
    kiosk.confirmPlate("K01");
    (kiosk as unknown as { skipJoin(c: string): void }).skipJoin("K01");
    kiosk.pick("K01", `BASIC_${runId}`);
    kiosk.toOrder("K01");
    await kiosk.choose("K01", "QR");
    const order = kiosk.orderOf(k.sid)!;
    await sepay(order.code, 50000, id);
    await kiosk.watchPayment(false);
    kiosk.tick(3000);
    return order;
  };
  const digits = String(10000 + Math.floor(Math.random() * 89999));
  const first = await buy(`64A${digits}`, Number(`84${Date.now() % 1e8}`));
  let view = await bay();
  assert.equal(view.bay.status, "called");
  assert.equal(view.current.visitId, first.visit);
  assert.equal(view.current.programId, 3);
  assert.equal(view.current.startRequestedAt, null);

  // Pressing start only asks. Nothing is washing until the machine says so.
  assert.equal(kiosk.start("M01"), true);
  assert.equal(kiosk.start("M01"), false, "one request is enough");
  await kiosk.flushOut();
  assert.equal(first.status, "ASSIGNED");
  view = await bay();
  assert.ok(view.current.startRequestedAt);
  assert.equal(view.current.state, "called");
  await postEvents(event("wash.started", first.visit));
  await kiosk.watchVisit();
  assert.equal(first.status, "IN_PROGRESS");
  await postEvents(event("wash.progress", first.visit, { remainingSeconds: 90 }));
  await kiosk.watchVisit();
  const washes = (kiosk.S as unknown as { washes: Array<{ left: number }> }).washes;
  assert.ok(Math.abs(washes.at(-1)!.left - 90_000) <= 2000);
  assert.ok(Math.abs((await bay()).current.remainingSeconds - 90) <= 2);
  kiosk.tick(200_000);
  await kiosk.flushOut();
  assert.equal(first.status, "IN_PROGRESS", "the kiosk timer never ends a wash of a linked machine");
  await postEvents(event("wash.completed", first.visit));
  await kiosk.watchVisit();
  assert.equal(first.status, "COMPLETED");
  view = await bay();
  assert.equal(view.current, null);
  assert.equal(view.last.outcome, "completed");
  for (let i = 0; i < 6; i++) kiosk.tick(5000);
  assert.equal(k.step, "welcome");

  // The machine fails: the customer sees it at once, and the money is kept for them.
  const second = await buy(`65A${digits}`, Number(`85${Date.now() % 1e8}`));
  kiosk.start("M01");
  await kiosk.flushOut();
  await postEvents(event("wash.started", second.visit));
  await kiosk.watchVisit();
  await postEvents(event("wash.faulted", second.visit));
  await kiosk.watchVisit();
  assert.equal(second.status, "DEVICE_ERROR");
  assert.equal(k.step, "follow");
  assert.equal((await db.select().from(kioskCreditsTable).where(eq(kioskCreditsTable.visitId, second.visit))).length, 1);
  await machine("online");
  kiosk.tick(91_000);
  await kiosk.heartbeat();
  assert.equal(k.step, "welcome");
  assert.equal(kiosk.m.status, "idle");
  await machine("error");
  assert.equal((await call("/api/device/config")).body.saleEnabled, false, "a faulty machine sells nothing");
  await db.update(devicesTable).set({ configuration, updatedAt: new Date() }).where(eq(devicesTable.id, deviceId));
});

test("kiosk web: a wrong kiosk clock does not reach the records", async () => {
  await call("/api/device/heartbeat", { method: "POST", body: { status: "online" } });
  const { kiosk } = await webKiosk();
  await kiosk.heartbeat();
  const own = kiosk as unknown as { setClock(server: string, sentAt: number): void; serverNow: number; skew: number };
  own.setClock(new Date(Date.now() + 3 * 3600_000).toISOString(), Date.now());
  assert.ok(Math.abs(own.skew - 3 * 3600_000) < 2000);
  kiosk.help("K01");
  const sent = (kiosk.S.outbox.at(-1) as unknown as { body: { events: Array<{ occurredAt: string }> } }).body.events[0]!.occurredAt;
  assert.ok(Math.abs(Date.parse(sent) - own.serverNow) < 2000);
  await kiosk.flushOut();
});

test("revoked credential is refused (runs last)", async () => {
  await db.update(deviceCredentialsTable).set({ revokedAt: new Date() }).where(and(eq(deviceCredentialsTable.deviceId, deviceId)));
  assert.ok(credentialId);
  assert.equal((await call("/api/device/config")).status, 401);
});
