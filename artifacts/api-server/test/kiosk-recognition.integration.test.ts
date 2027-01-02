import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { after, before, test } from "node:test";
import { createContext, runInContext } from "node:vm";
import express from "express";
import { and, eq } from "drizzle-orm";
import {
  appUsersTable, branchesTable, db, deviceCredentialsTable, devicesTable, locationBaysTable, locationsTable, locationZonesTable, organizationsTable, partnersTable, pool, rolesTable,
  vehicleClassificationMappingsTable, vehicleClassificationResultsTable, vehicleTypesTable, washOrdersTable, washServicesTable, washVisitsTable,
} from "@workspace/db";
import { syncBuiltInAccessControl } from "../src/routes/auth";
import { grantAccess } from "../src/lib/accessGrants";
import { formatDeviceToken, hashDeviceSecret, newDeviceSecret, tokenPrefix } from "../src/lib/deviceTokens";
import { pricingRuleFor } from "../src/lib/vehicleRecognition";
import deviceApiRouter, { setSiteGateForTests } from "../src/routes/deviceApi";
import kiosksRouter from "../src/routes/kiosks";

const run = randomUUID().slice(0, 6).toUpperCase(), SMALL = `SMALL_${run}`, LARGE = `LARGE_${run}`, LABEL = `SUV_BIG_${run}`;
type Json = Record<string, any>;
let server: ReturnType<ReturnType<typeof express>["listen"]>, base = "", token = "", kioskId = 0, branchId = 0, locationId = "";
const users: Record<string, string> = {};

async function call(path: string, method = "GET", body?: unknown, as: string | null = "root", headers: Record<string, string> = {}) {
  const response = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", ...(as ? { "x-test-user": users[as]! } : { authorization: `Bearer ${token}` }), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  return { status: response.status, body: (text ? JSON.parse(text) : null) as Json };
}
const device = (path: string, method = "GET", body?: unknown, headers?: Record<string, string>) => call(`/device${path}`, method, body, null, headers);
const read = (plate: string, id = randomUUID(), extra: Json = {}) => device("/anpr/events", "POST", { externalEventId: id, rawPlate: plate, confidence: 97, capturedAt: new Date().toISOString(), ...extra });
const classify = (label: string, confidence = 95, extra: Json = {}) => device("/classifications", "POST", { externalEventId: randomUUID(), engineCode: "test-engine", label, confidence, capturedAt: new Date().toISOString(), simulated: true, ...extra });
const buy = (values: Json) => device("/visits", "POST", { packageId: "wash", expectedAmount: 50000, ...values }, { "idempotency-key": randomUUID() });
const cancel = (id: number) => device(`/visits/${id}/cancel`, "POST", { reason: "customer_cancelled" });

