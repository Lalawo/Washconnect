import { Router, type IRouter, type Response } from "express";
import { and, asc, eq, isNull, or } from "drizzle-orm";
import {
  db,
  deviceEventsTable,
  devicesTable,
  locationBaysTable,
  locationsTable,
  machineSessionsTable,
  washServicesTable,
  washVisitEventsTable,
} from "@workspace/db";
import { ActOnStationSessionBody, GetStationQueryParams, UpdateStationBody } from "@workspace/api-zod";
import { hasBranchAccess, hasBranchPermission, requirePermission, type AccessContext } from "../lib/access-control";
import { syncSiteOperationServices } from "../lib/siteOperationServices";
import { bayQueueSettings, isKiosk, lockSessionById, readVehicleTypes, recallToFront, skipCalled, stationQueue } from "../lib/stationQueue";
import { finishSession } from "../lib/washSessionRunner";
import { bayWashModel } from "../lib/washWorkflow";
import { beginWashing, completeWash, kioskSettings, moveQueue } from "./deviceApi";

/**
 * One place for a station: how each kiosk sells, which bays share the queue, which package suits which vehicle,
 * and the live queue staff work with. Everything is stored on the existing devices and wash sessions.
 */
const router: IRouter = Router();
type Device = typeof devicesTable.$inferSelect;

const ctx = (res: Response) => res.locals.accessContext as AccessContext;
const record = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {});
function fail(res: Response, status: number, code: string, error: string) {
  res.status(status).json({ error, code });
}

async function findStation(res: Response, locationId: string, permission: string) {
  const context = ctx(res);
  const [location] = await db.select().from(locationsTable).where(eq(locationsTable.id, locationId)).limit(1);
  const branchId = location?.legacyBranchId ?? null;
  if (!location || (!context.isPlatformAdmin && (branchId === null || !hasBranchAccess(context, branchId)))) {
    fail(res, 404, "SITE_NOT_FOUND", "Không tìm thấy trạm.");
    return null;
  }
  if (branchId === null) {
    fail(res, 409, "NO_BRANCH", "Trạm chưa liên kết chi nhánh vận hành nên chưa gắn được thiết bị.");
    return null;
  }
  if (!context.isPlatformAdmin && !hasBranchPermission(context, branchId, permission)) {
    fail(res, 403, "PERMISSION_DENIED", "Bạn không có quyền thao tác tại trạm này.");
    return null;
  }
  return { location, branchId };
}

const deviceName = (device: Device) => [device.manufacturer, device.model].filter(Boolean).join(" ") || device.serialNumber || `${device.deviceType} #${device.id}`;

