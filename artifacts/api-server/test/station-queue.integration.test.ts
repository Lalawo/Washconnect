import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { after, before, test } from "node:test";
import { createContext, runInContext } from "node:vm";
import express from "express";
import { eq } from "drizzle-orm";
import {
  branchesTable, branchTransactionsTable, db, deviceCredentialsTable, devicesTable, kioskCreditsTable, locationBaysTable,
  locationZonesTable, locationsTable, machineSessionsTable, pool, washOrdersTable, washServicesTable, washVisitsTable,
} from "@workspace/db";
import deviceApiRouter, { setSiteGateForTests } from "../src/routes/deviceApi";
import stationRouter from "../src/routes/stationOperations";
import { syncBuiltInAccessControl } from "../src/routes/auth";
import { formatDeviceToken, hashDeviceSecret, newDeviceSecret, tokenPrefix } from "../src/lib/deviceTokens";

const runId = randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase();
const SEPAY_KEY = `sepay-q-${runId}`;
const ACCOUNT = "0011002222222";
const BASIC = `BASIC_${runId}`;
const PLUS = `PLUS_${runId}`;
let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
let baseUrl = "";
let siteId = "";
let branchId = 0;
let txNo = Date.now() % 1e9;
type Who = "k1" | "k2" | "m1" | "m2" | "m3";
const devices = {} as Record<Who, { id: number; token: string }>;
const bays = {} as Record<"B1" | "B2" | "B3", string>;