before(async () => {
  setSiteGateForTests(async () => true);
  await syncBuiltInAccessControl();
  const [organization] = await db.insert(organizationsTable).values({ organizationCode: `KR-${run}`, organizationName: "Kiosk recognition" }).returning();
  const partners: Record<string, string> = {};
  for (const key of ["own", "other"]) {
    const [partner] = await db.insert(partnersTable).values({ organizationId: organization!.id, partnerCode: `KR-${key}-${run}`, partnerName: `Partner ${key}`, status: "active", onboardingStatus: "approved" }).returning();
    partners[key] = partner!.id;
  }
  const [branch] = await db.insert(branchesTable).values({ name: `Kiosk ${run}`, address: "1 Đường Thử", district: "", city: "", phone: "", openTime: "00:00", closeTime: "23:59" }).returning();
  branchId = branch!.id;
  const [location] = await db.insert(locationsTable).values({ partnerId: partners.own!, locationCode: `KR${run}`, locationName: "Trạm kiosk", address: "1 Đường Thử", status: "active", legacyBranchId: branchId,
    developmentProfile: { englishName: "", siteType: "", siteCategory: "", timezone: "Asia/Ho_Chi_Minh", expectedStaffCount: null, contacts: [], holidaySchedule: [], managementNotes: "", bankQr: { bankBin: "970436", accountNumber: "0011001234567", accountName: "TRAM THU" } } as never }).returning();
  locationId = location!.id;
  for (const [name, roleCode, scopeType, scopeId] of [["root", "platform_super_admin", "PLATFORM", null], ["partner", "partner_admin", "PARTNER", partners.own!], ["other", "partner_admin", "PARTNER", partners.other!]] as const) {
    const [user] = await db.insert(appUsersTable).values({ clerkUserId: `kr-${name}-${run}`, email: `kr-${name}-${run}@station.test`.toLowerCase(), displayName: name, status: "active" }).returning();
    users[name] = user!.id;
    const [role] = await db.select().from(rolesTable).where(eq(rolesTable.roleCode, roleCode));
    await db.transaction((tx) => grantAccess(tx, { userId: user!.id, roleId: role!.id, scopeType, scopeId, accessLevel: "ADMIN", grantedBy: null }));
  }
  await db.insert(vehicleTypesTable).values([SMALL, LARGE].map((typeCode, index) => ({ typeCode, typeName: index ? "Xe gầm cao" : "Xe nhỏ", operationalClass: "car", sortOrder: 900 + index })));
  await db.insert(vehicleClassificationMappingsTable).values({ code: LABEL, name: "suv big", vehicleTypeCode: LARGE });
  const [kiosk] = await db.insert(devicesTable).values({ branchId, deviceType: "kiosk", iotTopic: `wc/kr/${run}`, configuration: { kiosk: { vehicleTypes: ["car"], ownerInfo: "off", cash: { staff: true } } } }).returning();
  kioskId = kiosk!.id;
  const [zone] = await db.insert(locationZonesTable).values({ locationId, zoneCode: "Z1", zoneName: "Khu 1", zoneType: "service" }).returning();
  await db.insert(locationBaysTable).values({ locationId, zoneId: zone!.id, bayCode: "B1", bayName: "Khoang 1", bayType: "AUTOMATIC_BAY", machineId: kioskId });
  const rule = (vehicleTypeCode: string, price: number) => ({ vehicleType: "car" as const, mode: "automatic" as const, price, vehicleTypeCode });
  await db.insert(washServicesTable).values([
    { branchId, code: "wash", name: "Rửa", modes: ["automatic"], vehicleTypes: ["car"], pricingRules: [rule(SMALL, 50000), rule(LARGE, 80000)] },
    { branchId, code: "small-only", name: "Chỉ xe nhỏ", modes: ["automatic"], vehicleTypes: ["car"], pricingRules: [rule(SMALL, 30000)] },
  ]);
  const id = randomUUID(), secret = newDeviceSecret();
  token = formatDeviceToken(id, secret);
  await db.insert(deviceCredentialsTable).values({ id, deviceId: kioskId, tokenPrefix: tokenPrefix(token), secretHash: hashDeviceSecret(secret) });
  const app = express();
  app.use(express.json());
  app.use(async (req, res, next) => { const id = req.header("x-test-user"); if (id) [res.locals.appUser] = await db.select().from(appUsersTable).where(eq(appUsersTable.id, id)); next(); });
  app.use("/api", deviceApiRouter, kiosksRouter);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
after(async () => { server.close(); await pool.end(); });

test("a price by vehicle type decides, and a type the service is not for is refused", async () => {
  const rules = [{ vehicleType: "car" as const, mode: "automatic" as const, price: 1, vehicleTypeCode: SMALL }, { vehicleType: "car" as const, mode: "automatic" as const, price: 2, vehicleTypeCode: LARGE }];
  assert.equal(pricingRuleFor(rules, { vehicleType: "car", vehicleTypeCode: LARGE }, "automatic")?.price, 2);
  assert.equal(pricingRuleFor(rules, { vehicleType: "car", vehicleTypeCode: "X" }, "automatic"), undefined);
  assert.equal(pricingRuleFor(rules, { vehicleType: "car" }, "automatic")?.price, 1, "without an exact type the usual one counts, as before");
  const config = (await device("/config")).body;
  assert.deepEqual(config.vehicleTypes.map((item: Json) => item.code), [SMALL, LARGE]);
  assert.deepEqual(config.packages.find((item: Json) => item.id === "wash").vehiclePrices, [{ vehicleTypeCode: SMALL, price: 50000 }, { vehicleTypeCode: LARGE, price: 80000 }]);
  assert.equal((await buy({ vehicleTypeCode: LARGE, plateNumber: "51K00001" })).body.code, "PRICE_MISMATCH");
  assert.equal((await buy({ vehicleTypeCode: LARGE, packageId: "small-only", expectedAmount: 30000 })).body.code, "PACKAGE_UNAVAILABLE");
  assert.equal((await buy({ vehicleTypeCode: "MOTORCYCLE", vehicleType: "car" })).body.code, "VEHICLE_TYPE_INVALID");
  const sold = await buy({ vehicleTypeCode: LARGE, expectedAmount: 80000, plateNumber: "51K00001" });
  assert.equal(sold.status, 201, JSON.stringify(sold.body));
  const [order] = await db.select().from(washOrdersTable).where(eq(washOrdersTable.visitId, sold.body.id)), [visit] = await db.select().from(washVisitsTable).where(eq(washVisitsTable.id, sold.body.id));
  assert.equal(Number(order!.totalAmount), 80000);
  assert.equal(order!.services[0]!.price, 80000);
  assert.equal(visit!.vehicleTypeCode, LARGE);
  await cancel(sold.body.id);
});

test("classification is its own engine: mapped, linked to the plate read, and never trusted when unsure", async () => {
  const id = randomUUID();
  const plate = await read("51K11111", id);
  assert.equal(plate.body.classification, null, "a plate read says nothing about the vehicle");
  const sure = await classify(LABEL.toLowerCase().replaceAll("_", " "), 95, { anprExternalEventId: id, externalEventId: "same" });
  assert.deepEqual([sure.body.status, sure.body.vehicleTypeCode, sure.body.needsConfirmation], ["recognized", LARGE, false]);
  assert.equal((await classify("car", 50, { externalEventId: "same" })).body.id, sure.body.id, "the same result sent again is not a second one");
  assert.equal((await device("/anpr/latest")).body.detection.classification.vehicleTypeCode, LARGE);
  const unsure = await classify(LABEL, 60);
  assert.deepEqual([unsure.body.status, unsure.body.needsConfirmation], ["needs_confirmation", true]);
  const unknown = await classify("spaceship", 99);
  assert.deepEqual([unknown.body.status, unknown.body.vehicleTypeCode], ["unmapped", null]);
  await db.delete(vehicleClassificationResultsTable).where(and(eq(vehicleClassificationResultsTable.locationId, locationId), eq(vehicleClassificationResultsTable.status, "unmapped")));
  await db.delete(vehicleClassificationResultsTable).where(eq(vehicleClassificationResultsTable.id, unsure.body.id));
  const first = await classify(LABEL, 91);
  assert.equal((await read("51K22222")).body.classification.id, first.body.id, "the engine may answer before the plate reader");
});

test("the customer's answer is kept beside the engine's, and staff settle the rest", async () => {
  const id = randomUUID();
  await read("51K33333", id);
  const result = await classify(LABEL, 60, { anprExternalEventId: id });
  const detection = (await device("/anpr/latest")).body.detection;
  const sold = await buy({ anprEventId: detection.eventId, plateSource: "anpr", vehicleTypeCode: SMALL });
  assert.equal(sold.status, 201, JSON.stringify(sold.body));
  const [row] = await db.select().from(vehicleClassificationResultsTable).where(eq(vehicleClassificationResultsTable.id, result.body.id));
  assert.deepEqual([row!.vehicleTypeCode, row!.confirmedTypeCode, row!.confirmedSource, row!.status], [LARGE, SMALL, "customer", "confirmed"]);
  await cancel(sold.body.id);
  const waiting = await classify("unknown-thing", 99);
  const board = (await call(`/v1/operations/vehicle-reads?locationId=${locationId}`, "GET", undefined, "partner")).body;
  assert.equal(board.reads[0].id, waiting.body.id, "results that need a person come first");
  assert.equal((await call(`/v1/operations/vehicle-reads?locationId=${locationId}`, "GET", undefined, "other")).status, 404);
  const confirm = (as: string, vehicleTypeCode = LARGE) => call(`/v1/operations/vehicle-reads/${waiting.body.id}/confirm`, "POST", { vehicleTypeCode, note: "Nhìn trực tiếp" }, as);
  assert.equal((await confirm("other")).status, 404);
  assert.equal((await confirm("root", "NOPE")).status, 400);
  const done = await confirm("root");
  assert.deepEqual([done.body.status, done.body.confirmedTypeCode, done.body.confirmedSource, done.body.label], ["confirmed", LARGE, "staff", "unknown-thing"]);
  assert.equal((await confirm("root")).status, 409);
});

test("kiosks are listed by scope; screen and payment settings reach the kiosk", async () => {
  await device("/heartbeat", "POST", { status: "online", softwareVersion: "kiosk-web 1.4.0" });
  const mine = (await call("/v1/kiosks", "GET", undefined, "partner")).body as unknown as Json[];
  assert.deepEqual(mine.map((item) => [item.deviceId, item.softwareVersion, item.bayName]), [[kioskId, "kiosk-web 1.4.0", "Khoang 1"]]);
  assert.deepEqual((await call("/v1/kiosks", "GET", undefined, "other")).body, []);
  assert.equal((await call(`/v1/kiosks/${kioskId}`, "GET", undefined, "other")).status, 404);
  const view = (await call(`/v1/kiosks/${kioskId}`)).body;
  assert.equal(view.saleEnabled, true);
  assert.deepEqual(view.paymentMethods.filter((item: Json) => item.ready).map((item: Json) => item.method), ["vietqr", "cash"]);
  assert.ok(view.recognition.plateReads >= 3 && view.recognition.classificationsUnsure >= 1);
  const before = (await device("/config")).body.configVersion;
  const save = (values: Json, as = "root") => call(`/v1/kiosks/${kioskId}`, "PUT", { screen: { welcome: "Chào mừng", notice: "Đóng cửa lúc 21 giờ", idleSeconds: 60 }, disabledMethods: ["vietqr"], ...values }, as);
  assert.equal((await save({}, "other")).status, 404);
  assert.equal((await save({ screen: { welcome: "x", notice: "", idleSeconds: 5 } })).status, 400);
  assert.equal((await save({})).body.screen.welcome, "Chào mừng");
  const config = (await device("/config")).body;
  assert.notEqual(config.configVersion, before);
  assert.deepEqual([config.screen.notice, config.payment.methods], ["Đóng cửa lúc 21 giờ", ["cash"]]);
  const sold = await buy({ plateNumber: "51K44444" });
  assert.equal((await device(`/visits/${sold.body.id}/payment-intents`, "POST", { method: "vietqr" }, { "idempotency-key": randomUUID() })).body.code, "METHOD_NOT_AVAILABLE");
  await cancel(sold.body.id);
  assert.equal((await save({ disabledMethods: ["vietqr", "cash"] })).body.saleDisabledReason, "PAYMENT_NOT_CONFIGURED");
  await save({ disabledMethods: [] });
});

test("kiosk web: asks the exact type only when the engine is unsure, and sells at that type's price", async () => {
  const folder = resolve(process.cwd(), "../washconnect/public/kiosk"), page: Json = { crypto: globalThis.crypto }, context = createContext({ window: page, console, setTimeout, clearTimeout, Date });
  for (const file of ["core.js", "live-station.js"]) runInContext(await readFile(resolve(folder, file), "utf8"), context);
  const kiosk = new page.LiveStation(null, (method: string, path: string, body: unknown, headers: Record<string, string>) => call(path.slice(4), method, body, null, headers)), k = kiosk.k;
  await kiosk.loadConfig();
  assert.equal(kiosk.S.config.welcome, "Chào mừng");
  assert.equal(kiosk.S.idleMs, 60000);
  // Results of the earlier tests were taken seconds ago at this bay and would be paired with the next car.
  await db.update(vehicleClassificationResultsTable).set({ capturedAt: new Date(Date.now() - 60_000) }).where(eq(vehicleClassificationResultsTable.locationId, locationId));
  const arrive = async (plate: string, confidence: number) => { const id = randomUUID(); await read(plate, id); await classify(LABEL, confidence, { anprExternalEventId: id }); assert.equal(await kiosk.watchCamera(true), true); kiosk.tick(1500); };
  await arrive("51K55555", 60);
  assert.equal(k.step, "plate", "an unsure engine leaves the choice to the customer");
  kiosk.setKind("K01", "4W");
  kiosk.confirmPlate("K01");
  assert.equal(k.step, "plate");
  kiosk.setType("K01", LARGE);
  kiosk.confirmPlate("K01");
  assert.equal(k.step, "service", k.err);
  assert.deepEqual([...kiosk.offers(k)].map((item: Json) => [item.s.code, item.price]), [["wash", 80000]]);
  kiosk.pick("K01", "wash"); kiosk.toOrder("K01");
  await kiosk.choose("K01", "CASH");
  assert.equal(k.step, "pay", k.err);
  const [visit] = await db.select().from(washVisitsTable).where(eq(washVisitsTable.id, kiosk.orderOf(k.sid).visit));
  assert.equal(visit!.vehicleTypeCode, LARGE);
  kiosk.cancel("K01"); await kiosk.flushOut();
  await arrive("51K66666", 95);
  assert.equal(k.step, "found", "a sure engine needs no question");
  kiosk.confirmPlate("K01");
  assert.equal(k.step, "service");
  assert.equal([...kiosk.offers(k)][0].price, 80000);
  kiosk.cancel("K01");
});
