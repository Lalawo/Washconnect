import { Router, type IRouter, type Response } from "express";
import { and, asc, desc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";
import {
  db,
  deviceEventsTable,
  devicesTable,
  kioskCreditsTable,
  locationBaysTable,
  locationsTable,
  machineSessionsTable,
  paymentWebhookEventsTable,
  washOrdersTable,
  washServicesTable,
  washVisitEventsTable,
  washVisitsTable,
} from "@workspace/db";
import { ActOnStationSessionBody, GetStationQueryParams, ResolveStationTransferBody, SettleStationCreditBody, UpdateStationBody } from "@workspace/api-zod";
import { hasBranchAccess, hasBranchPermission, requirePermission, type AccessContext } from "../lib/access-control";
import { withConnection } from "../lib/deviceConnection";
import { applyIncomingPayment, stationTransfers } from "../lib/kioskPayments";
import { closeCredit, mayRefundDirectly, paymentOfCredit, recordRefund, REFUND_ERRORS, REFUND_NEEDS_REQUEST } from "../lib/refunds";
import { syncSiteOperationServices } from "../lib/siteOperationServices";
import { bayQueueSettings, isKiosk, lockSessionById, readVehicleTypes, recallToFront, skipCalled, stationQueue } from "../lib/stationQueue";
import { finishSession } from "../lib/washSessionRunner";
import { bayWashModel } from "../lib/washWorkflow";
import { beginWashing, completeWash, EXIT_UNEXPECTED, kioskSettings, moveQueue, photoUrl, PHOTO_SLOTS, type StationPhotos } from "./deviceApi";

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
    db.select().from(devicesTable).where(eq(devicesTable.branchId, branchId)).orderBy(asc(devicesTable.id)).then((rows) => withConnection(db, rows)),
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
  const photos = kiosks.map((device) => kioskSettings(device).photos);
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
        machineLink: settings.machineLink,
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
    photos: Object.fromEntries(PHOTO_SLOTS.map((slot) => [slot, photos.find((item) => item[slot])?.[slot] ?? ""])) as StationPhotos,
    queue: await stationQueue(location.id),
    singles: await singleBaySessions(location.id),
    attention: await attention(location, branchId),
  };
}

const HOUR = 60 * 60 * 1000;
const publicPlate = (plate: string) => (plate.startsWith("KIOSK-") ? null : plate);

/** Washes of kiosks with their own bay: they skip the queue, but staff need the same buttons when a machine or car is stuck. */
async function singleBaySessions(locationId: string) {
  const rows = await db.select({ session: machineSessionsTable, visit: washVisitsTable, bay: locationBaysTable }).from(machineSessionsTable)
    .innerJoin(washVisitsTable, eq(washVisitsTable.id, machineSessionsTable.visitId))
    .innerJoin(locationBaysTable, eq(locationBaysTable.id, machineSessionsTable.bayId))
    .where(and(
      eq(machineSessionsTable.locationId, locationId),
      isNull(machineSessionsTable.kioskDeviceId),
      inArray(machineSessionsTable.status, ["paid", "washing"]),
      isNull(washVisitsTable.exitedAt),
    )).orderBy(asc(locationBaysTable.bayCode));
  return rows.map(({ session, visit, bay }) => ({
    sessionId: session.id,
    visitId: visit.id,
    code: `WC${visit.id}`,
    ticket: "",
    plateNumber: publicPlate(visit.plateNumber),
    vehicleType: visit.vehicleType,
    packageId: session.serviceCode,
    state: session.status === "washing" ? "washing" as const : "called" as const,
    position: null,
    etaMinutes: null,
    bayId: bay.id,
    bayCode: bay.bayCode,
    bayName: bay.bayName,
    kioskDeviceId: null,
    queuedAt: null,
    calledAt: session.paidAt?.toISOString() ?? null,
    startedAt: session.startedAt?.toISOString() ?? null,
  }));
}

