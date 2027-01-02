import { Router, type IRouter, type Response } from "express";
import { alias } from "drizzle-orm/pg-core";
import { pipeline } from "node:stream/promises";
import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import {
  ConfirmVehicleReadBody, ConfirmVehicleReadParams, ConfirmVehicleReadResponse, GetKioskParams, GetKioskResponse, ListKiosksResponse, ListVehicleReadsQueryParams, ListVehicleReadsResponse,
  UpdateKioskSettingsBody, UpdateKioskSettingsParams, UpdateKioskSettingsResponse,
} from "@workspace/api-zod";
import {
  anprEventsTable, appUsersTable, db, deviceEventsTable, devicesTable, locationBaysTable, locationsTable, partnersTable, vehicleClassificationResultsTable, vehicleRecognitionResultsTable, vehicleTypesTable,
} from "@workspace/db";
import { hasBranchAccess, hasBranchPermission, requirePermission, type AccessContext } from "../lib/access-control";
import { readBankQr } from "../lib/bankQr";
import { withConnection } from "../lib/deviceConnection";
import { siteDocumentStorage } from "../lib/siteDocumentStorage";
import { isKiosk } from "../lib/stationQueue";
import { getSystemSetting } from "../lib/systemSettings";
import { activeVehicleType, applyToOpenVisit, confirmClassification, IMAGE_PATH, vehicleTypesByCode } from "../lib/vehicleRecognition";
import { enabledWalletMethods } from "../lib/walletPayments";
import { kioskSettings, loadDeviceContext } from "./deviceApi";

/** Kiosks of the whole network, and the results of the vehicle classification engine that wait for a person. */
const router: IRouter = Router();
type Device = typeof devicesTable.$inferSelect;
type Site = { id: string; name: string; branchId: number | null; partnerName: string | null };
const ctx = (res: Response) => res.locals.accessContext as AccessContext;
const missing = (res: Response, what: string) => { res.status(404).json({ error: `Không tìm thấy ${what}.`, code: "RESOURCE_NOT_FOUND" }); };
const allowed = (context: AccessContext, branchId: number | null, permission: string) =>
  context.isPlatformAdmin || (branchId !== null && hasBranchAccess(context, branchId) && hasBranchPermission(context, branchId, permission));

const siteColumns = { id: locationsTable.id, name: locationsTable.locationName, branchId: locationsTable.legacyBranchId, partnerName: partnersTable.partnerName };
const sitesOf = (branchIds: number[]) => db.select(siteColumns).from(locationsTable).leftJoin(partnersTable, eq(partnersTable.id, locationsTable.partnerId)).where(inArray(locationsTable.legacyBranchId, branchIds));

function summary(device: Device, site: Site | undefined, bayName: string | null) {
  const settings = kioskSettings(device);
  return {
    deviceId: device.id, name: [device.manufacturer, device.model].filter(Boolean).join(" ") || device.serialNumber || `Kiosk #${device.id}`, serialNumber: device.serialNumber,
    locationId: site?.id ?? null, locationName: site?.name ?? "Chưa gắn trạm", partnerName: site?.partnerName ?? null, status: device.status, lastOnline: device.lastOnline?.toISOString() ?? null,
    softwareVersion: device.softwareVersion, mode: settings.shared ? "shared" as const : "single" as const, bayName, laneCode: settings.laneCode || null, salesPaused: settings.salesPaused, vehicleClasses: settings.vehicleTypes,
  };
}

router.get("/v1/kiosks", requirePermission("devices.read"), async (_req, res): Promise<void> => {
  const context = ctx(res);
  const rows = await db.select().from(devicesTable).where(sql`lower(${devicesTable.deviceType}) = 'kiosk' or ${devicesTable.configuration} ? 'kiosk'`).orderBy(asc(devicesTable.branchId), asc(devicesTable.id));
  const devices = await withConnection(db, rows.filter((device) => allowed(context, device.branchId, "devices.read")));
  if (!devices.length) { res.json([]); return; }
  const [sites, bays] = await Promise.all([
    sitesOf([...new Set(devices.map((device) => device.branchId))]),
    db.select({ machineId: locationBaysTable.machineId, name: locationBaysTable.bayName }).from(locationBaysTable).where(inArray(locationBaysTable.machineId, devices.map((device) => device.id))),
  ]);
  res.json(ListKiosksResponse.parse(devices.map((device) => summary(device, sites.find((site) => site.branchId === device.branchId), bays.find((bay) => bay.machineId === device.id)?.name ?? null))));
});