async function stationView(location: typeof locationsTable.$inferSelect, branchId: number) {
  const [devices, bays] = await Promise.all([
    db.select().from(devicesTable).where(eq(devicesTable.branchId, branchId)).orderBy(asc(devicesTable.id)),
    db.select().from(locationBaysTable).where(eq(locationBaysTable.locationId, location.id)).orderBy(asc(locationBaysTable.bayCode)),
  ]);
  await syncSiteOperationServices(branchId).catch(() => undefined);
  const services = await db.select().from(washServicesTable).where(and(
    or(isNull(washServicesTable.branchId), eq(washServicesTable.branchId, branchId)),
    eq(washServicesTable.isActive, true),
  )).orderBy(asc(washServicesTable.sortOrder), asc(washServicesTable.code));
  // A branch price replaces the platform one with the same code, as on the kiosk.
  const byCode = new Map(services.filter((item) => item.branchId === null).map((item) => [item.code, item]));
  for (const item of services) if (item.branchId !== null) byCode.set(item.code, item);
  const kiosks = devices.filter(isKiosk);
  const addOns = new Set(kiosks.flatMap((device) => Object.keys(kioskSettings(device).options)));
  const limits = kiosks.map((device) => kioskSettings(device).packageVehicleTypes);
  await moveQueue(location.id);
  return {
    locationId: location.id,
    branchId,
    name: location.locationName,
    kiosks: kiosks.map((device) => {
      const settings = kioskSettings(device);
      const bay = bays.find((item) => item.machineId === device.id);
      return {
        deviceId: device.id,
        name: deviceName(device),
        status: device.status,
        lastOnline: device.lastOnline?.toISOString() ?? null,
        mode: settings.shared ? "shared" as const : "single" as const,
        bayCode: bay?.bayCode ?? null,
        bayName: bay?.bayName ?? null,
        laneCode: settings.laneCode,
        washModel: settings.washModel === "SELF_WASH" || settings.washModel === "AUTOMATIC_WASH" ? settings.washModel : null,
        vehicleTypes: settings.vehicleTypes,
        ownerInfo: settings.ownerInfo,
        staffCash: settings.cash.staff,
      };
    }),
    bays: await Promise.all(bays.map(async (bay) => {
      const machine = devices.find((item) => item.id === bay.machineId);
      const kiosk = Boolean(machine && isKiosk(machine));
      const settings = machine && !kiosk ? bayQueueSettings(machine) : { sharedQueue: false, vehicleTypes: [] };
      return {
        id: bay.id,
        code: bay.bayCode,
        name: bay.bayName,
        status: bay.status,
        washModel: await bayWashModel(db, bay),
        machineId: machine?.id ?? null,
        machineName: machine ? deviceName(machine) : null,
        machineStatus: machine?.status ?? null,
        ownKiosk: kiosk,
        ...settings,
      };
    })),
    packages: [...byCode.values()].filter((item) => !addOns.has(item.code)).map((item) => {
      const limit = limits.map((value) => value[item.code]).find(Array.isArray);
      return {
        code: item.code,
        name: item.name,
        price: Math.round(Number(item.pricingRules[0]?.price ?? item.price)),
        pricedVehicleTypes: readVehicleTypes(item.pricingRules.length ? item.pricingRules.map((rule) => rule.vehicleType) : item.vehicleTypes),
        vehicleTypes: limit ? readVehicleTypes(limit) : null,
      };
    }),
    queue: await stationQueue(location.id),
  };
}

router.get("/v1/operations/station", requirePermission("operations.read"), async (req, res): Promise<void> => {
  const parsed = GetStationQueryParams.safeParse(req.query);
  if (!parsed.success) {
    fail(res, 400, "INVALID_QUERY", parsed.error.message);
    return;
  }
  const station = await findStation(res, parsed.data.locationId, "operations.read");
  if (station) res.json(await stationView(station.location, station.branchId));
});

router.put("/v1/operations/station", requirePermission("devices.manage"), async (req, res): Promise<void> => {
  const query = GetStationQueryParams.safeParse(req.query);
  const parsed = UpdateStationBody.safeParse(req.body);
  if (!query.success || !parsed.success) {
    fail(res, 400, "INVALID_BODY", (query.error ?? parsed.error)!.message);
    return;
  }
  const station = await findStation(res, query.data.locationId, "devices.manage");
  if (!station) return;
  const body = parsed.data;
  const problem = await db.transaction(async (tx) => {
    const devices = await tx.select().from(devicesTable).where(eq(devicesTable.branchId, station.branchId)).orderBy(asc(devicesTable.id)).for("update");
    const bays = await tx.select().from(locationBaysTable).where(eq(locationBaysTable.locationId, station.location.id));
    const next = new Map<number, Record<string, unknown>>();
    for (const input of body.kiosks) {
      const device = devices.find((item) => item.id === input.deviceId);
      if (!device || !isKiosk(device)) return "Có kiosk không thuộc trạm này. Hãy tải lại trang.";
      if (!input.vehicleTypes.length) return `${deviceName(device)}: cần chọn ít nhất một loại xe.`;
      const configuration = record(device.configuration);
      const kiosk = record(configuration.kiosk);
      next.set(device.id, { ...configuration, kiosk: {
        ...kiosk,
        mode: input.mode,
        vehicleTypes: input.vehicleTypes,
        laneCode: input.laneCode.trim(),
        washModel: input.washModel ?? undefined,
        ownerInfo: input.ownerInfo,
        cash: { ...record(kiosk.cash), staff: input.staffCash },
        packageVehicleTypes: body.packageVehicleTypes,
      } });
    }
    for (const input of body.bays) {
      const bay = bays.find((item) => item.id === input.id);
      if (!bay) return "Có khoang không thuộc trạm này. Hãy tải lại trang.";
      const machine = devices.find((item) => item.id === bay.machineId);
      if (!machine || isKiosk(machine)) {
        if (!input.sharedQueue) continue;
        return `${bay.bayName}: khoang nhận xe từ hàng chờ chung phải gắn máy rửa riêng, không dùng thiết bị kiosk.`;
      }
      const configuration = record(machine.configuration);
      next.set(machine.id, { ...configuration, bay: { ...record(configuration.bay), sharedQueue: input.sharedQueue, vehicleTypes: input.vehicleTypes } });
    }
    for (const [id, configuration] of next) {
      const device = devices.find((item) => item.id === id)!;
      if (JSON.stringify(device.configuration) === JSON.stringify(configuration)) continue;
      await tx.update(devicesTable).set({ configuration, updatedAt: new Date() }).where(eq(devicesTable.id, id));
      await tx.insert(deviceEventsTable).values({
        deviceId: id,
        branchId: station.branchId,
        eventType: "configuration_updated",
        severity: "info",
        message: "Cấu hình trạm W-station đã được cập nhật.",
        details: { actorId: ctx(res).user.id },
        source: "system",
      });
    }
    return null;
  });
  if (problem) {
    fail(res, 422, "STATION_INVALID", problem);
    return;
  }
  res.json(await stationView(station.location, station.branchId));
});