async function attention(location: typeof locationsTable.$inferSelect, branchId: number) {
  const alerts = (type: string, age: number) => db.select({ id: deviceEventsTable.id, message: deviceEventsTable.message, at: deviceEventsTable.createdAt }).from(deviceEventsTable)
    .where(and(eq(deviceEventsTable.branchId, branchId), eq(deviceEventsTable.eventType, type), gte(deviceEventsTable.createdAt, new Date(Date.now() - age))))
    .orderBy(desc(deviceEventsTable.createdAt)).limit(20);
  const [cash, credits, transfers, exits, help] = await Promise.all([
    db.select({ visitId: washVisitsTable.id, plate: washVisitsTable.plateNumber, amount: washOrdersTable.totalAmount, at: machineSessionsTable.updatedAt }).from(machineSessionsTable)
      .innerJoin(washVisitsTable, eq(washVisitsTable.id, machineSessionsTable.visitId))
      .innerJoin(washOrdersTable, eq(washOrdersTable.visitId, washVisitsTable.id))
      .where(and(
        eq(machineSessionsTable.locationId, location.id), eq(machineSessionsTable.status, "pending_payment"),
        eq(washOrdersTable.paymentMethod, "cash"), eq(washOrdersTable.paymentStatus, "unpaid"), isNull(washVisitsTable.exitedAt),
      )).orderBy(asc(machineSessionsTable.updatedAt)).limit(50),
    db.select().from(kioskCreditsTable).where(and(eq(kioskCreditsTable.branchId, branchId), eq(kioskCreditsTable.status, "open"))).orderBy(asc(kioskCreditsTable.createdAt)).limit(100),
    db.select().from(paymentWebhookEventsTable).where(stationTransfers(location, branchId)).orderBy(desc(paymentWebhookEventsTable.createdAt)).limit(50),
    alerts(EXIT_UNEXPECTED, 12 * HOUR),
    alerts("kiosk.help_requested", HOUR / 2),
  ]);
  const view = (item: { id: number; message: string; at: Date }) => ({ ...item, at: item.at.toISOString() });
  return {
    cash: cash.map((item) => ({ visitId: item.visitId, visitCode: `WC${item.visitId}`, plateNumber: publicPlate(item.plate), amount: Math.round(Number(item.amount)), at: item.at.toISOString() })),
    credits: credits.map((item) => ({
      id: item.id,
      code: item.publicCode,
      visitId: item.visitId,
      visitCode: item.visitId ? `WC${item.visitId}` : null,
      plateNumber: item.plateNumber,
      customerPhone: item.customerPhone,
      amount: Math.round(Number(item.amount)),
      reason: item.reason,
      createdAt: item.createdAt.toISOString(),
    })),
    transfers: transfers.map((item) => ({ id: item.id, amount: Math.round(Number(item.amount)), content: item.content, receivedAt: (item.transferredAt ?? item.createdAt).toISOString() })),
    exits: exits.map(view),
    help: help.map(view),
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
  const photos = body.photos && Object.fromEntries(PHOTO_SLOTS.map((slot) => [slot, photoUrl(body.photos![slot])]));
  if (photos && PHOTO_SLOTS.some((slot) => body.photos![slot].trim() && !photos[slot])) {
    fail(res, 422, "PHOTO_INVALID", "Đường dẫn ảnh phải bắt đầu bằng https://.");
    return;
  }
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
        ...(input.machineLink === undefined ? {} : { machineLink: input.machineLink }),
        packageVehicleTypes: body.packageVehicleTypes,
        ...(photos ? { photos } : {}),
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

const isUuid = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value);

router.post("/v1/operations/station/credits/:creditId", requirePermission("operations.write"), async (req, res): Promise<void> => {
  const parsed = SettleStationCreditBody.safeParse(req.body);
  const creditId = req.params.creditId;
  if (!parsed.success || !isUuid(creditId) || parsed.data.note.trim().length < 3) {
    fail(res, 422, "INVALID_BODY", "Cần chọn cách xử lý và ghi chú từ 3 ký tự.");
    return;
  }
  const station = await findStation(res, parsed.data.locationId, "operations.write");
  if (!station) return;
  const { action, paidBackIn } = parsed.data;
  const note = parsed.data.note.trim();
  if (action === "refund" && !mayRefundDirectly(ctx(res))) {
    fail(res, 403, "REFUND_NEEDS_REQUEST", REFUND_NEEDS_REQUEST);
    return;
  }
  const actorId = ctx(res).user.id;
  const problem = await db.transaction(async (tx) => {
    // Branch lock first, the order refunds use.
    await tx.execute(sql`select pg_advisory_xact_lock(${station.branchId}, 0)`);
    const [credit] = await tx.select().from(kioskCreditsTable)
      .where(and(eq(kioskCreditsTable.id, creditId), eq(kioskCreditsTable.branchId, station.branchId))).for("update");
    if (!credit) return { status: 404, code: "NOT_FOUND", message: "Không tìm thấy khoản này tại trạm." };
    if (credit.status !== "open") return { status: 409, code: "ALREADY_SETTLED", message: "Khoản này đã được xử lý." };
    if (action === "refund") {
      const payment = await paymentOfCredit(tx, credit);
      if (!payment) return { status: 409, code: "PAYMENT_NOT_FOUND", message: "Không còn khoản thu nào đủ để hoàn. Hãy kiểm tra sổ giao dịch của lượt này." };
      const refund = await recordRefund(tx, {
        branchId: station.branchId, transactionId: payment.id, amount: Number(credit.amount), reason: note, idempotencyKey: `credit-${credit.id}`, actorId, paidBackIn,
      });
      if (refund.error) return { status: REFUND_ERRORS[refund.error].status, code: refund.error.toUpperCase(), message: REFUND_ERRORS[refund.error].message };
    }
    await closeCredit(tx, credit, action === "refund" ? "refunded" : "redeemed", actorId, note);
    if (credit.visitId) {
      await tx.insert(washVisitEventsTable).values({
        visitId: credit.visitId,
        eventType: `credit_${action}`,
        message: `${action === "refund" ? "Đã trả lại khách" : "Đã rửa bù cho khách, khoản"} ${Math.round(Number(credit.amount)).toLocaleString("vi-VN")} đ: ${note}`,
        actorId,
      });
    }
    return null;
  });
  if (problem) {
    fail(res, problem.status, problem.code, problem.message);
    return;
  }
  res.json(await stationView(station.location, station.branchId));
});

router.post("/v1/operations/station/transfers/:transferId", requirePermission("operations.write"), async (req, res): Promise<void> => {
  const parsed = ResolveStationTransferBody.safeParse(req.body);
  const transferId = req.params.transferId;
  const visitId = Number(/^(?:WC)?\s*(\d{1,9})$/i.exec(parsed.data?.visitCode?.trim() ?? "")?.[1] ?? 0);
  const note = parsed.data?.note?.trim() ?? "";
  if (!parsed.success || !isUuid(transferId) || (parsed.data.action === "assign" ? !visitId : note.length < 3)) {
    fail(res, 422, "INVALID_BODY", "Cần nhập mã lượt dạng WC123, hoặc ghi chú từ 3 ký tự khi bỏ qua khoản này.");
    return;
  }
  const station = await findStation(res, parsed.data.locationId, "operations.write");
  if (!station) return;
  const actorId = ctx(res).user.id;
  const problem = await db.transaction(async (tx) => {
    const [transfer] = await tx.select().from(paymentWebhookEventsTable)
      .where(and(eq(paymentWebhookEventsTable.id, transferId), stationTransfers(station.location, station.branchId))).for("update");
    if (!transfer) return { status: 409, code: "ALREADY_HANDLED", message: "Khoản chuyển này đã được xử lý hoặc không thuộc trạm." };
    if (parsed.data.action === "dismiss") {
      await tx.update(paymentWebhookEventsTable).set({ matchStatus: "ignored", branchId: station.branchId, note: `Nhân viên ${actorId} bỏ qua: ${note}` })
        .where(eq(paymentWebhookEventsTable.id, transfer.id));
      return null;
    }
    const [visit] = await tx.select({ id: washVisitsTable.id }).from(washVisitsTable)
      .where(and(eq(washVisitsTable.id, visitId), eq(washVisitsTable.branchId, station.branchId)));
    if (!visit) return { status: 404, code: "VISIT_NOT_FOUND", message: `Không có lượt WC${visitId} tại trạm này.` };
    // Same path as an automatic match, so a late or wrong amount becomes money owed instead of being lost.
    const outcome = await applyIncomingPayment(tx, {
      visitId,
      amount: Number(transfer.amount),
      method: "vietqr",
      confirmedBy: "staff",
      reference: `${transfer.provider}:${transfer.providerTransactionId}`,
      idempotencyKey: `bank:${transfer.provider}:${transfer.providerTransactionId}`,
      accountNumber: transfer.accountNumber,
      webhookEventId: transfer.id,
    });
    if (outcome.matchStatus === "unmatched" || outcome.matchStatus === "account_mismatch") return { status: 409, code: "NOT_ASSIGNABLE", message: outcome.note };
    await tx.update(paymentWebhookEventsTable).set({
      matchStatus: outcome.matchStatus, note: `Nhân viên ${actorId} gắn vào lượt. ${outcome.note}`, visitId, branchId: outcome.branchId, branchTransactionId: outcome.branchTransactionId,
    }).where(eq(paymentWebhookEventsTable.id, transfer.id));
    await tx.insert(washVisitEventsTable).values({ visitId, eventType: "staff_matched_transfer", message: `Nhân viên gắn khoản chuyển ${transfer.providerTransactionId} vào lượt.`, actorId });
    return null;
  });
  if (problem) {
    fail(res, problem.status, problem.code, problem.message);
    return;
  }
  await moveQueue(station.location.id);
  res.json(await stationView(station.location, station.branchId));
});

export default router;