async function findKiosk(context: AccessContext, deviceId: number, permission: string) {
  const [device] = await db.select().from(devicesTable).where(eq(devicesTable.id, deviceId)).limit(1);
  return device && isKiosk(device) && allowed(context, device.branchId, permission) ? device : null;
}

async function profile(context: AccessContext, stored: Device) {
  const [device] = await withConnection(db, [stored]);
  const since = new Date(Date.now() - 24 * 3_600_000);
  const [sale, [site], [bay], activity, threshold] = await Promise.all([
    loadDeviceContext(stored), sitesOf([stored.branchId]),
    db.select({ id: locationBaysTable.id, name: locationBaysTable.bayName }).from(locationBaysTable).where(eq(locationBaysTable.machineId, stored.id)).limit(1),
    db.select({ id: deviceEventsTable.id, eventType: deviceEventsTable.eventType, severity: deviceEventsTable.severity, message: deviceEventsTable.message, createdAt: deviceEventsTable.createdAt })
      .from(deviceEventsTable).where(eq(deviceEventsTable.deviceId, stored.id)).orderBy(desc(deviceEventsTable.id)).limit(15),
    getSystemSetting(db, "anpr.confirm_below_percent"),
  ]);
  const settings = kioskSettings(stored);
  // Reads this kiosk uses: its bay's, or for a shared kiosk those of its entry lane.
  const input = sql`${anprEventsTable.payload}->'input'`;
  const readHere = settings.shared ? sql`(${input}->>'deviceId' = ${String(stored.id)} or ${input}->>'laneCode' = ${settings.laneCode})` : sql`${input}->>'bayId' = ${bay?.id ?? ""}`;
  const resultHere = settings.shared ? sql`(${vehicleClassificationResultsTable.deviceId} = ${stored.id} or ${vehicleClassificationResultsTable.laneCode} = ${settings.laneCode})`
    : bay ? eq(vehicleClassificationResultsTable.bayId, bay.id) : sql`false`;
  const [[plates], [types]] = site ? await Promise.all([
    db.select({ total: sql<number>`count(*)::int`, unsure: sql<number>`(count(*) filter (where ${vehicleRecognitionResultsTable.confidence} < ${threshold}))::int`, last: sql<string | null>`max(${anprEventsTable.capturedAt})` })
      .from(anprEventsTable).innerJoin(vehicleRecognitionResultsTable, eq(vehicleRecognitionResultsTable.eventId, anprEventsTable.id))
      .where(and(eq(anprEventsTable.locationId, site.id), gte(anprEventsTable.capturedAt, since), readHere)),
    db.select({ total: sql<number>`count(*)::int`, unsure: sql<number>`(count(*) filter (where ${vehicleClassificationResultsTable.status} <> 'recognized'))::int` })
      .from(vehicleClassificationResultsTable).where(and(eq(vehicleClassificationResultsTable.locationId, site.id), gte(vehicleClassificationResultsTable.capturedAt, since), resultHere)),
  ]) : [[], []];
  const cash = (stored.configuration as { kiosk?: { cash?: { staff?: boolean; acceptor?: boolean } } }).kiosk?.cash;
  const ready = new Map<string, boolean>([["vietqr", Boolean(sale.location && readBankQr(sale.location.developmentProfile))], ...(["momo", "zalopay", "vnpay"] as const).map((method) => [method, enabledWalletMethods().includes(method)] as [string, boolean]),
    ["cash", Boolean(cash?.staff || cash?.acceptor)]]);
  return {
    kiosk: summary(device!, site, settings.shared ? null : bay?.name ?? null), canEdit: allowed(context, stored.branchId, "devices.manage"), saleEnabled: sale.saleEnabled, saleDisabledReason: sale.saleDisabledReason, washModel: sale.washModel,
    services: sale.packages.map((pkg) => ({ code: pkg.id, name: pkg.name, vehicleClass: pkg.vehicleType, price: pkg.price, vehiclePrices: pkg.vehiclePrices })),
    vehicleTypes: await vehicleTypesByCode(db, sale.packages.flatMap((pkg) => pkg.vehiclePrices.map((row) => row.vehicleTypeCode))),
    paymentMethods: [...ready].map(([method, isReady]) => ({ method, ready: isReady, enabled: !settings.disabledMethods.includes(method) })),
    screen: settings.screen, recognition: { plateReads: plates?.total ?? 0, plateUnsure: plates?.unsure ?? 0, classifications: types?.total ?? 0, classificationsUnsure: types?.unsure ?? 0, lastReadAt: plates?.last ? new Date(plates.last).toISOString() : null },
    activity: activity.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
  };
}

