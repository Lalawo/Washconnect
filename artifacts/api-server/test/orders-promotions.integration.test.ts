import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { after, before, test } from "node:test";
import { createContext, runInContext } from "node:vm";
import express from "express";
import { and, eq, sql } from "drizzle-orm";
import {
  appUsersTable, branchesTable, branchTransactionsTable, db, deviceCredentialsTable, devicesTable, kioskCreditsTable, locationBaysTable, locationsTable, locationWashModelsTable, locationZonesTable, organizationsTable, partnersTable,
  pool, promotionRedemptionsTable, rolesTable, serviceCatalogItemsTable, washModelsTable, washOrdersTable, washServicesTable, washVisitsTable,
} from "@workspace/db";
import { loadAccessContext } from "../src/lib/access-control";
import { grantAccess } from "../src/lib/accessGrants";
import { formatDeviceToken, hashDeviceSecret, newDeviceSecret, tokenPrefix } from "../src/lib/deviceTokens";
import { discountOf } from "../src/lib/promotions";
import { enabledWalletMethods } from "../src/lib/walletPayments";
import { syncBuiltInAccessControl } from "../src/routes/auth";
import deviceApiRouter, { setSiteGateForTests } from "../src/routes/deviceApi";
import operationsRouter from "../src/routes/operations";
import ordersRouter from "../src/routes/orders";
import promotionsRouter from "../src/routes/promotions";
import { makeSiteLaunchReady } from "./support/launchReadySite";

const run = randomUUID().slice(0, 6).toUpperCase(), CAR = `OPCAR_${run}`, KEY = `sepay-op-${run}`, ACCOUNT = "0011001234567", MAIN = `OPMAIN_${run}`;
type Json = Record<string, any>;
let server: ReturnType<ReturnType<typeof express>["listen"]>, base = "", token = "", branchId = 0, locationId = "", ownPartner = "", tx = Date.now() % 1e9;
const users: Record<string, string> = {};

async function call(path: string, method = "GET", body?: unknown, as: string | null = "root", headers: Record<string, string> = {}) {
  const response = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", ...(as ? { "x-test-user": users[as]! } : { authorization: `Bearer ${token}` }), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  return { status: response.status, body: (text ? JSON.parse(text) : null) as Json };
}
const device = (path: string, method = "GET", body?: unknown, headers?: Record<string, string>) => call(`/device${path}`, method, body, null, headers);
const quote = (values: Json = {}) => device("/quotes", "POST", { packageId: MAIN, vehicleType: "car", plateNumber: "51K10001", ...values });
const buy = (values: Json) => device("/visits", "POST", { packageId: MAIN, vehicleType: "car", expectedAmount: 100000, plateNumber: "51K10001", ...values }, { "idempotency-key": randomUUID() });
const giveUp = (id: number) => device(`/visits/${id}/cancel`, "POST", { reason: "customer_cancelled" });
const transfer = (code: string, amount: number, id = ++tx) => call("/payment-webhooks/sepay", "POST", { id, gateway: "VCB", transactionDate: "2027-01-02 10:00:00", accountNumber: ACCOUNT, subAccount: "", code: null, content: code, transferType: "in", description: "", transferAmount: amount, accumulated: 0, referenceCode: `FT${id}` }, null, { authorization: `Apikey ${KEY}` });
const promotion = (values: Json) => ({
  code: `P${randomUUID().slice(0, 6)}`, name: "Khuyến mãi thử", description: "", partnerId: null, discountType: "percent", discountValue: 20, maxDiscount: null, minOrderAmount: 0, serviceCodes: [], vehicleTypeCodes: [], locationIds: [locationId],
  salesChannels: ["counter", "kiosk"], requiresVoucher: false, startsAt: new Date(Date.now() - 60_000).toISOString(), endsAt: null, usageLimit: null, perVehicleLimit: null, ...values,
});
async function open(values: Json) {
  const made = await call("/v1/promotions", "POST", promotion(values));
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.status, "draft");
  assert.equal((await call(`/v1/promotions/${made.body.id}/status`, "POST", { status: "active" })).status, 200);
  return made.body;
}
const close = (id: string) => call(`/v1/promotions/${id}/status`, "POST", { status: "ended" });
const order = async (visitId: number) => (await db.select().from(washOrdersTable).where(eq(washOrdersTable.visitId, visitId)))[0]!;