async function http(path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(`${baseUrl}${path}`, { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}
const as = (who: Who, path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) =>
  http(`/api/device${path}`, method, body, { authorization: `Bearer ${devices[who].token}`, ...headers });
const staff = (path: string, method = "GET", body?: unknown, portal = "super_admin") =>
  http(`/api/v1/operations/station${path}`, method, body, { "x-washconnect-dev-portal": portal });
const newPlate = () => `51K${10000 + Math.floor(Math.random() * 89999)}`;

async function order(who: Who, vehicleType = "car", plateNumber = newPlate(), packageId = BASIC, expectedAmount = 50000) {
  return as(who, "/visits", "POST", { packageId, expectedAmount, vehicleType, plateNumber, plateSource: "manual" }, { "idempotency-key": randomUUID() });
}
async function pay(code: string, amount = 50000) {
  txNo += 1;
  const result = await http("/api/payment-webhooks/sepay", "POST", {
    id: txNo, gateway: "VCB", transactionDate: "2026-12-29 10:00:00", accountNumber: ACCOUNT, subAccount: "", code: null, content: code,
    transferType: "in", description: "", transferAmount: amount, accumulated: 0, referenceCode: `FT${txNo}`,
  }, { authorization: `Apikey ${SEPAY_KEY}` });
  assert.equal(result.status, 200);
}
async function buy(who: Who, vehicleType = "car", packageId = BASIC, amount = 50000) {
  const created = await order(who, vehicleType, newPlate(), packageId, amount);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  await pay(created.body.code, amount);
  return created.body.id as number;
}
const queueOf = async (who: Who, visitId: number) => (await as(who, `/visits/${visitId}`)).body.queue;
async function machine(who: Who, type: string, visitId: number) {
  const result = await as(who, "/events", "POST", { events: [{ eventId: randomUUID(), type, visitId, occurredAt: new Date().toISOString(), data: {} }] });
  return result.body.results[0] as { status: string; error: string | null };
}
const session = async (visitId: number) => (await db.select().from(machineSessionsTable).where(eq(machineSessionsTable.visitId, visitId)))[0]!;
const backdateCall = (visitId: number) => db.update(machineSessionsTable).set({ calledAt: new Date(Date.now() - 181_000) }).where(eq(machineSessionsTable.visitId, visitId));

async function addDevice(who: Who, deviceType: string, configuration: Record<string, unknown>) {
  const [device] = await db.insert(devicesTable).values({ branchId, deviceType, iotTopic: `wc/q/${runId}/${who}`, status: "online", configuration }).returning();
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
  const [branch] = await db.insert(branchesTable).values({ name: `Queue ${runId}`, address: "Test" }).returning();
  branchId = branch!.id;
  const [location] = await db.insert(locationsTable).values({
    locationCode: `Q${runId}`, locationName: `Trạm hàng chờ ${runId}`, legacyBranchId: branchId, status: "active",
    developmentProfile: {
      englishName: "", siteType: "", siteCategory: "", timezone: "Asia/Ho_Chi_Minh", expectedStaffCount: null, contacts: [], holidaySchedule: [], managementNotes: "",
      bankQr: { bankBin: "970436", accountNumber: ACCOUNT, accountName: "Tram Q" },
    } as never,
  }).returning();
  siteId = location!.id;
  const [zone] = await db.insert(locationZonesTable).values({ locationId: siteId, zoneCode: "Z1", zoneName: "Zone 1" } as never).returning();
  const kiosk = { vehicleTypes: ["car"], ownerInfo: "off" };
  await addDevice("k1", "kiosk", { kiosk: { ...kiosk, packages: { [BASIC]: { durationSeconds: 300 }, [PLUS]: {} } } });
  await addDevice("k2", "kiosk", { kiosk });
  for (const [who, code] of [["m1", "B1"], ["m2", "B2"], ["m3", "B3"]] as const) {
    await addDevice(who, "wash_machine", {});
    const [bay] = await db.insert(locationBaysTable).values({ locationId: siteId, zoneId: zone!.id, bayCode: code, bayName: `Khoang ${code}`, bayType: "AUTOMATIC_BAY", machineId: devices[who].id }).returning();
    bays[code] = bay!.id;
  }
  const pricing = (price: number) => ["motorcycle", "car"].map((vehicleType) => ({ vehicleType: vehicleType as "car", mode: "automatic" as const, price }));
  await db.insert(washServicesTable).values([
    { branchId, code: BASIC, name: "Rửa cơ bản", modes: ["automatic"], vehicleTypes: ["motorcycle", "car"], pricingRules: pricing(50000) },
    { branchId, code: PLUS, name: "Rửa kỹ", modes: ["automatic"], vehicleTypes: ["motorcycle", "car"], pricingRules: pricing(90000) },
  ]);
  const app = express();
  app.use(express.json({ verify: (req, _res, buf) => { (req as unknown as { rawBody?: Buffer }).rawBody = Buffer.from(buf); } }));
  app.use("/api", deviceApiRouter);
  app.use("/api", stationRouter);
  server = app.listen(0);
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  server?.close();
  await pool.end();
});

const settings = (over: { mode?: string; bays?: Array<{ id: string; sharedQueue: boolean; vehicleTypes: string[] }>; packages?: Record<string, string[]> } = {}) => ({
  kiosks: (["k1", "k2"] as const).map((who, index) => ({ deviceId: devices[who].id, mode: over.mode ?? "shared", laneCode: `L${index + 1}`, washModel: null, vehicleTypes: ["motorcycle", "car"], ownerInfo: "off", staffCash: true })),
  bays: over.bays ?? [
    { id: bays.B1, sharedQueue: true, vehicleTypes: ["motorcycle"] },
    { id: bays.B2, sharedQueue: true, vehicleTypes: [] },
    { id: bays.B3, sharedQueue: false, vehicleTypes: [] },
  ],
  packageVehicleTypes: over.packages ?? { [PLUS]: ["car"] },
});

test("the station is configured in one place and kiosks follow it", async () => {
  assert.equal((await as("k1", "/config")).body.saleDisabledReason, "NO_BAY", "a kiosk without a bay sells nothing until it joins the shared queue");
  const url = `?locationId=${siteId}`;
  assert.equal((await staff(url, "GET", undefined, "customer")).status, 403);
  const saved = await staff(url, "PUT", settings());
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const photos = { welcome: "https://example.com/tram.jpg", motorcycle: "", car: "", commercial: "" };
  assert.equal((await staff(url, "PUT", { ...settings(), photos: { ...photos, car: "javascript:alert(1)" } })).status, 422);
  assert.deepEqual((await staff(url, "PUT", { ...settings(), photos })).body.photos, photos);
  assert.deepEqual((await staff(url, "PUT", settings())).body.photos, photos, "an older page that does not send photos keeps them");
  assert.deepEqual((await as("k1", "/config")).body.station.photos, photos);
  assert.deepEqual(saved.body.kiosks.map((item: { mode: string; laneCode: string }) => [item.mode, item.laneCode]), [["shared", "L1"], ["shared", "L2"]]);
  assert.deepEqual(saved.body.bays.map((item: { sharedQueue: boolean }) => item.sharedQueue), [true, true, false]);
  assert.deepEqual(saved.body.packages.find((item: { code: string }) => item.code === PLUS).vehicleTypes, ["car"]);
  const config = (await as("k1", "/config")).body;
  assert.equal(config.saleEnabled, true, config.saleDisabledReason);
  assert.equal(config.bay, null);
  assert.deepEqual(config.station.bays.map((item: { code: string }) => item.code), ["B1", "B2"]);
  assert.deepEqual(config.packages.map((item: { id: string; vehicleType: string }) => `${item.id}/${item.vehicleType}`).sort(),
    [`${BASIC}/car`, `${BASIC}/motorcycle`, `${PLUS}/car`]);
  const kept = (await db.select().from(devicesTable).where(eq(devicesTable.id, devices.k1.id)))[0]!.configuration as { kiosk: { packages: Record<string, unknown> } };
  assert.ok(kept.kiosk.packages[BASIC], "other device settings survive");
});

test("two kiosks sell while cars wait; bays call the right vehicles in order of payment", async () => {
  const car1 = await buy("k1");
  const called = await queueOf("k1", car1);
  assert.equal(called.state, "called");
  assert.equal(called.bayCode, "B2", "a car does not enter the motorcycle bay");
  assert.match(called.ticket, /^A\d{3}$/);
  const car2 = await buy("k1");
  const car3 = await buy("k2");
  const bike = await buy("k2", "motorcycle");
  assert.deepEqual([(await queueOf("k1", car2)).position, (await queueOf("k2", car3)).position], [1, 2]);
  assert.ok((await queueOf("k2", car3)).etaMinutes >= 5);
  assert.equal((await queueOf("k2", bike)).bayCode, "B1", "the motorcycle passes the waiting cars into its own bay");
  const tickets = await Promise.all([car1, car2, car3, bike].map(async (id) => (await session(id)).ticketNo));
  assert.equal(new Set(tickets).size, 4, "one ticket series for all kiosks");
  assert.equal((await as("m2", "/queue")).body.current.visitId, car1, "the machine knows which car to wash");
  assert.equal((await machine("m1", "wash.started", car1)).status, "rejected", "another bay cannot start this car");
  assert.equal((await machine("k1", "wash.started", car1)).status, "rejected", "neither can the kiosk");
  assert.equal((await machine("m2", "wash.started", car1)).status, "accepted");
  assert.equal((await queueOf("k1", car1)).state, "washing");
  assert.equal((await machine("m2", "wash.completed", car1)).status, "accepted");
  assert.equal((await session(car2)).bayId, bays.B2, "the next car is called at once");
  assert.equal((await as("k1", `/visits/${car1}`)).body.queue, null);

  // Staff finish the rest on the W-station page.
  const act = async (id: number, action: string) => staff(`/sessions/${(await session(id)).id}`, "POST", { action });
  assert.equal((await act(car3, "start")).status, 409, "a waiting car has no bay yet");
  assert.equal((await act(car2, "start")).status, 200);
  const after = await act(car2, "complete");
  assert.equal(after.body.entries.find((item: { visitId: number }) => item.visitId === car3).state, "called");
  assert.equal((await act(car3, "complete")).status, 200);
  assert.equal((await act(bike, "complete")).status, 200);
  assert.equal((await db.select().from(washVisitsTable).where(eq(washVisitsTable.id, car3)))[0]!.status, "exited");
});

test("a car that does not come lets the next one in; after two calls it waits for staff", async () => {
  const late = await buy("k1");
  assert.equal((await queueOf("k1", late)).state, "called");
  await backdateCall(late);
  assert.equal((await queueOf("k1", late)).state, "called", "nobody waits, so the bay is kept");
  const next = await buy("k2");
  assert.equal((await queueOf("k2", next)).state, "called");
  assert.equal((await queueOf("k1", late)).state, "waiting");
  await machine("m2", "wash.completed", next);
  assert.equal((await queueOf("k1", late)).state, "called");
  const third = await buy("k2");
  await backdateCall(late);
  assert.equal((await queueOf("k2", third)).state, "called");
  assert.equal((await queueOf("k1", late)).state, "held");
  await machine("m2", "wash.completed", third);
  assert.equal((await queueOf("k1", late)).state, "held", "it is not called a third time by itself");
  const recalled = await staff(`/sessions/${(await session(late)).id}`, "POST", { action: "recall" });
  assert.equal(recalled.body.entries.find((item: { visitId: number }) => item.visitId === late).state, "called");
  await machine("m2", "wash.completed", late);
});

test("money and machine problems never lose a car or block a bay", async () => {
  // Cancelled before paying, then paid late: a credit, no ticket.
  const gone = (await order("k1")).body;
  assert.equal((await order("k1")).body.code, "BAY_BUSY", "one unpaid order per kiosk");
  assert.equal((await as("k1", `/visits/${gone.id}/cancel`, "POST", { reason: "customer_cancelled" })).status, 200);
  await pay(gone.code);
  assert.equal((await db.select().from(kioskCreditsTable).where(eq(kioskCreditsTable.visitId, gone.id))).length, 1);

  // A stopped machine is skipped; the car waits and is called when it recovers.
  await as("m2", "/events", "POST", { events: [{ eventId: randomUUID(), type: "machine.error", occurredAt: new Date().toISOString(), data: {} }] });
  const waiting = await buy("k1");
  assert.equal((await queueOf("k1", waiting)).state, "waiting");
  await as("m2", "/events", "POST", { events: [{ eventId: randomUUID(), type: "machine.recovered", occurredAt: new Date().toISOString(), data: {} }] });
  assert.equal((await queueOf("k1", waiting)).state, "called");

  // The machine stops after the call: the car keeps its place and is called again, without a missed call.
  await as("m2", "/events", "POST", { events: [{ eventId: randomUUID(), type: "machine.estop", occurredAt: new Date().toISOString(), data: {} }] });
  assert.equal((await queueOf("k1", waiting)).state, "waiting");
  await as("m2", "/events", "POST", { events: [{ eventId: randomUUID(), type: "machine.recovered", occurredAt: new Date().toISOString(), data: {} }] });
  assert.equal((await queueOf("k1", waiting)).state, "called");
  assert.equal((await session(waiting)).missedCalls, 0);

  // Staff confirm cash by hand, even with the kiosk busy elsewhere.
  const cash = (await order("k2")).body;
  await db.update(washOrdersTable).set({ paymentStatus: "paid", paymentMethod: "cash" }).where(eq(washOrdersTable.visitId, cash.id));
  assert.equal((await queueOf("k2", cash.id)).state, "waiting");
  // Refunded while waiting: leaves the queue without a second credit.
  await db.update(washOrdersTable).set({ paymentStatus: "refunded" }).where(eq(washOrdersTable.visitId, cash.id));
  assert.equal((await as("k2", `/visits/${cash.id}`)).body.status, "cancelled");
  assert.equal((await db.select().from(kioskCreditsTable).where(eq(kioskCreditsTable.visitId, cash.id))).length, 0);

  // Staff close the visit on another screen: the bay is free for the next car.
  await machine("m2", "wash.started", waiting);
  const after = await buy("k1");
  await db.update(washVisitsTable).set({ status: "exited", exitedAt: new Date() }).where(eq(washVisitsTable.id, waiting));
  assert.equal((await queueOf("k1", after)).state, "called");
  const fault = await staff(`/sessions/${(await session(after)).id}`, "POST", { action: "fault" });
  assert.equal(fault.status, 200);
  assert.equal((await db.select().from(kioskCreditsTable).where(eq(kioskCreditsTable.visitId, after)))[0]!.reason, "faulted");
  const receipts = await db.select().from(branchTransactionsTable).where(eq(branchTransactionsTable.branchId, branchId));
  assert.equal(new Set(receipts.map((item) => item.idempotencyKey)).size, receipts.length);
});

test("many readers at once: every bay gets one car and every car one ticket", async () => {
  const cars = [await buy("k1"), await buy("k2"), await buy("k1"), await buy("k2")];
  await Promise.all(Array.from({ length: 12 }, (_, index) => index % 2 ? as("k1", "/queue") : as("m2", "/queue")));
  const rows = await Promise.all(cars.map(session));
  assert.equal(rows.filter((row) => row.bayId === bays.B2).length, 1);
  assert.deepEqual(rows.map((row) => row.ticketNo! - rows[0]!.ticketNo!), [0, 1, 2, 3]);
  for (const id of cars) assert.equal((await machine("m2", "wash.completed", id)).status, "accepted");
});

test("entry camera of a lane feeds the shared kiosk of that lane only", async () => {
  const plate = newPlate();
  const read = await as("k1", "/anpr/events", "POST", { externalEventId: randomUUID(), rawPlate: plate, confidence: 96, capturedAt: new Date().toISOString(), direction: "entry" });
  assert.equal(read.status, 201, JSON.stringify(read.body));
  assert.equal((await as("k1", "/anpr/latest")).body.detection.plateNumber, plate);
  assert.equal((await as("k2", "/anpr/latest")).body.detection, null);
  // A separate camera names the lane.
  const plate2 = newPlate();
  assert.equal((await as("m3", "/anpr/events", "POST", { externalEventId: randomUUID(), rawPlate: plate2, confidence: 96, laneCode: "L2", capturedAt: new Date().toISOString(), direction: "entry" })).status, 201);
  assert.equal((await as("k2", "/anpr/latest")).body.detection.plateNumber, plate2);
  const sold = await as("k2", "/visits", "POST", { packageId: BASIC, expectedAmount: 50000, vehicleType: "car", plateSource: "anpr", anprEventId: (await as("k2", "/anpr/latest")).body.detection.eventId }, { "idempotency-key": randomUUID() });
  assert.equal(sold.status, 201, JSON.stringify(sold.body));
  await as("k2", `/visits/${sold.body.id}/cancel`, "POST", { reason: "customer_cancelled" });
});

test("web kiosk in a shared station: sells, shows the ticket and the bay, then serves the next car", async () => {
  const page: Record<string, unknown> = { crypto: globalThis.crypto };
  const context = createContext({ window: page, console, setTimeout, clearTimeout, Date });
  for (const file of ["core.js", "live-station.js"]) runInContext(await readFile(resolve(process.cwd(), "../washconnect/public/kiosk", file), "utf8"), context);
  // The page has no types: only the members used here.
  const Station = page.LiveStation as new (state: unknown, request: unknown) => any;
  const kiosk = new Station(null, (method: string, path: string, body: unknown, headers: Record<string, string>) =>
    http(path, method, body, { authorization: `Bearer ${devices.k1.token}`, ...headers }));
  await kiosk.loadConfig();
  assert.equal(kiosk.S.model, 2);
  assert.equal(kiosk.k.lane, "L1");
  const sell = async () => {
    await as("k1", "/anpr/events", "POST", { externalEventId: randomUUID(), rawPlate: newPlate(), confidence: 97, capturedAt: new Date().toISOString(), direction: "entry", vehicleCategory: "car" });
    assert.equal(await kiosk.watchCamera(false), true);
    kiosk.tick(1500);
    if (kiosk.k.step === "found") kiosk.confirmPlate("K01");
    assert.equal(kiosk.k.step, "service", `${kiosk.k.step} ${kiosk.k.err}`);
    kiosk.pick("K01", BASIC);
    kiosk.toOrder("K01");
    await kiosk.choose("K01", "QR");
    const sold = kiosk.orderOf(kiosk.k.sid);
    assert.equal(kiosk.k.step, "pay", kiosk.k.err);
    await pay(sold.code);
    await kiosk.watchPayment(false);
    assert.match(sold.ticket, /^A\d{3}$/);
    return sold;
  };
  const first = await sell();
  assert.equal(first.status, "ASSIGNED");
  assert.equal(first.machine, "B2");
  kiosk.tick(3000);
  assert.equal(kiosk.k.step, "follow");
  for (let i = 0; i < 7; i++) kiosk.tick(5000);
  assert.equal(kiosk.k.step, "welcome", "the screen is free for the next car while the first one still waits");
  const second = await sell();
  assert.equal(second.status, "QUEUED");
  assert.equal(kiosk.position(second), 1);
  kiosk.tick(3000);
  await machine("m2", "wash.completed", first.visit);
  await kiosk.watchQueue();
  assert.equal(second.status, "ASSIGNED");
  await machine("m2", "wash.started", second.visit);
  await kiosk.watchQueue();
  assert.equal(kiosk.k.step, "welcome");
  await machine("m2", "wash.completed", second.visit);
  assert.equal((await kiosk.heartbeat()).saleEnabled, true);
});

test("a kiosk's own bay cannot join the shared queue, and a kiosk can go back to one bay", async () => {
  await db.update(locationBaysTable).set({ machineId: devices.k2.id }).where(eq(locationBaysTable.id, bays.B3));
  const refused = await staff(`?locationId=${siteId}`, "PUT", settings({ bays: [{ id: bays.B3, sharedQueue: true, vehicleTypes: [] }] }));
  assert.equal(refused.status, 422);
  const body = settings();
  body.kiosks[1]!.mode = "single";
  assert.equal((await staff(`?locationId=${siteId}`, "PUT", body)).status, 200);
  const config = (await as("k2", "/config")).body;
  assert.equal(config.station.mode, "single");
  assert.equal(config.bay.code, "B3");
  assert.equal(config.saleEnabled, true, config.saleDisabledReason);
  const visit = await buy("k2");
  assert.equal((await as("k2", `/visits/${visit}`)).body.queue, null, "a single-bay kiosk never uses the queue");
  assert.equal((await machine("k2", "wash.completed", visit)).status, "accepted");
});