router.get("/v1/kiosks/:deviceId", requirePermission("devices.read"), async (req, res): Promise<void> => {
  const params = GetKioskParams.safeParse(req.params), device = params.success ? await findKiosk(ctx(res), params.data.deviceId, "devices.read") : null;
  if (!device) { missing(res, "kiosk"); return; }
  res.json(GetKioskResponse.parse(await profile(ctx(res), device)));
});

router.put("/v1/kiosks/:deviceId", requirePermission("devices.manage"), async (req, res): Promise<void> => {
  const params = UpdateKioskSettingsParams.safeParse(req.params), body = UpdateKioskSettingsBody.safeParse(req.body);
  if (!params.success || !body.success) { res.status(400).json({ error: "Nội dung màn hình hoặc cách thanh toán không hợp lệ." }); return; }
  const context = ctx(res), device = await findKiosk(context, params.data.deviceId, "devices.manage");
  if (!device) { missing(res, "kiosk"); return; }
  const disabledMethods = [...new Set(body.data.disabledMethods)], screen = { ...body.data.screen, welcome: body.data.screen.welcome.trim(), notice: body.data.screen.notice.trim() };
  const saved = await db.transaction(async (tx) => {
    const [current] = await tx.select().from(devicesTable).where(eq(devicesTable.id, device.id)).for("update");
    const configuration = current!.configuration, kiosk = (configuration.kiosk ?? {}) as Record<string, unknown>;
    const [next] = await tx.update(devicesTable).set({ configuration: { ...configuration, kiosk: { ...kiosk, screen, disabledMethods } }, updatedAt: new Date() }).where(eq(devicesTable.id, device.id)).returning();
    await tx.insert(deviceEventsTable).values({ deviceId: device.id, branchId: device.branchId, eventType: "configuration_updated", message: "Màn hình và cách thanh toán của kiosk đã được cập nhật.",
      details: { before: { screen: kiosk.screen ?? null, disabledMethods: kiosk.disabledMethods ?? [] }, after: { screen, disabledMethods } }, source: "system", actorId: context.user.id });
    return next!;
  });
  res.json(UpdateKioskSettingsResponse.parse(await profile(context, saved)));
});

// --- Vehicle classification results ------------------------------------------

const guessed = alias(vehicleTypesTable, "guessed_type"), confirmed = alias(vehicleTypesTable, "confirmed_type");
async function readRows(where: ReturnType<typeof and>) {
  const rows = await db.select({ row: vehicleClassificationResultsTable, plate: anprEventsTable.normalizedPlate, bay: locationBaysTable.bayName, typeName: guessed.typeName, confirmedName: confirmed.typeName, byName: appUsersTable.displayName })
    .from(vehicleClassificationResultsTable).leftJoin(anprEventsTable, eq(anprEventsTable.id, vehicleClassificationResultsTable.anprEventId)).leftJoin(locationBaysTable, eq(locationBaysTable.id, vehicleClassificationResultsTable.bayId))
    .leftJoin(guessed, eq(guessed.typeCode, vehicleClassificationResultsTable.vehicleTypeCode)).leftJoin(confirmed, eq(confirmed.typeCode, vehicleClassificationResultsTable.confirmedTypeCode))
    .leftJoin(appUsersTable, eq(appUsersTable.id, vehicleClassificationResultsTable.confirmedBy)).where(where)
    .orderBy(sql`${vehicleClassificationResultsTable.status} not in ('needs_confirmation', 'unmapped')`, desc(vehicleClassificationResultsTable.capturedAt)).limit(200);
  return rows.map(({ row, plate, bay, typeName, confirmedName, byName }) => ({
    id: row.id, capturedAt: row.capturedAt.toISOString(), plate, place: bay ?? (row.laneCode ? `Làn ${row.laneCode}` : "Chưa rõ vị trí"), engine: row.engineCode, simulated: row.simulated, label: row.label, vehicleTypeCode: row.vehicleTypeCode,
    vehicleTypeName: typeName, confidence: row.confidence, status: row.status, confirmedTypeCode: row.confirmedTypeCode, confirmedTypeName: confirmedName, confirmedSource: row.confirmedSource, confirmedByName: byName, note: row.note, hasImage: row.imagePath !== null,
  }));
}