const ACTION_NOTES: Record<string, string> = {
  start: "Nhân viên xác nhận xe đã vào khoang.",
  complete: "Nhân viên xác nhận đã rửa xong và xe đã ra.",
  fault: "Nhân viên báo máy lỗi trong lượt rửa.",
};

router.post("/v1/operations/station/sessions/:sessionId", requirePermission("operations.write"), async (req, res): Promise<void> => {
  const parsed = ActOnStationSessionBody.safeParse(req.body);
  const sessionId = String(req.params.sessionId);
  if (!parsed.success || !/^[0-9a-f-]{36}$/i.test(sessionId)) {
    fail(res, 400, "INVALID_BODY", "Thao tác không hợp lệ.");
    return;
  }
  const [target] = await db.select({ locationId: machineSessionsTable.locationId }).from(machineSessionsTable).where(eq(machineSessionsTable.id, sessionId)).limit(1);
  if (!target) {
    fail(res, 404, "NOT_FOUND", "Không tìm thấy lượt rửa.");
    return;
  }
  const station = await findStation(res, target.locationId, "operations.write");
  if (!station) return;
  const { action } = parsed.data;
  const actorId = ctx(res).user.id;
  await moveQueue(target.locationId);
  const done = await db.transaction(async (tx) => {
    const locked = await lockSessionById(tx, sessionId);
    if (!locked) return false;
    const { session, visit } = locked;
    const called = session.status === "paid" && session.bayId !== null;
    const now = new Date();
    if (action === "start" && called) await beginWashing(tx, locked, now, {}, null);
    else if (action === "complete" && (called || session.status === "washing")) await completeWash(tx, locked, now);
    else if (action === "fault" && (called || session.status === "washing")) await finishSession(tx, locked, "faulted", { at: now, errorCode: "STAFF_REPORTED", message: "Nhân viên báo máy lỗi" });
    else if (action === "skip" && called && session.kioskDeviceId) await skipCalled(tx, session, actorId);
    else if (action === "recall" && session.status === "queued") await recallToFront(tx, session, actorId);
    else return false;
    if (ACTION_NOTES[action]) await tx.insert(washVisitEventsTable).values({ visitId: visit.id, eventType: `staff_${action}`, message: ACTION_NOTES[action], actorId });
    return true;
  });
  if (!done) {
    fail(res, 409, "INVALID_TRANSITION", "Lượt này vừa đổi trạng thái. Hãy xem lại hàng chờ.");
    return;
  }
  await moveQueue(target.locationId);
  res.json(await stationQueue(target.locationId));
});

export default router;