before(async () => {
  process.env.SEPAY_WEBHOOK_API_KEY = KEY;
  setSiteGateForTests(async () => true);
  await syncBuiltInAccessControl();
  const [organization] = await db.insert(organizationsTable).values({ organizationCode: `OP-${run}`, organizationName: "Orders" }).returning();
  const partners: Record<string, string> = {};
  for (const key of ["own", "other"]) partners[key] = (await db.insert(partnersTable).values({ organizationId: organization!.id, partnerCode: `OP-${key}-${run}`, partnerName: `Partner ${key}`, status: "active", onboardingStatus: "approved" }).returning())[0]!.id;
  ownPartner = partners.own!;
  branchId = (await db.insert(branchesTable).values({ name: `Orders ${run}`, address: "1 Đường Thử", district: "", city: "", phone: "", openTime: "00:00", closeTime: "23:59" }).returning())[0]!.id;
  const [location] = await db.insert(locationsTable).values({ partnerId: ownPartner, locationCode: `OP${run}`, locationName: "Trạm đơn hàng", address: "1 Đường Thử", status: "active", legacyBranchId: branchId,
    developmentProfile: { englishName: "", siteType: "", siteCategory: "", timezone: "Asia/Ho_Chi_Minh", expectedStaffCount: null, contacts: [], holidaySchedule: [], managementNotes: "", bankQr: { bankBin: "970436", accountNumber: ACCOUNT, accountName: "TRAM THU" } } as never }).returning();
  locationId = location!.id;
  for (const [name, roleCode, scopeType, scopeId] of [["root", "platform_super_admin", "PLATFORM", null], ["partner", "partner_admin", "PARTNER", ownPartner], ["other", "partner_admin", "PARTNER", partners.other!]] as const) {
    const [user] = await db.insert(appUsersTable).values({ clerkUserId: `op-${name}-${run}`, email: `op-${name}-${run}@station.test`.toLowerCase(), displayName: name, status: "active" }).returning();
    users[name] = user!.id;
    const [role] = await db.select().from(rolesTable).where(eq(rolesTable.roleCode, roleCode));
    await db.transaction((t) => grantAccess(t, { userId: user!.id, roleId: role!.id, scopeType, scopeId, accessLevel: "ADMIN", grantedBy: null }));
  }
  const [kiosk] = await db.insert(devicesTable).values({ branchId, deviceType: "kiosk", status: "online", lastOnline: new Date(), iotTopic: `wc/op/${run}`, configuration: { kiosk: { vehicleTypes: ["car"], ownerInfo: "off", cash: { staff: true } } } }).returning();
  const [zone] = await db.insert(locationZonesTable).values({ locationId, zoneCode: "Z1", zoneName: "Khu 1", zoneType: "service" }).returning();
  const [model] = await db.insert(washModelsTable).values({ modelCode: `OP-${run}`, modelName: "Orders model" }).returning();
  await db.insert(locationBaysTable).values({ locationId, zoneId: zone!.id, bayCode: "B1", bayName: "Khoang 1", bayType: "AUTOMATIC_BAY", washModelId: model!.id, machineId: kiosk!.id });
  await db.insert(locationWashModelsTable).values({ locationId, washModelId: model!.id, effectiveFrom: new Date().toISOString().slice(0, 10) });
  await makeSiteLaunchReady({ locationId, partnerId: ownPartner, washModelId: model!.id, actorUserId: users.root!, runId: `op${run}` });
  await db.insert(serviceCatalogItemsTable).values({ code: MAIN, name: "Rửa chính", itemType: "service", category: "wash" } as never).onConflictDoNothing();
  await db.insert(washServicesTable).values([
    { branchId, code: MAIN, name: "Rửa chính", modes: ["automatic", "manual"], vehicleTypes: ["car"], price: "100000", salesChannels: ["counter", "kiosk"] },
    { branchId, code: `EXTRA_${run}`, name: "Hút bụi", modes: ["manual"], vehicleTypes: ["car"], price: "40000", salesChannels: ["counter"] },
  ] as never);
  const id = randomUUID(), secret = newDeviceSecret();
  token = formatDeviceToken(id, secret);
  await db.insert(deviceCredentialsTable).values({ id, deviceId: kiosk!.id, tokenPrefix: tokenPrefix(token), secretHash: hashDeviceSecret(secret) });
  const app = express();
  app.use(express.json());
  app.use(async (req, res, next) => { const user = req.header("x-test-user"); if (user) { [res.locals.appUser] = await db.select().from(appUsersTable).where(eq(appUsersTable.id, user)); res.locals.accessContext = await loadAccessContext(res.locals.appUser as never); } next(); });
  app.use("/api", deviceApiRouter, ordersRouter, promotionsRouter, operationsRouter);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
after(async () => { server.close(); await pool.end(); });

test("a discount stays within the services it is for", () => {
  const items = [{ code: "a", price: 99_999 }, { code: "b", price: 40_000 }], rule = { discountType: "percent", discountValue: "15", maxDiscount: null, serviceCodes: [] as string[] };
  assert.equal(discountOf(rule, items), 20_999);
  assert.equal(discountOf({ ...rule, serviceCodes: ["b"] }, items), 6_000);
  assert.equal(discountOf({ ...rule, maxDiscount: "5000" }, items), 5_000);
  assert.equal(discountOf({ ...rule, discountType: "fixed", discountValue: "90000", serviceCodes: ["b"] }, items), 40_000);
});

test("partners draft promotions for their own stations, the platform switches them on", async () => {
  const drafted = await call("/v1/promotions", "POST", promotion({ partnerId: ownPartner }), "partner");
  assert.equal(drafted.status, 201, JSON.stringify(drafted.body));
  assert.deepEqual([drafted.body.canEdit, drafted.body.canActivate], [true, false]);
  const path = `/v1/promotions/${drafted.body.id}`;
  assert.equal((await call(`${path}/status`, "POST", { status: "active" }, "partner")).status, 403);
  assert.equal((await call("/v1/promotions", "POST", promotion({}), "partner")).status, 403, "a partner cannot make a platform promotion");
  assert.equal((await call("/v1/promotions", "POST", promotion({ partnerId: ownPartner, endsAt: "2020-01-01T00:00:00.000Z" }), "partner")).status, 400);
  assert.equal((await call(path, "PUT", promotion({ partnerId: ownPartner }), "other")).status, 404);
  assert.ok(!((await call("/v1/promotions", "GET", undefined, "other")).body as unknown as Json[]).some((row) => row.id === drafted.body.id));
  assert.equal((await quote()).body.discount, 0, "a draft discounts nothing");
  assert.equal((await call(`${path}/status`, "POST", { status: "active" })).body.status, "active");
  assert.equal((await call(path, "PUT", promotion({ partnerId: ownPartner, discountValue: 90 }), "partner")).status, 409, "approved terms stay as approved");
  assert.equal((await quote()).body.discount, 20_000);
  assert.equal((await call(`${path}/status`, "POST", { status: "ended" }, "partner")).status, 200);
});

test("the kiosk quotes the best promotion, sells at that price and keeps the listed price", async () => {
  const small = await open({ discountValue: 10 }), big = await open({ discountValue: 30, maxDiscount: 25_000 });
  const offer = (await quote()).body;
  assert.deepEqual([offer.subtotal, offer.discount, offer.total, offer.promotion.code], [100_000, 25_000, 75_000, big.code]);
  const old = await buy({});
  assert.equal(old.status, 201, "a kiosk that knows nothing about promotions still sells at the listed price");
  await giveUp(old.body.id);
  assert.equal((await buy({ promotionCode: big.code })).body.code, "PRICE_MISMATCH");
  const sold = await buy({ promotionCode: big.code, expectedAmount: 75_000 });
  assert.equal(sold.status, 201, JSON.stringify(sold.body));
  const saved = await order(sold.body.id);
  assert.deepEqual([Number(saved.totalAmount), Number(saved.discountAmount), saved.services[0]!.price, saved.discount?.code], [75_000, 25_000, 100_000, big.code]);
  const view = async () => (await call(`/v1/orders/${saved.id}`)).body;
  assert.deepEqual([(await view()).order.status, (await view()).order.paymentStatus], ["pending_payment", "pending"]);
  const id = ++tx;
  assert.equal((await transfer(sold.body.code, 75_000, id)).status, 200);
  assert.equal((await transfer(sold.body.code, 75_000, id)).status, 200, "the gateway repeats its callback");
  const paid = await view();
  assert.deepEqual([paid.order.status, paid.order.paymentStatus, paid.payments.length, paid.order.subtotal], ["confirmed", "paid", 1, 100_000]);
  assert.equal((await call(`/v1/orders/${saved.id}/cancel`, "POST", { reason: "Khách đổi ý" }, "other")).status, 404);
  const cancelled = await call(`/v1/orders/${saved.id}/cancel`, "POST", { reason: "Khách đổi ý" }, "partner");
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
  assert.deepEqual([cancelled.body.order.status, cancelled.body.order.paymentStatus, cancelled.body.owed, cancelled.body.canCancel, cancelled.body.cancelledByName], ["cancelled", "paid", 75_000, false, "partner"]);
  assert.equal((await call(`/v1/orders/${saved.id}/cancel`, "POST", { reason: "Khách đổi ý" })).status, 409);
  assert.equal((await db.select().from(kioskCreditsTable).where(eq(kioskCreditsTable.visitId, sold.body.id))).length, 1);
  await close(small.id); await close(big.id);
});

test("a voucher opens its promotion once, and comes back when the order does not stand", async () => {
  const half = await open({ requiresVoucher: true, discountType: "fixed", discountValue: 50_000, salesChannels: ["kiosk"] });
  assert.equal((await quote()).body.discount, 0, "a voucher promotion is not given to everyone");
  const made = await call(`/v1/promotions/${half.id}/vouchers`, "POST", { code: `half-${run}`, count: 1, maxRedemptions: 1, expiresAt: null });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(((await call(`/v1/promotions/${half.id}/vouchers`, "POST", { code: null, count: 20, maxRedemptions: 1, expiresAt: null })).body as unknown as Json[]).length, 20);
  const voucherCode = `HALF${run}`;
  assert.equal((await quote({ voucherCode: "NOPE1234" })).body.code, "VOUCHER_NOT_FOUND");
  assert.equal((await quote({ voucherCode: ` half ${run}` })).body.total, 50_000);
  const first = await buy({ voucherCode, expectedAmount: 50_000 });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal((await quote({ voucherCode })).body.code, "VOUCHER_USED_UP");
  await giveUp(first.body.id);
  assert.equal((await quote({ voucherCode })).body.total, 50_000, "an order nobody paid gives the code back");
  assert.equal((await call(`/v1/promotion-vouchers/${(made.body as unknown as Json[])[0]!.id}/revoke`, "POST")).body.status, "revoked");
  assert.equal((await quote({ voucherCode })).body.code, "VOUCHER_EXPIRED");
  await close(half.id);
});

test("limits hold when two customers want the last use, and per vehicle", async () => {
  const last = await open({ usageLimit: 1 });
  const other = await db.insert(washVisitsTable).values({ publicId: `WV-OP-${run}`, branchId, locationId, plateNumber: "51K20002", confidence: 100, lane: "L1", vehicleType: "car", customerName: "Khách quầy", customerKind: "walkin", washMode: "manual" } as never).returning();
  const [kiosk, counter] = await Promise.all([
    buy({ promotionCode: last.code, expectedAmount: 80_000, plateNumber: "51K20001" }),
    call(`/operations/visits/${other[0]!.id}/confirm-order`, "POST", { services: [MAIN], paymentMethod: "cash", promotionCode: last.code }),
  ]);
  assert.deepEqual([kiosk.status === 201, counter.status === 200].filter(Boolean).length, 1, JSON.stringify([kiosk.body, counter.body]));
  assert.equal((kiosk.status === 201 ? counter : kiosk).body.code ?? "PROMOTION_USED_UP", "PROMOTION_USED_UP");
  assert.equal((await db.select().from(promotionRedemptionsTable).where(eq(promotionRedemptionsTable.promotionId, last.id))).length, 1);
  if (kiosk.status === 201) await giveUp(kiosk.body.id);
  await close(last.id);
  const once = await open({ perVehicleLimit: 1 });
  const sold = await buy({ promotionCode: once.code, expectedAmount: 80_000, plateNumber: "51K-300.01" });
  assert.equal(sold.status, 201, JSON.stringify(sold.body));
  assert.equal((await quote({ plateNumber: "51K30001" })).body.discount, 0);
  assert.equal((await quote({ plateNumber: "51K30002" })).body.discount, 20_000);
  assert.equal((await quote({ plateNumber: null })).body.discount, 0);
  await giveUp(sold.body.id); await close(once.id);
});

test("a voucher for the whole price settles the order without a payment", async () => {
  const free = await open({ discountValue: 100, requiresVoucher: true });
  await call(`/v1/promotions/${free.id}/vouchers`, "POST", { code: `FREE${run}`, count: 1, maxRedemptions: 1, expiresAt: null });
  const sold = await buy({ voucherCode: `FREE${run}`, expectedAmount: 0, plateNumber: "51K40001" });
  assert.equal(sold.status, 201, JSON.stringify(sold.body));
  const payment = (await device(`/visits/${sold.body.id}/payment`)).body;
  assert.deepEqual([payment.paymentStatus, payment.confirmedBy, payment.paidAmount], ["paid", "promotion", 0]);
  const saved = await order(sold.body.id), cancelled = await call(`/v1/orders/${saved.id}/cancel`, "POST", { reason: "Thử hủy" });
  assert.deepEqual([cancelled.status, cancelled.body.owed], [200, 0], "nothing was paid, nothing is owed");
  await close(free.id);
});

test("counter orders are quoted, discounted and cancelled with their money accounted for", async () => {
  const deal = await open({ serviceCodes: [MAIN], minOrderAmount: 120_000, salesChannels: ["counter"] });
  const visit = async (plateNumber: string) => (await db.insert(washVisitsTable).values({ publicId: `WV-${randomUUID()}`, branchId, locationId, plateNumber, confidence: 100, lane: "L1", vehicleType: "car", customerName: "Khách quầy", customerKind: "walkin", washMode: "manual" } as never).returning())[0]!.id;
  const first = await visit("51K50001"), ask = (services: string[]) => call(`/v1/operations/visits/${first}/discount-quote`, "POST", { services });
  assert.equal((await ask([MAIN])).body.discount, 0, "below the minimum");
  assert.deepEqual((await ask([MAIN, `EXTRA_${run}`])).body.total, 120_000);
  assert.equal((await quote({ plateNumber: "51K50009" })).body.discount, 0, "only sold at the counter");
  const confirm = (id: number, body: Json) => call(`/operations/visits/${id}/confirm-order`, "POST", { services: [MAIN, `EXTRA_${run}`], promotionCode: deal.code, ...body });
  assert.equal((await confirm(first, { paymentMethod: "package" })).status, 409);
  const done = await confirm(first, { paymentMethod: "corporate" });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.deepEqual([done.body.totalAmount, done.body.discountAmount], [120_000, 20_000]);
  const saved = await order(first);
  assert.equal((await call(`/v1/orders/${saved.id}/cancel`, "POST", { reason: "Hợp đồng đã dừng" })).status, 200);
  const [balance] = await db.select({ total: sql<number>`sum(${branchTransactionsTable.amount})::float`, rows: sql<number>`count(*)::int` }).from(branchTransactionsTable).where(and(eq(branchTransactionsTable.orderId, saved.id), eq(branchTransactionsTable.transactionType, "corporate_credit")));
  assert.deepEqual(balance, { total: 0, rows: 2 }, "the credit is reversed, not erased");
  const list = (await call(`/v1/orders?locationId=${locationId}&status=cancelled&channel=counter&search=51k500.01`, "GET", undefined, "partner")).body;
  assert.deepEqual([list.total, list.items[0].id, list.collected], [1, saved.id, 0]);
  assert.equal((await call(`/v1/orders?locationId=${locationId}`, "GET", undefined, "other")).body.total, 0);
  const second = await visit("51K50002");
  await confirm(second, { paymentMethod: "cash" });
  await call(`/operations/visits/${second}/actions`, "POST", { action: "start_wash" });
  const washing = await order(second);
  assert.equal((await call(`/v1/orders/${washing.id}`)).body.order.status, "in_service");
  assert.equal((await call(`/v1/orders/${washing.id}/cancel`, "POST", { reason: "Quá muộn" })).status, 409);
  await close(deal.id);
});

test("a hosted server does not sell through a wallet test gateway", () => {
  const momo = { MOMO_PARTNER_CODE: "a", MOMO_ACCESS_KEY: "b", MOMO_SECRET_KEY: "c" };
  assert.deepEqual(enabledWalletMethods({ ...momo, NODE_ENV: "production" }), []);
  assert.deepEqual(enabledWalletMethods({ ...momo, NODE_ENV: "production", PAYMENT_SANDBOX: "true" }), ["momo"]);
  assert.deepEqual(enabledWalletMethods({ ...momo, NODE_ENV: "production", MOMO_ENDPOINT: "https://payment.momo.vn/v2/gateway/api/create" }), ["momo"]);
});

test("kiosk web: shows the discount Washconnect gives, takes a typed code and skips payment when nothing is left to pay", async () => {
  const folder = resolve(process.cwd(), "../washconnect/public/kiosk"), page: Json = { crypto: globalThis.crypto }, context = createContext({ window: page, console, setTimeout, clearTimeout, Date });
  for (const file of ["core.js", "live-station.js"]) runInContext(await readFile(resolve(folder, file), "utf8"), context);
  const kiosk = new page.LiveStation(null, (method: string, path: string, body: unknown, headers: Record<string, string>) => call(path.slice(4), method, body, null, headers)), k = kiosk.k;
  const tenth = await open({ discountValue: 10, salesChannels: ["kiosk"] }), free = await open({ discountValue: 100, requiresVoucher: true });
  await call(`/v1/promotions/${free.id}/vouchers`, "POST", { code: `ZERO${run}`, count: 1, maxRedemptions: 2, expiresAt: null });
  await kiosk.loadConfig();
  const arrive = async (plate: string) => {
    await device("/anpr/events", "POST", { externalEventId: randomUUID(), rawPlate: plate, confidence: 98, capturedAt: new Date().toISOString() });
    assert.equal(await kiosk.watchCamera(true), true); kiosk.tick(1500);
    if (k.step === "plate" || k.step === "found") { kiosk.setKind("K01", "4W"); kiosk.confirmPlate("K01"); }
    assert.equal(k.step, "service", k.err);
    kiosk.pick("K01", MAIN); await kiosk.toOrder("K01");
    return kiosk.orderOf(k.sid);
  };
  const first = await arrive("51K60001");
  assert.deepEqual([first.list, first.total, first.deal.code], [100_000, 90_000, tenth.code]);
  await kiosk.choose("K01", "CASH");
  assert.equal(k.step, "pay", k.err);
  assert.equal(Number((await order(first.visit)).totalAmount), 90_000);
  kiosk.cancel("K01"); await kiosk.flushOut();
  const second = await arrive("51K60002"), type = (code: string) => { for (const letter of code) kiosk.key("K01", letter); };
  kiosk.askVoucher("K01"); type("WRONG123"); await kiosk.useVoucher("K01");
  assert.deepEqual([k.step, k.err], ["voucher", "Không có mã giảm giá này."]);
  kiosk.askVoucher("K01"); type(`ZERO${run}`); await kiosk.useVoucher("K01");
  assert.deepEqual([k.step, second.total], ["order", 0]);
  await kiosk.toPay("K01");
  assert.equal(second.status === "PAID" || second.status === "ASSIGNED" || second.status === "QUEUED", true, `${second.status} ${k.err}`);
  assert.equal((await order(second.visit)).paymentStatus, "paid");
  await close(tenth.id); await close(free.id);
});