async function findRead(context: AccessContext, id: string, permission: string) {
  const [found] = await db.select({ row: vehicleClassificationResultsTable, branchId: locationsTable.legacyBranchId }).from(vehicleClassificationResultsTable)
    .innerJoin(locationsTable, eq(locationsTable.id, vehicleClassificationResultsTable.locationId)).where(eq(vehicleClassificationResultsTable.id, id)).limit(1);
  return found && allowed(context, found.branchId, permission) ? found.row : null;
}

router.get("/v1/operations/vehicle-reads", requirePermission("operations.read"), async (req, res): Promise<void> => {
  const query = ListVehicleReadsQueryParams.safeParse(req.query);
  const [site] = query.success ? await db.select({ id: locationsTable.id, branchId: locationsTable.legacyBranchId }).from(locationsTable).where(eq(locationsTable.id, query.data.locationId)).limit(1) : [];
  if (!site || !allowed(ctx(res), site.branchId, "operations.read")) { missing(res, "trạm"); return; }
  const types = await db.select({ code: vehicleTypesTable.typeCode, name: vehicleTypesTable.typeName, vehicleClass: vehicleTypesTable.operationalClass }).from(vehicleTypesTable).where(eq(vehicleTypesTable.status, "active")).orderBy(asc(vehicleTypesTable.sortOrder));
  res.json(ListVehicleReadsResponse.parse({
    canConfirm: allowed(ctx(res), site.branchId, "operations.write"), vehicleTypes: types,
    reads: await readRows(and(eq(vehicleClassificationResultsTable.locationId, site.id), gte(vehicleClassificationResultsTable.capturedAt, new Date(Date.now() - 7 * 86_400_000)))),
  }));
});

router.post("/v1/operations/vehicle-reads/:readId/confirm", requirePermission("operations.write"), async (req, res): Promise<void> => {
  const params = ConfirmVehicleReadParams.safeParse(req.params), body = ConfirmVehicleReadBody.safeParse(req.body), context = ctx(res);
  const read = params.success ? await findRead(context, params.data.readId, "operations.write") : null;
  if (!read) { missing(res, "lần nhận diện"); return; }
  const type = body.success ? await activeVehicleType(db, body.data.vehicleTypeCode) : null;
  if (!body.success || !type) { res.status(400).json({ error: "Hãy chọn một loại xe đang dùng." }); return; }
  const done = await db.transaction(async (tx) => {
    const row = await confirmClassification(tx, read.id, { vehicleTypeCode: type.code, source: "staff", userId: context.user.id, note: body.data.note });
    if (row?.anprEventId) await applyToOpenVisit(tx, row.anprEventId, type);
    return row;
  });
  if (!done) { res.status(409).json({ error: "Lần nhận diện này đã có người xác nhận.", code: "ALREADY_CONFIRMED" }); return; }
  res.json(ConfirmVehicleReadResponse.parse((await readRows(and(eq(vehicleClassificationResultsTable.id, read.id))))[0]));
});

/** The camera image, private: only people who may see the station's operations. */
router.get("/v1/operations/vehicle-reads/:readId/image", requirePermission("operations.read"), async (req, res): Promise<void> => {
  const params = ConfirmVehicleReadParams.safeParse(req.params), read = params.success ? await findRead(ctx(res), params.data.readId, "operations.read") : null;
  if (!read?.imagePath || !IMAGE_PATH.test(read.imagePath)) { missing(res, "ảnh"); return; }
  const stream = await siteDocumentStorage.read(read.imagePath).catch(() => null);
  if (!stream) { missing(res, "ảnh"); return; }
  res.set({ "Content-Type": "image/jpeg", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox" });
  await pipeline(stream, res);
});

export default router;
