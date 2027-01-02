import { siteCanOperate } from "../lib/siteLaunchApproval";
import { syncSiteOperationServices } from "../lib/siteOperationServices";
import { bankLabel, readBankQr, transferContentForVisit, vietQrImageUrl } from "../lib/bankQr";
import { Router, type IRouter, type Response } from "express";
import {
  ApplyOperationVisitActionBody,
  ApplyOperationVisitActionParams,
  ConfirmOperationOrderBody,
  ConfirmOperationOrderParams,
  CreateOperationVisitBody,
  GetOperationVisitWorkflowParams,
  GetOperationVisitWorkflowResponse,
  GetOperationLocationContextQueryParams,
  GetOperationLocationContextResponse,
  ListOperationVisitsQueryParams,
  ListOperationVisitsResponse,
  ListOperationVisitsResponseItem,
  QuoteVisitDiscountBody,
  QuoteVisitDiscountParams,
  QuoteVisitDiscountResponse,
  UpdateOperationVisitBody,
  UpdateOperationVisitParams,
} from "@workspace/api-zod";
import {
  branchesTable,
  db,
  districtsTable,
  locationBaysTable,
  locationLanesTable,
  locationOperatingHoursTable,
  locationWashModelsTable,
  locationZonesTable,
  locationsTable,
  machineSessionsTable,
  provincesTable,
  wardsTable,
  washModelsTable,
  branchTransactionsTable,
  customerPackageEntitlementsTable,
  dailySettlementsTable,
  washOrdersTable,
  membershipsTable,
  washBoxesTable,
  washServicesTable,
  washSessionsTable,
  usersTable,
  washVisitEventsTable,
  washVisitStatusHistoriesTable,
  washVisitsTable,
  visitExitValidationsTable,
  visitHandoversTable,
  visitQualityChecksTable,
  visitReworksTable,
  operationShiftsTable,
  transactionsTable,
  vehicleCustomerLinksTable,
  vehiclePlateHistoryTable,
  vehiclesTable,
  type WashServicePricingRule,
  type WashOrderServiceSnapshot,
  type QualityChecklistItem,
} from "@workspace/db";
import { and, asc, desc, eq, gte, inArray, isNull, lte, max, or, sql } from "drizzle-orm";
import { membershipEligibilityError } from "../lib/membership-eligibility";
import { findBranchCustomerAtBranch } from "../lib/branch-customers";
import { consumeReservedPackageUse, releaseReservedPackageUse, reservePackageUse } from "../lib/customer-packages";
import { hasBranchAccess, hasBranchPermission, requirePermission, type AccessContext } from "../lib/access-control";
import { findDiscount, PROMOTION_ERRORS, recordRedemption, type PromotionError } from "../lib/promotions";
import { expireStaleSessions } from "./deviceApi";

import { activeVehicleType, pricingRuleFor, vehicleTypesByCode } from "../lib/vehicleRecognition";

const router: IRouter = Router();
const operationEventClients = new Map<number, Set<Response>>();

function removeOperationEventClient(
  branchId: number,
  client: Response,
): void {
  const clients = operationEventClients.get(branchId);
  if (!clients) return;
  clients.delete(client);
  if (clients.size === 0) operationEventClients.delete(branchId);
}

function publishOperationVisitChange(branchId: number, visitId: number): void {
  const clients = operationEventClients.get(branchId);
  if (!clients) return;

  const message = `event: visit-change\ndata: ${JSON.stringify({ visitId })}\n\n`;
  for (const client of clients) {
    if (client.destroyed || client.writableEnded) {
      removeOperationEventClient(branchId, client);
      continue;
    }
    try {
      client.write(message);
    } catch {
      removeOperationEventClient(branchId, client);
    }
  }
}

type VehicleType = "motorcycle" | "car" | "commercial";
type WashMode = "manual" | "self" | "automatic";
type PaymentMethod = "cash" | "qr" | "wallet" | "package" | "corporate";
type VisitAction =
  | "start_wash"
  | "finish_wash"
  | "quality_pass"
  | "quality_fail"
  | "handover"
  | "mark_paid"
  | "rework"
  | "exit";

function normalizePlate(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, " ");
}

function plateKey(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function isUniqueViolation(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== "object" || depth > 5) return false;
  const candidate = error as { code?: unknown; cause?: unknown };
  return candidate.code === "23505" || isUniqueViolation(candidate.cause, depth + 1);
}

function isPaymentCleared(paymentStatus: string): boolean {
  return ["paid", "partially_refunded", "package_covered", "corporate_credit"].includes(paymentStatus);
}

function currentActorId(res: Response): string | null {
  const actor = res.locals.appUser as { id?: string | number } | undefined;
  return actor?.id === undefined || actor.id === null ? null : String(actor.id);
}

function currentBusinessDate(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function servicePricingRules(
  service: typeof washServicesTable.$inferSelect,
): WashServicePricingRule[] {
  return service.pricingRules.length
    ? service.pricingRules
    : service.vehicleTypes.flatMap((vehicleType) =>
        service.modes.map((mode) => ({
          vehicleType: vehicleType as WashServicePricingRule["vehicleType"],
          mode: mode as WashServicePricingRule["mode"],
          price: Number(service.price),
        })),
      );
}

export async function getOperationVisitView(id: number) {
  const [row] = await db
    .select({ visit: washVisitsTable, order: washOrdersTable, sessionId: machineSessionsTable.id })
    .from(washVisitsTable)
    .leftJoin(washOrdersTable, eq(washOrdersTable.visitId, washVisitsTable.id))
    .leftJoin(machineSessionsTable, eq(machineSessionsTable.visitId, washVisitsTable.id))
    .where(eq(washVisitsTable.id, id))
    .limit(1);
  if (!row) return null;

  const events = await db
    .select()
    .from(washVisitEventsTable)
    .where(eq(washVisitEventsTable.visitId, id))
    .orderBy(desc(washVisitEventsTable.createdAt));

  return ListOperationVisitsResponseItem.parse({
    id: row.visit.id,
    kiosk: row.sessionId !== null,
    publicId: row.visit.publicId,
    branchId: row.visit.branchId,
    locationId: row.visit.locationId,
    anprEventId: row.visit.anprEventId,
    plate: row.visit.plateNumber,
    detectedPlate: row.visit.detectedPlate,
    confidence: row.visit.confidence,
    lane: row.visit.lane,
    type: row.visit.vehicleType,
    vehicleTypeCode: row.visit.vehicleTypeCode,
    customer: row.visit.customerName,
    customerKind: row.visit.customerKind,
    customerId: row.visit.customerId,
    vehicleId: row.visit.vehicleId,
    mode: row.visit.washMode,
    status: row.visit.status,
    services: row.order?.services ?? [],
    paymentMethod: row.order?.paymentMethod ?? "cash",
    paymentStatus: row.order?.paymentStatus ?? "unpaid",
    paid: row.order ? isPaymentCleared(row.order.paymentStatus) : false,
    orderConfirmed: !!row.order,
    packageHeld: row.order?.packageHeld ?? false,
    customerPackageId: row.order?.customerPackageId ?? null,
    handoverConfirmed: row.visit.handoverConfirmed,
    reworkCount: row.visit.reworkCount,
    notes: events.map(
      (event) =>
        `${event.createdAt.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })} · ${event.message}`,
    ),
    totalAmount: row.order ? Number(row.order.totalAmount) : 0,
    discountAmount: row.order ? Number(row.order.discountAmount) : 0,
    arrivedAt: row.visit.arrivedAt.toISOString(),
    exitedAt: row.visit.exitedAt?.toISOString() ?? null,
  });
}

router.get("/operations/events", (req, res): void => {
  const branchId = Number(req.query.branchId);
  if (!Number.isSafeInteger(branchId) || branchId <= 0) {
    res.status(400).json({ error: "Cần chọn cơ sở hợp lệ." });
    return;
  }

  res.status(200);
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  res.write("retry: 3000\n: connected\n\n");

  const clients = operationEventClients.get(branchId) ?? new Set();
  clients.add(res);
  operationEventClients.set(branchId, clients);

  const heartbeat = setInterval(() => {
    if (!res.destroyed && !res.writableEnded) res.write(": keep-alive\n\n");
  }, 25000);
  heartbeat.unref();

  res.on("close", () => {
    clearInterval(heartbeat);
    removeOperationEventClient(branchId, res);
  });
});

router.get("/operations/location-context", async (req, res): Promise<void> => {
  const parsed = GetOperationLocationContextQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { branchId } = parsed.data;
  const [branch] = await db.select({ id: branchesTable.id })
    .from(branchesTable)
    .where(eq(branchesTable.id, branchId))
    .limit(1);
  if (!branch) {
    res.status(404).json({ error: "Branch not found." });
    return;
  }

  const [location] = await db
    .select({
      id: locationsTable.id,
      locationCode: locationsTable.locationCode,
      locationName: locationsTable.locationName,
      address: locationsTable.address,
      status: locationsTable.status,
      provinceName: provincesTable.provinceName,
      districtName: districtsTable.districtName,
      wardName: wardsTable.wardName,
    })
    .from(locationsTable)
    .leftJoin(provincesTable, eq(locationsTable.provinceId, provincesTable.id))
    .leftJoin(districtsTable, eq(locationsTable.districtId, districtsTable.id))
    .leftJoin(wardsTable, eq(locationsTable.wardId, wardsTable.id))
    .where(eq(locationsTable.legacyBranchId, branchId))
    .limit(1);

  const base = {
    branchId,
    linked: Boolean(location),
    location: location ?? null,
    washModels: [] as Array<{
      modelCode: string;
      modelName: string;
      effectiveFrom: string;
      effectiveTo: string | null;
    }>,
    operatingHours: [] as Array<{
      dayOfWeek: number;
      opensAt: string | null;
      closesAt: string | null;
      isClosed: boolean;
    }>,
    zones: [] as Array<{ zoneCode: string; zoneName: string; zoneType: string }>,
    lanes: [] as Array<{
      laneCode: string;
      laneName: string;
      direction: "entry" | "exit" | "both";
      status: string;
    }>,
    bays: [] as Array<{
      bayCode: string;
      bayName: string;
      bayType: string;
      zoneCode: string;
      zoneName: string;
      washModelName: string | null;
      machineConfigured: boolean;
      status: string;
    }>,
  };
  if (!location) {
    res.json(GetOperationLocationContextResponse.parse(base));
    return;
  }

  const now = new Date();
  const localDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Ho_Chi_Minh",
    weekday: "short",
  }).format(now);
  const dayOfWeek = ({ Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 } as const)[
    weekday as "Sun" | "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat"
  ];

  const [washModels, hours, zones, lanes, bays] = await Promise.all([
    db.select({
      modelCode: washModelsTable.modelCode,
      modelName: washModelsTable.modelName,
      effectiveFrom: locationWashModelsTable.effectiveFrom,
      effectiveTo: locationWashModelsTable.effectiveTo,
    })
      .from(locationWashModelsTable)
      .innerJoin(washModelsTable, eq(locationWashModelsTable.washModelId, washModelsTable.id))
      .where(and(
        eq(locationWashModelsTable.locationId, location.id),
        eq(locationWashModelsTable.enabled, true),
        eq(locationWashModelsTable.status, "active"),
        eq(washModelsTable.status, "active"),
        lte(locationWashModelsTable.effectiveFrom, localDate),
        or(isNull(locationWashModelsTable.effectiveTo), gte(locationWashModelsTable.effectiveTo, localDate)),
      ))
      .orderBy(asc(washModelsTable.modelName)),
    db.select({
      dayOfWeek: locationOperatingHoursTable.dayOfWeek,
      opensAt: locationOperatingHoursTable.opensAt,
      closesAt: locationOperatingHoursTable.closesAt,
      isClosed: locationOperatingHoursTable.isClosed,
    })
      .from(locationOperatingHoursTable)
      .where(and(
        eq(locationOperatingHoursTable.locationId, location.id),
        eq(locationOperatingHoursTable.dayOfWeek, dayOfWeek),
        eq(locationOperatingHoursTable.status, "active"),
        lte(locationOperatingHoursTable.effectiveFrom, localDate),
        or(isNull(locationOperatingHoursTable.effectiveTo), gte(locationOperatingHoursTable.effectiveTo, localDate)),
      ))
      .orderBy(desc(locationOperatingHoursTable.effectiveFrom))
      .limit(1),
    db.select({
      zoneCode: locationZonesTable.zoneCode,
      zoneName: locationZonesTable.zoneName,
      zoneType: locationZonesTable.zoneType,
    })
      .from(locationZonesTable)
      .where(and(
        eq(locationZonesTable.locationId, location.id),
        eq(locationZonesTable.status, "active"),
      ))
      .orderBy(asc(locationZonesTable.zoneCode)),
    db.select({
      laneCode: locationLanesTable.laneCode,
      laneName: locationLanesTable.laneName,
      direction: locationLanesTable.direction,
      status: locationLanesTable.status,
    })
      .from(locationLanesTable)
      .where(and(
        eq(locationLanesTable.locationId, location.id),
        inArray(locationLanesTable.status, ["active", "maintenance"]),
      ))
      .orderBy(asc(locationLanesTable.laneCode)),
    db.select({
      bayCode: locationBaysTable.bayCode,
      bayName: locationBaysTable.bayName,
      bayType: locationBaysTable.bayType,
      zoneCode: locationZonesTable.zoneCode,
      zoneName: locationZonesTable.zoneName,
      washModelName: washModelsTable.modelName,
      machineId: locationBaysTable.machineId,
      status: locationBaysTable.status,
    })
      .from(locationBaysTable)
      .innerJoin(locationZonesTable, eq(locationBaysTable.zoneId, locationZonesTable.id))
      .leftJoin(washModelsTable, eq(locationBaysTable.washModelId, washModelsTable.id))
      .where(and(
        eq(locationBaysTable.locationId, location.id),
        inArray(locationBaysTable.status, ["active", "maintenance"]),
        eq(locationZonesTable.status, "active"),
      ))
      .orderBy(asc(locationZonesTable.zoneCode), asc(locationBaysTable.bayCode)),
  ]);
  res.json(GetOperationLocationContextResponse.parse({
    ...base,
    washModels,
    vehicleTypes: await vehicleTypesByCode(db, (await db.select({ rules: washServicesTable.pricingRules }).from(washServicesTable)
      .where(and(eq(washServicesTable.branchId, base.branchId), eq(washServicesTable.isActive, true)))).flatMap((row) => row.rules.flatMap((rule) => rule.vehicleTypeCode ?? []))),
    operatingHours: hours,
    zones,
    lanes,
    bays: bays.map(({ machineId, ...bay }) => ({
      ...bay,
      machineConfigured: machineId !== null,
    })),
  }));
});

router.get("/operations/visits", async (req, res): Promise<void> => {
  const parsed = ListOperationVisitsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const rows = await db
    .select({ visit: washVisitsTable, order: washOrdersTable, sessionId: machineSessionsTable.id })
    .from(washVisitsTable)
    .leftJoin(washOrdersTable, eq(washOrdersTable.visitId, washVisitsTable.id))
    .leftJoin(machineSessionsTable, eq(machineSessionsTable.visitId, washVisitsTable.id))
    .where(eq(washVisitsTable.branchId, parsed.data.branchId))
    .orderBy(desc(washVisitsTable.arrivedAt))
    .limit(500);
  const visitIds = rows.map((row) => row.visit.id);
  const events = visitIds.length
    ? await db
        .select()
        .from(washVisitEventsTable)
        .where(inArray(washVisitEventsTable.visitId, visitIds))
        .orderBy(desc(washVisitEventsTable.createdAt))
    : [];
  const eventsByVisit = new Map<number, typeof events>();
  for (const event of events) {
    const visitEvents = eventsByVisit.get(event.visitId) ?? [];
    visitEvents.push(event);
    eventsByVisit.set(event.visitId, visitEvents);
  }

  const response = ListOperationVisitsResponse.parse(
    rows.map(({ visit, order, sessionId }) => ({
      id: visit.id,
      kiosk: sessionId !== null,
      publicId: visit.publicId,
      branchId: visit.branchId,
      locationId: visit.locationId,
      anprEventId: visit.anprEventId,
      plate: visit.plateNumber,
      detectedPlate: visit.detectedPlate,
      confidence: visit.confidence,
      lane: visit.lane,
      type: visit.vehicleType,
      vehicleTypeCode: visit.vehicleTypeCode,
      customer: visit.customerName,
      customerKind: visit.customerKind,
      customerId: visit.customerId,
      vehicleId: visit.vehicleId,
      mode: visit.washMode,
      status: visit.status,
      services: order?.services ?? [],
      paymentMethod: order?.paymentMethod ?? "cash",
      paymentStatus: order?.paymentStatus ?? "unpaid",
      paid: order ? isPaymentCleared(order.paymentStatus) : false,
      orderConfirmed: !!order,
      packageHeld: order?.packageHeld ?? false,
      customerPackageId: order?.customerPackageId ?? null,
      handoverConfirmed: visit.handoverConfirmed,
      reworkCount: visit.reworkCount,
      notes: (eventsByVisit.get(visit.id) ?? []).map(
        (event) =>
          `${event.createdAt.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })} · ${event.message}`,
      ),
      totalAmount: order ? Number(order.totalAmount) : 0,
      discountAmount: order ? Number(order.discountAmount) : 0,
      arrivedAt: visit.arrivedAt.toISOString(),
      exitedAt: visit.exitedAt?.toISOString() ?? null,
    })),
  );
  res.json(response);
});

router.post("/operations/visits", async (req, res): Promise<void> => {
  const parsed = CreateOperationVisitBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [branch] = await db
    .select({ id: branchesTable.id })
    .from(branchesTable)
    .where(eq(branchesTable.id, parsed.data.branchId))
    .limit(1);
  if (!branch) {
    res.status(404).json({ error: "Không tìm thấy cơ sở." });
    return;
  }
  const [location] = await db
    .select({ id: locationsTable.id })
    .from(locationsTable)
    .where(eq(locationsTable.legacyBranchId, parsed.data.branchId))
    .limit(1);
  if (!location || !await siteCanOperate(location.id)) {
    res.status(409).json({ error: "Trạm chưa hoạt động hoặc chưa có phê duyệt khai trương hợp lệ.", code: "SITE_LAUNCH_NOT_APPROVED" });
    return;
  }
  if (parsed.data.vehicleTypeCode && (await activeVehicleType(db, parsed.data.vehicleTypeCode))?.vehicleClass !== parsed.data.type) {
    res.status(400).json({ error: "Loại xe chi tiết không khớp nhóm xe đã chọn." });
    return;
  }
  let customerId: number | null = null;
  let customerName = parsed.data.customer;
  if (parsed.data.customerKind === "customer") {
    if (parsed.data.customerId === undefined) {
      res.status(400).json({ error: "Chọn hồ sơ khách hàng trước khi tạo lượt xe." });
      return;
    }
    const customer = await findBranchCustomerAtBranch(
      parsed.data.branchId,
      parsed.data.customerId,
    );
    if (!customer) {
      res.status(404).json({ error: "Không tìm thấy hồ sơ tại chi nhánh này." });
      return;
    }
    customerId = customer.id;
    customerName = customer.name;
  } else if (parsed.data.customerId !== undefined) {
    res.status(400).json({ error: "Khách vãng lai không thể gắn hồ sơ khách hàng." });
    return;
  }

  const plate = normalizePlate(parsed.data.plate);
  const normalizedPlate = plateKey(plate);
  const publicId = `WV-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  try {
    await db.transaction((tx) => expireStaleSessions(tx, location.id));
    const visit = await db.transaction(async (tx) => {
      let vehicleId: number | null = null;
      if (customerId) {
        const plateMatches = await tx
          .select({ vehicleId: vehiclePlateHistoryTable.vehicleId })
          .from(vehiclePlateHistoryTable)
          .innerJoin(vehiclesTable, eq(vehiclePlateHistoryTable.vehicleId, vehiclesTable.id))
          .leftJoin(vehicleCustomerLinksTable, and(
            eq(vehicleCustomerLinksTable.vehicleId, vehiclesTable.id),
            eq(vehicleCustomerLinksTable.status, "active"),
          ))
          .where(and(
            eq(vehiclePlateHistoryTable.normalizedPlate, normalizedPlate),
            isNull(vehiclePlateHistoryTable.effectiveTo),
            isNull(vehiclesTable.mergedIntoVehicleId),
            or(
              eq(vehiclesTable.customerId, customerId),
              and(
                eq(vehicleCustomerLinksTable.customerId, customerId),
                eq(vehicleCustomerLinksTable.status, "active"),
              ),
            ),
          ));
        const uniqueVehicleIds = [...new Set(plateMatches.map(({ vehicleId }) => vehicleId))];
        if (uniqueVehicleIds.length === 1) vehicleId = uniqueVehicleIds[0]!;
      }
      const [created] = await tx
        .insert(washVisitsTable)
        .values({
          publicId,
          branchId: parsed.data.branchId,
          locationId: location?.id ?? null,
          plateNumber: plate,
          detectedPlate: plate,
          confidence: parsed.data.confidence,
          lane: parsed.data.lane,
          vehicleType: parsed.data.type,
          vehicleTypeCode: parsed.data.vehicleTypeCode ?? null,
          customerName,
          customerKind: parsed.data.customerKind,
          customerId,
          vehicleId,
          washMode: parsed.data.mode,
          status: "waiting",
        })
        .returning();
      await tx.insert(washVisitEventsTable).values({
        visitId: created.id,
        eventType: "arrival",
        message: "Lượt xe vào được ghi nhận.",
        actorId: currentActorId(res),
      });
      if (created.locationId) {
        await tx.insert(washVisitStatusHistoriesTable).values({
          visitId: created.id,
          locationId: created.locationId,
          previousStatus: null,
          nextStatus: "waiting",
          action: "manual_arrival",
          reason: "",
          actorId: currentActorId(res),
        });
      }
      return created;
    });
    const response = await getOperationVisitView(visit.id);
    if (!response) {
      res.status(500).json({ error: "Không thể đọc lại lượt xe vừa tạo." });
      return;
    }
    publishOperationVisitChange(response.branchId, response.id);
    res.status(201).json(response);
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Biển số này đã có lượt đang mở tại hệ thống." });
      return;
    }
    throw error;
  }
});

router.patch("/operations/visits/:id", async (req, res): Promise<void> => {
  const params = UpdateOperationVisitParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const parsed = UpdateOperationVisitBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (Object.keys(parsed.data).length === 0) {
    res.status(400).json({ error: "Cần có ít nhất một trường để cập nhật." });
    return;
  }

  try {
    const updatedId = await db.transaction(async (tx) => {
      const [visit] = await tx
        .select()
        .from(washVisitsTable)
        .where(eq(washVisitsTable.id, params.data.id))
        .for("update");
      if (!visit) return { error: "not_found" as const };
      const [existingOrder] = await tx
        .select({ id: washOrdersTable.id })
        .from(washOrdersTable)
        .where(eq(washOrdersTable.visitId, visit.id))
        .limit(1);
      if (existingOrder) return { error: "locked" as const };

      const getLinkedCustomer = async (customerId: number) => {
        return findBranchCustomerAtBranch(visit.branchId, customerId);
      };

      const patch: Partial<typeof washVisitsTable.$inferInsert> = { updatedAt: new Date() };
      if (parsed.data.plate !== undefined) patch.plateNumber = normalizePlate(parsed.data.plate);
      if (parsed.data.confidence !== undefined) patch.confidence = parsed.data.confidence;
      if (parsed.data.lane !== undefined) patch.lane = parsed.data.lane;
      if (parsed.data.type !== undefined && parsed.data.type !== visit.vehicleType) Object.assign(patch, { vehicleType: parsed.data.type, vehicleTypeCode: null });
      if (parsed.data.customerId !== undefined) {
        if (parsed.data.customerId === null) {
          patch.customerId = null;
          if (parsed.data.customerKind === "customer") {
            if (visit.customerId) return { error: "customer_required" as const };
            patch.customerKind = "customer";
            patch.customerName = parsed.data.customer?.trim() || visit.customerName;
          } else {
            patch.customerKind = "walkin";
            patch.customerName = parsed.data.customer?.trim() || "Khách vãng lai";
          }
        } else {
          if (parsed.data.customerKind === "walkin") {
            return { error: "customer_kind_mismatch" as const };
          }
          const customer = await getLinkedCustomer(parsed.data.customerId);
          if (!customer) return { error: "customer_not_in_branch" as const };
          patch.customerId = customer.id;
          patch.customerKind = "customer";
          patch.customerName = customer.name;
        }
      } else if (parsed.data.customerKind === "walkin") {
        patch.customerId = null;
        patch.customerKind = "walkin";
        patch.customerName = parsed.data.customer?.trim() || "Khách vãng lai";
      } else if (parsed.data.customerKind === "customer") {
        if (!visit.customerId) return { error: "customer_required" as const };
        const customer = await getLinkedCustomer(visit.customerId);
        if (!customer) return { error: "customer_not_in_branch" as const };
        patch.customerId = customer.id;
        patch.customerKind = "customer";
        patch.customerName = customer.name;
      } else if (parsed.data.customer !== undefined) {
        if (visit.customerId) {
          const customer = await getLinkedCustomer(visit.customerId);
          if (!customer) return { error: "customer_not_in_branch" as const };
          patch.customerName = customer.name;
        } else {
          patch.customerName = parsed.data.customer;
        }
      }
      if (parsed.data.mode !== undefined) patch.washMode = parsed.data.mode;
      if (patch.customerId !== undefined || parsed.data.plate !== undefined) {
        const linkedCustomerId =
          patch.customerId !== undefined ? patch.customerId : visit.customerId;
        if (!linkedCustomerId) {
          patch.vehicleId = null;
        } else {
          const updatedPlate = normalizePlate(parsed.data.plate ?? visit.plateNumber);
          const plateMatches = await tx
            .select({ vehicleId: vehiclePlateHistoryTable.vehicleId })
            .from(vehiclePlateHistoryTable)
            .innerJoin(vehiclesTable, eq(vehiclePlateHistoryTable.vehicleId, vehiclesTable.id))
            .leftJoin(vehicleCustomerLinksTable, and(
              eq(vehicleCustomerLinksTable.vehicleId, vehiclesTable.id),
              eq(vehicleCustomerLinksTable.status, "active"),
            ))
            .where(and(
              eq(vehiclePlateHistoryTable.normalizedPlate, plateKey(updatedPlate)),
              isNull(vehiclePlateHistoryTable.effectiveTo),
              isNull(vehiclesTable.mergedIntoVehicleId),
              or(
                eq(vehiclesTable.customerId, linkedCustomerId),
                and(
                  eq(vehicleCustomerLinksTable.customerId, linkedCustomerId),
                  eq(vehicleCustomerLinksTable.status, "active"),
                ),
              ),
            ));
          const uniqueVehicleIds = [...new Set(plateMatches.map(({ vehicleId }) => vehicleId))];
          patch.vehicleId = uniqueVehicleIds.length === 1 ? uniqueVehicleIds[0]! : null;
        }
      }
      await tx.update(washVisitsTable).set(patch).where(eq(washVisitsTable.id, visit.id));
      await tx.insert(washVisitEventsTable).values({
        visitId: visit.id,
        eventType: "details_updated",
        message: "Thông tin tiếp nhận xe được cập nhật.",
        actorId: currentActorId(res),
      });
      return { id: visit.id };
    });

    if ("error" in updatedId) {
      const statusCode =
        updatedId.error === "not_found" || updatedId.error === "customer_not_in_branch"
          ? 404
          : updatedId.error === "locked"
            ? 409
            : 400;
      const message =
        updatedId.error === "not_found"
          ? "Không tìm thấy lượt xe."
          : updatedId.error === "locked"
            ? "Đơn đã xác nhận, không thể sửa thông tin tiếp nhận."
            : updatedId.error === "customer_not_in_branch"
              ? "Không tìm thấy hồ sơ tại chi nhánh này."
              : updatedId.error === "customer_required"
                ? "Chọn hồ sơ khách hàng trước khi gắn khách vào lượt xe."
                : "Loại khách và hồ sơ được chọn không khớp.";
      res.status(statusCode).json({ error: message });
      return;
    }
    const response = await getOperationVisitView(updatedId.id);
    if (response) publishOperationVisitChange(response.branchId, response.id);
    res.json(response);
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Biển số này đã có lượt đang mở tại hệ thống." });
      return;
    }
    throw error;
  }
});

/** Listed prices of the chosen services for this vehicle, or null when one of them is not sold for it at the counter. */
async function priceCounterServices(reader: Pick<typeof db, "select">, visit: typeof washVisitsTable.$inferSelect, codes: string[]): Promise<WashOrderServiceSnapshot[] | null> {
  const configured = await reader.select().from(washServicesTable)
    .where(or(isNull(washServicesTable.branchId), eq(washServicesTable.branchId, visit.branchId)))
    .orderBy(asc(washServicesTable.sortOrder), asc(washServicesTable.code));
  const byCode = new Map<string, (typeof configured)[number]>();
  for (const service of configured) {
    const existing = byCode.get(service.code);
    if (!existing || (existing.branchId !== visit.branchId && service.branchId === visit.branchId)) byCode.set(service.code, service);
  }
  const snapshots: WashOrderServiceSnapshot[] = [];
  for (const code of codes) {
    const service = byCode.get(code);
    const rule = service?.isActive && service.salesChannels.includes("counter") ? pricingRuleFor(servicePricingRules(service), visit, visit.washMode) : undefined;
    if (!service || !rule) return null;
    snapshots.push({ id: service.code, name: service.name, price: rule.price });
  }
  return snapshots;
}

const counterRequest = (visit: typeof washVisitsTable.$inferSelect, items: WashOrderServiceSnapshot[]) => ({
  locationId: visit.locationId, channel: "counter" as const, vehicleTypeCode: visit.vehicleTypeCode, plate: visit.plateNumber, customerId: visit.customerId,
  items: items.map((item) => ({ code: item.id, price: item.price })),
});

router.post("/v1/operations/visits/:visitId/discount-quote", requirePermission("operations.write"), async (req, res): Promise<void> => {
  const params = QuoteVisitDiscountParams.safeParse(req.params), body = QuoteVisitDiscountBody.safeParse(req.body);
  const context = res.locals.accessContext as AccessContext;
  const [visit] = params.success ? await db.select().from(washVisitsTable).where(eq(washVisitsTable.id, params.data.visitId)).limit(1) : [];
  if (!visit || !(context.isPlatformAdmin || (hasBranchAccess(context, visit.branchId) && hasBranchPermission(context, visit.branchId, "operations.write")))) { res.status(404).json({ error: "Không tìm thấy lượt xe." }); return; }
  if (!body.success) { res.status(400).json({ error: "Chọn dịch vụ trước khi kiểm tra mã giảm giá." }); return; }
  const items = await priceCounterServices(db, visit, [...new Set(body.data.services)]);
  if (!items) { res.status(409).json({ error: "Một hoặc nhiều dịch vụ không phù hợp với loại xe hoặc hình thức rửa." }); return; }
  const found = await findDiscount(db, counterRequest(visit, items), body.data);
  if (found.error !== undefined) { res.status(422).json({ error: PROMOTION_ERRORS[found.error], code: found.error }); return; }
  const subtotal = items.reduce((sum, item) => sum + item.price, 0), amount = found.discount?.amount ?? 0;
  res.json(QuoteVisitDiscountResponse.parse({ subtotal, discount: amount, total: subtotal - amount, promotion: found.discount?.snapshot ?? null }));
});

router.post("/operations/visits/:id/confirm-order", async (req, res): Promise<void> => {
  const params = ConfirmOperationOrderParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const parsed = ConfirmOperationOrderBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [visitBranch] = await db.select({ branchId: washVisitsTable.branchId }).from(washVisitsTable)
    .where(eq(washVisitsTable.id, params.data.id)).limit(1);
  if (visitBranch) await syncSiteOperationServices(visitBranch.branchId).catch((error) => req.log?.warn({ err: error }, "Could not sync site services"));

  type ConfirmOrderError =
    | "launch_not_approved"
    | "not_found"
    | "already_confirmed"
    | "low_confidence"
    | "duplicate_services"
    | "incompatible_service"
    | "membership_required"
    | "membership_inactive"
    | "membership_customer_mismatch"
    | "incompatible_membership"
    | "customer_package_required"
      | "customer_package_unavailable"
      | "wallet_customer_required"
      | "wallet_insufficient"
      | "day_closed"
      | "discount_with_package"
      | PromotionError;
  const result: { id: number } | { error: ConfirmOrderError } = await db.transaction(async (tx) => {
    const [visit] = await tx
      .select()
      .from(washVisitsTable)
      .where(eq(washVisitsTable.id, params.data.id))
      .for("update");
    if (!visit) return { error: "not_found" as const };
    const [operatingLocation] = await tx.select({ id: locationsTable.id }).from(locationsTable)
      .where(eq(locationsTable.legacyBranchId, visit.branchId));
    if (!operatingLocation || !await siteCanOperate(operatingLocation.id, tx)) return { error: "launch_not_approved" as const };
    const [existingOrder] = await tx
      .select({ id: washOrdersTable.id })
      .from(washOrdersTable)
      .where(eq(washOrdersTable.visitId, visit.id))
      .limit(1);
    if (existingOrder || visit.status !== "waiting") return { error: "already_confirmed" as const };
    if (visit.confidence < 80 && !visit.anprEventId) return { error: "low_confidence" as const };
    if (new Set(parsed.data.services).size !== parsed.data.services.length) {
      return { error: "duplicate_services" as const };
    }
    const snapshots = await priceCounterServices(tx, visit, parsed.data.services);
    if (!snapshots) return { error: "incompatible_service" as const };

    let membershipId: number | null = null;
    let customerPackageId: number | null = null;
    if (parsed.data.paymentMethod === "package") {
      if (parsed.data.customerPackageId) {
        if (
          parsed.data.membershipId ||
          visit.customerKind !== "customer" ||
          !visit.customerId
        ) return { error: "customer_package_required" as const };
        const actor = res.locals.appUser as { id?: string } | undefined;
        const reservation = await reservePackageUse(tx, {
          entitlementId: parsed.data.customerPackageId,
          customerId: visit.customerId,
          vehicleId: visit.vehicleId,
          branchId: visit.branchId,
          visitId: visit.id,
          vehicleType: visit.vehicleType,
          mode: visit.washMode,
          actorId: actor?.id ?? null,
        });
        if (reservation !== "ok") return { error: "customer_package_unavailable" as const };
        customerPackageId = parsed.data.customerPackageId;
      } else {
        if (!parsed.data.membershipId) return { error: "membership_required" as const };
        const [membership] = await tx
          .select()
          .from(membershipsTable)
          .where(eq(membershipsTable.id, parsed.data.membershipId))
          .for("update");
        if (!membership) return { error: "membership_required" as const };
        const [customer] = await tx
          .select({ id: usersTable.id, name: usersTable.name, role: usersTable.role })
          .from(usersTable)
          .where(eq(usersTable.id, membership.userId))
          .limit(1);
        if (
          visit.customerKind !== "customer" ||
          !visit.customerId ||
          membership.userId !== visit.customerId ||
          !customer ||
          customer.role !== "customer"
        ) {
          return { error: "membership_customer_mismatch" as const };
        }
        const eligibilityError = membershipEligibilityError(
          membership,
          visit.vehicleType,
          visit.washMode,
        );
        if (eligibilityError === "inactive") return { error: "membership_inactive" as const };
        if (eligibilityError) return { error: "incompatible_membership" as const };
        membershipId = membership.id;
      }
    }

    const paymentMethod = parsed.data.paymentMethod as PaymentMethod;
    const discountRequested = Boolean(parsed.data.voucherCode?.trim() || parsed.data.promotionCode?.trim());
    // A package already covers the wash: a discount on it would take money off nothing.
    if (discountRequested && paymentMethod === "package") return { error: "discount_with_package" as const };
    const priced = discountRequested
      ? await findDiscount(tx, counterRequest(visit, snapshots), parsed.data, true)
      : { discount: null };
    if (priced.error !== undefined) return { error: priced.error };
    const { discount } = priced;
    const totalAmount = snapshots.reduce((sum, service) => sum + service.price, 0) - (discount?.amount ?? 0);
    let walletCustomer: typeof usersTable.$inferSelect | null = null;
    if (paymentMethod === "wallet" || paymentMethod === "corporate") {
      await tx.execute(sql`select pg_advisory_xact_lock(${visit.branchId}, 0)`);
      const [closedSettlement] = await tx.select({ id: dailySettlementsTable.id }).from(dailySettlementsTable).where(and(
        eq(dailySettlementsTable.branchId, visit.branchId),
        eq(dailySettlementsTable.businessDate, currentBusinessDate()),
      )).limit(1);
      if (closedSettlement) return { error: "day_closed" as const };
    }
    if (paymentMethod === "wallet") {
      if (visit.customerKind !== "customer" || !visit.customerId) {
        return { error: "wallet_customer_required" as const };
      }
      const [customer] = await tx.select().from(usersTable)
        .where(eq(usersTable.id, visit.customerId)).for("update").limit(1);
      if (!customer || customer.role !== "customer") {
        return { error: "wallet_customer_required" as const };
      }
      if (Number(customer.walletBalance) < totalAmount) {
        return { error: "wallet_insufficient" as const };
      }
      walletCustomer = customer;
    }
    const paymentStatus =
      paymentMethod === "package"
        ? "package_covered"
        : discount && totalAmount === 0
          ? "paid"
        : paymentMethod === "corporate"
          ? "corporate_credit"
          : paymentMethod === "wallet"
            ? "paid"
          : "unpaid";
    const [order] = await tx
      .insert(washOrdersTable)
      .values({
        publicId: `WO-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
        visitId: visit.id,
        membershipId,
        customerPackageId,
        services: snapshots,
        totalAmount: totalAmount.toString(),
        discountAmount: (discount?.amount ?? 0).toFixed(2),
        discount: discount?.snapshot ?? null,
        paymentMethod,
        paymentStatus,
        packageHeld: paymentMethod === "package",
      })
      .returning();
    if (discount) await recordRedemption(tx, order.id, discount, { customerId: visit.customerId, plate: visit.plateNumber });
    if (paymentMethod === "wallet" && walletCustomer && totalAmount > 0) {
      const balanceAfter = (Number(walletCustomer.walletBalance) - totalAmount).toFixed(2);
      await tx.update(usersTable).set({ walletBalance: balanceAfter }).where(eq(usersTable.id, walletCustomer.id));
      await tx.insert(transactionsTable).values({
        userId: walletCustomer.id,
        type: "wash",
        amount: (-totalAmount).toFixed(2),
        description: `Thanh toán đơn ${order.publicId}`,
        actorId: currentActorId(res),
        idempotencyKey: `wash-order:${order.id}:wallet`,
        balanceAfter,
      });
      await tx.insert(branchTransactionsTable).values({
        publicId: `BT-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
        branchId: visit.branchId,
        visitId: visit.id,
        orderId: order.id,
        customerId: visit.customerId,
        transactionType: "payment",
        paymentMethod: "wallet",
        amount: totalAmount.toFixed(2),
        status: "recorded",
        idempotencyKey: `wash-order:${order.id}:payment`,
        actorId: currentActorId(res),
      });
    } else if (paymentMethod === "corporate" && totalAmount > 0) {
      await tx.insert(branchTransactionsTable).values({
        publicId: `BT-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
        branchId: visit.branchId,
        visitId: visit.id,
        orderId: order.id,
        customerId: visit.customerId,
        transactionType: "corporate_credit",
        paymentMethod: "corporate",
        amount: totalAmount.toFixed(2),
        status: "receivable",
        idempotencyKey: `wash-order:${order.id}:corporate-credit`,
        actorId: currentActorId(res),
      });
    }
    await tx
      .update(washVisitsTable)
      .set({ status: "assigned", updatedAt: new Date() })
      .where(eq(washVisitsTable.id, visit.id));
    if (visit.locationId) {
      await tx.insert(washVisitStatusHistoriesTable).values({
        visitId: visit.id,
        locationId: visit.locationId,
        previousStatus: visit.status,
        nextStatus: "assigned",
        action: "order_confirmed",
        reason: "",
        actorId: currentActorId(res),
      });
    }
    await tx.insert(washVisitEventsTable).values({
      visitId: visit.id,
      eventType: "order_confirmed",
      message: paymentMethod === "package"
        ? `Đơn ${order.publicId} được xác nhận; quyền gói đã giữ chỗ, chưa trừ lượt.`
        : `Đơn ${order.publicId} được xác nhận${discount ? `, giảm ${discount.amount} theo ${discount.snapshot.voucherCode ? `mã ${discount.snapshot.voucherCode}` : `chương trình ${discount.snapshot.name}`}` : ""}.`,
      actorId: currentActorId(res),
    });
    return { id: visit.id };
  });

  if ("error" in result) {
    const messages: Record<ConfirmOrderError, string> = {
      ...PROMOTION_ERRORS,
      discount_with_package: "Đơn trả bằng gói không dùng thêm mã giảm giá.",
      not_found: "Không tìm thấy lượt xe.",
      launch_not_approved: "Trạm chưa có phê duyệt khai trương hợp lệ.",
      already_confirmed: "Lượt xe đã có đơn hoặc không còn ở trạng thái chờ tiếp nhận.",
      low_confidence: "Cần xác nhận biển số trước khi tạo đơn.",
      duplicate_services: "Không thể thêm cùng một dịch vụ nhiều lần.",
      incompatible_service: "Một hoặc nhiều dịch vụ không phù hợp với loại xe hoặc hình thức rửa.",
      membership_required: "Chọn hội viên có thẻ thành viên để sử dụng gói.",
      membership_inactive: "Thẻ thành viên đã hết hạn hoặc đang bị tạm khóa.",
      membership_customer_mismatch: "Gói thành viên không thuộc khách hàng của lượt xe.",
      incompatible_membership: "Gói thành viên không áp dụng cho loại xe hoặc hình thức rửa này.",
      customer_package_required: "Chọn đúng một gói của khách hàng đã liên kết với lượt xe.",
      customer_package_unavailable: "Gói đã hết lượt, hết hạn hoặc không áp dụng tại cơ sở này.",
      wallet_customer_required: "Thanh toán bằng ví cần hồ sơ khách hàng có tài khoản hợp lệ.",
      wallet_insufficient: "Số dư ví không đủ để thanh toán đơn này.",
      day_closed: "Ngày kinh doanh đã chốt, không thể ghi nhận giao dịch mới.",
    };
    res.status(result.error === "not_found" ? 404 : 409).json({ error: messages[result.error] });
    return;
  }
  const response = await getOperationVisitView(result.id);
  if (response) publishOperationVisitChange(response.branchId, response.id);
  res.json(response);
});

router.post("/operations/visits/:id/actions", async (req, res): Promise<void> => {
  let exitBlockers: string[] = [];
  const params = ApplyOperationVisitActionParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const parsed = ApplyOperationVisitActionBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (
    (parsed.data.action === "quality_fail" || parsed.data.action === "rework") &&
    !parsed.data.reason?.trim()
  ) {
    res.status(400).json({ error: "Cần ghi rõ lý do kiểm tra không đạt hoặc yêu cầu làm lại." });
    return;
  }
  if (
    parsed.data.action === "quality_pass" &&
    parsed.data.checklist?.some((item) => !item.passed)
  ) {
    res.status(400).json({ error: "Không thể đánh dấu QC đạt khi checklist còn mục chưa đạt." });
    return;
  }

  type VisitActionError =
    | "not_found"
    | "order_required"
    | "payment_not_required"
    | "exit_blocked"
    | "invalid_transition"
    | "payment_required"
      | "shift_required"
      | "actor_required"
      | "day_closed"
    | "membership_required"
    | "membership_inactive"
    | "membership_customer_mismatch"
    | "incompatible_membership"
    | "customer_package_reservation_failed"
    | "permission_denied"
    | "cash_permission_required"
    | "recipient_required"
    | "kiosk_visit";
  const result: { id: number } | { error: VisitActionError } = await db.transaction(async (tx) => {
    const [visit] = await tx
      .select()
      .from(washVisitsTable)
      .where(eq(washVisitsTable.id, params.data.id))
      .for("update");
    if (!visit) return { error: "not_found" as const };
    // A kiosk wash follows its machine and queue: moving it by hand would leave the bay and the screen behind.
    if (!["mark_paid", "exit"].includes(parsed.data.action)) {
      const [session] = await tx.select({ id: machineSessionsTable.id }).from(machineSessionsTable).where(eq(machineSessionsTable.visitId, visit.id)).limit(1);
      if (session) return { error: "kiosk_visit" as const };
    }
    const [order] = await tx
      .select()
      .from(washOrdersTable)
      .where(eq(washOrdersTable.visitId, visit.id))
      .limit(1);
    const action = parsed.data.action as VisitAction;
    const patch: Partial<typeof washVisitsTable.$inferInsert> = { updatedAt: new Date() };
    let orderPatch: Partial<typeof washOrdersTable.$inferInsert> | undefined;
    let eventType: string = action;
    let message = "";

    if (action === "mark_paid") {
      if (!order) return { error: "order_required" as const };
      if (order.paymentMethod !== "cash" && order.paymentMethod !== "qr") {
        return { error: "payment_not_required" as const };
      }
      if (order.paymentStatus !== "unpaid") return { error: "payment_not_required" as const };
      const cashContext = res.locals.accessContext as AccessContext | undefined;
      if (!cashContext || !(cashContext.isPlatformAdmin || hasBranchPermission(cashContext, visit.branchId, "cash.manage"))) {
        return { error: "cash_permission_required" as const };
      }
      const actor = currentActorId(res);
      if (!actor) return { error: "actor_required" as const };
      await tx.execute(sql`select pg_advisory_xact_lock(${visit.branchId}, 0)`);
      const [closedSettlement] = await tx.select({ id: dailySettlementsTable.id }).from(dailySettlementsTable).where(and(
        eq(dailySettlementsTable.branchId, visit.branchId),
        eq(dailySettlementsTable.businessDate, currentBusinessDate()),
      )).limit(1);
      if (closedSettlement) return { error: "day_closed" as const };
      const [shift] = await tx.select().from(operationShiftsTable).where(and(
        eq(operationShiftsTable.branchId, visit.branchId),
        eq(operationShiftsTable.staffUserId, actor),
        eq(operationShiftsTable.status, "open"),
      )).for("update").limit(1);
      if (!shift) return { error: "shift_required" as const };
      const idempotencyKey = `wash-order:${order.id}:payment`;
      const [existingPayment] = await tx.select({ id: branchTransactionsTable.id })
        .from(branchTransactionsTable)
        .where(eq(branchTransactionsTable.idempotencyKey, idempotencyKey))
        .limit(1);
      if (!existingPayment) {
        await tx.insert(branchTransactionsTable).values({
          publicId: `BT-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
          branchId: visit.branchId,
          shiftId: shift.id,
          visitId: visit.id,
          orderId: order.id,
          customerId: visit.customerId,
          transactionType: "payment",
          paymentMethod: order.paymentMethod,
          amount: order.totalAmount,
          status: "recorded",
          idempotencyKey,
          actorId: actor,
        });
      }
      orderPatch = { paymentStatus: "paid" };
      message = `Đã ghi nhận khoản thu ${order.totalAmount} qua ${order.paymentMethod === "cash" ? "tiền mặt" : "QR"} trong ca ${shift.id}.`;
    } else if (action === "exit") {
      const reason = parsed.data.exitOverrideReason?.trim();
      if (visit.status === "exited") return { error: "invalid_transition" as const };
      const blockers: string[] = [];
      if (!order) blockers.push("Chưa có đơn rửa.");
      if (order && !isPaymentCleared(order.paymentStatus)) blockers.push("Đơn chưa được thanh toán hoặc ghi nhận công nợ.");
      if (!visit.handoverConfirmed || visit.status !== "handed") blockers.push("Chưa xác nhận bàn giao xe.");
      if (visit.locationId) {
        const [latestQualityCheck] = await tx
          .select({ result: visitQualityChecksTable.result })
          .from(visitQualityChecksTable)
          .where(eq(visitQualityChecksTable.visitId, visit.id))
          .orderBy(desc(visitQualityChecksTable.createdAt))
          .limit(1);
        if (latestQualityCheck?.result !== "pass") blockers.push("Chưa có lần kiểm tra QC đạt gần nhất.");
        const [handover] = await tx
          .select({ id: visitHandoversTable.id })
          .from(visitHandoversTable)
          .where(eq(visitHandoversTable.visitId, visit.id))
          .limit(1);
        if (!handover) blockers.push("Chưa lưu thông tin người nhận xe.");
        const [openRework] = await tx
          .select({ id: visitReworksTable.id })
          .from(visitReworksTable)
          .where(and(
            eq(visitReworksTable.visitId, visit.id),
            inArray(visitReworksTable.status, ["open", "in_progress"]),
          ))
          .limit(1);
        if (openRework) blockers.push("Còn yêu cầu làm lại chưa hoàn tất.");
        const submittedPlate = parsed.data.exitPlate?.trim();
        if (!submittedPlate) blockers.push("Chưa nhập biển số để đối chiếu khi xe ra.");
        else if (plateKey(submittedPlate) !== plateKey(visit.plateNumber)) {
          blockers.push("Biển số đối chiếu không khớp với lượt xe.");
        }
        if (parsed.data.keysReturned !== true) blockers.push("Chưa xác nhận trả chìa khóa.");
      }
      const overrideRequested = Boolean(reason);
      if (overrideRequested) {
        const context = res.locals.accessContext as AccessContext | undefined;
        const canOverride = !!context && (
          context.isPlatformAdmin ||
          (
            context.permissions.includes("operations.exit_override") &&
            ["MANAGE", "ADMIN"].includes(context.allowedBranchAccessLevels.get(visit.branchId) ?? "")
          )
        );
        if (!canOverride) return { error: "permission_denied" as const };
      }
      if (blockers.length > 0 && !overrideRequested) { exitBlockers = blockers; return { error: "exit_blocked" as const }; }
      patch.status = "exited";
      patch.exitedAt = new Date();
      eventType = blockers.length === 0 && !overrideRequested ? "exit" : "exit_override";
      message = eventType === "exit"
        ? "Xe rời trạm sau khi hoàn tất QC, đối chiếu biển số, thanh toán và bàn giao."
        : `Xe rời trạm theo ngoại lệ: ${reason}`;
      if (visit.locationId) {
        await tx.insert(visitExitValidationsTable).values({
          visitId: visit.id,
          locationId: visit.locationId,
          result: eventType === "exit" ? "released" : "overridden",
          checkedPlate: parsed.data.exitPlate?.trim() || visit.plateNumber,
          keysReturned: parsed.data.keysReturned === true,
          blockers,
          overrideReason: eventType === "exit" ? null : reason!,
          validatedBy: currentActorId(res),
        });
      }
      if (order?.packageHeld && order.customerPackageId) {
        const actor = res.locals.appUser as { id?: string } | undefined;
        const released = await releaseReservedPackageUse(tx, {
          entitlementId: order.customerPackageId,
          visitId: visit.id,
          branchId: visit.branchId,
          actorId: actor?.id ?? null,
          reason: "Reservation released because the visit exited before washing started",
        });
        if (!released) return { error: "customer_package_reservation_failed" as const };
        orderPatch = { packageHeld: false };
        message += " Gói đã được hoàn lượt do chưa bắt đầu rửa.";
      }
    } else {
      if (!order) return { error: "order_required" as const };
      switch (action) {
        case "start_wash":
          if (visit.status !== "assigned") return { error: "invalid_transition" as const };
          if (order.paymentMethod === "package") {
            if (order.customerPackageId) {
              const actor = res.locals.appUser as { id?: string } | undefined;
              const consumed = await consumeReservedPackageUse(tx, {
                entitlementId: order.customerPackageId,
                visitId: visit.id,
                branchId: visit.branchId,
                actorId: actor?.id ?? null,
              });
              if (!consumed) return { error: "customer_package_reservation_failed" as const };
              orderPatch = { packageHeld: false };
              message = "Bắt đầu rửa xe; lượt gói đã được ghi nhận trong sổ giao dịch.";
            } else {
              if (!order.membershipId) return { error: "membership_required" as const };
              const [membership] = await tx
                .select()
                .from(membershipsTable)
                .where(eq(membershipsTable.id, order.membershipId))
                .for("update");
              if (!membership) return { error: "membership_required" as const };
              const [customer] = await tx
                .select({ id: usersTable.id, name: usersTable.name, role: usersTable.role })
                .from(usersTable)
                .where(eq(usersTable.id, membership.userId))
                .limit(1);
              if (
                visit.customerKind !== "customer" ||
                !visit.customerId ||
                membership.userId !== visit.customerId ||
                !customer ||
                customer.role !== "customer"
              ) {
                return { error: "membership_customer_mismatch" as const };
              }
              const eligibilityError = membershipEligibilityError(
                membership,
                visit.vehicleType,
                visit.washMode,
              );
              if (eligibilityError === "inactive") return { error: "membership_inactive" as const };
              if (eligibilityError) return { error: "incompatible_membership" as const };
              await tx
                .update(membershipsTable)
                .set({ totalWashes: membership.totalWashes + 1 })
                .where(eq(membershipsTable.id, membership.id));
              orderPatch = { packageHeld: false };
              message = "Bắt đầu rửa xe; quyền lợi gói thành viên đã được sử dụng.";
            }
            await tx.insert(branchTransactionsTable).values({
              publicId: `BT-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
              branchId: visit.branchId,
              visitId: visit.id,
              orderId: order.id,
              customerId: visit.customerId,
              transactionType: "benefit_redemption",
              paymentMethod: "package",
              amount: order.totalAmount,
              status: "recorded",
              idempotencyKey: `wash-order:${order.id}:package-redemption`,
              actorId: currentActorId(res),
            });
          } else {
            message = "Bắt đầu thực hiện rửa xe.";
          }
          patch.status = "washing";
          break;
        case "finish_wash":
          if (visit.status !== "washing") return { error: "invalid_transition" as const };
          patch.status = "quality";
          message = "Hoàn tất rửa, chuyển sang kiểm tra chất lượng.";
          if (visit.locationId) {
            await tx.update(visitReworksTable)
              .set({
                status: "completed",
                completedBy: currentActorId(res),
                completedAt: new Date(),
              })
              .where(and(
                eq(visitReworksTable.visitId, visit.id),
                inArray(visitReworksTable.status, ["open", "in_progress"]),
              ));
          }
          break;
        case "quality_pass":
          if (visit.status !== "quality") return { error: "invalid_transition" as const };
          if (visit.locationId) {
            const [latestAttempt] = await tx
              .select({ attempt: max(visitQualityChecksTable.attemptNumber) })
              .from(visitQualityChecksTable)
              .where(eq(visitQualityChecksTable.visitId, visit.id));
            const checklist = (parsed.data.checklist ?? []) as QualityChecklistItem[];
            await tx.insert(visitQualityChecksTable).values({
              visitId: visit.id,
              locationId: visit.locationId,
              attemptNumber: (latestAttempt?.attempt ?? 0) + 1,
              result: "pass",
              checklist,
              notes: parsed.data.notes?.trim() ?? "",
              reason: "",
              actorId: currentActorId(res),
            });
          }
          patch.status = "ready";
          message = "Đạt kiểm tra chất lượng, sẵn sàng bàn giao.";
          break;
        case "quality_fail":
        case "rework":
          if (visit.status !== "quality") return { error: "invalid_transition" as const };
          if (visit.locationId) {
            const [latestAttempt] = await tx
              .select({ attempt: max(visitQualityChecksTable.attemptNumber) })
              .from(visitQualityChecksTable)
              .where(eq(visitQualityChecksTable.visitId, visit.id));
            const checklist = (parsed.data.checklist ?? []) as QualityChecklistItem[];
            const [qualityCheck] = await tx.insert(visitQualityChecksTable).values({
              visitId: visit.id,
              locationId: visit.locationId,
              attemptNumber: (latestAttempt?.attempt ?? 0) + 1,
              result: "fail",
              checklist,
              notes: parsed.data.notes?.trim() ?? "",
              reason: parsed.data.reason!.trim(),
              actorId: currentActorId(res),
            }).returning({ id: visitQualityChecksTable.id });
            if (!qualityCheck) return { error: "invalid_transition" as const };
            await tx.insert(visitReworksTable).values({
              visitId: visit.id,
              locationId: visit.locationId,
              qualityCheckId: qualityCheck.id,
              reason: parsed.data.reason!.trim(),
              status: "open",
              requestedBy: currentActorId(res),
            });
          }
          patch.status = "washing";
          patch.reworkCount = visit.reworkCount + 1;
          message = "QC không đạt; đã ghi lý do và yêu cầu làm lại, không tạo đơn hoặc phí mới.";
          break;
        case "handover":
          if (visit.status !== "ready") return { error: "invalid_transition" as const };
          if (!isPaymentCleared(order.paymentStatus)) return { error: "payment_required" as const };
          const recipientName = parsed.data.recipientName?.trim() || visit.customerName.trim() || "Khách hàng";
          if (!recipientName) return { error: "recipient_required" as const };
          if (visit.locationId) {
            await tx.insert(visitHandoversTable).values({
              visitId: visit.id,
              locationId: visit.locationId,
              recipientName,
              relationship: parsed.data.relationship?.trim() || "customer",
              notes: parsed.data.notes?.trim() ?? "",
              confirmedBy: currentActorId(res),
            });
          }
          patch.status = "handed";
          patch.handoverConfirmed = true;
          message = "Đã xác nhận bàn giao xe.";
          break;
      }
    }

    if (Object.keys(patch).length > 1) {
      await tx.update(washVisitsTable).set(patch).where(eq(washVisitsTable.id, visit.id));
    }
    if (visit.locationId && patch.status && patch.status !== visit.status) {
      await tx.insert(washVisitStatusHistoriesTable).values({
        visitId: visit.id,
        locationId: visit.locationId,
        previousStatus: visit.status,
        nextStatus: patch.status,
        action: eventType,
        reason: parsed.data.reason?.trim() ?? parsed.data.exitOverrideReason?.trim() ?? "",
        actorId: currentActorId(res),
      });
    }
    if (orderPatch) {
      await tx.update(washOrdersTable).set(orderPatch).where(eq(washOrdersTable.id, order.id));
    }
    await tx.insert(washVisitEventsTable).values({
      visitId: visit.id,
      eventType,
      message,
      actorId: currentActorId(res),
    });
    return { id: visit.id };
  });

  if ("error" in result) {
    const messages: Record<VisitActionError, string> = {
      not_found: "Không tìm thấy lượt xe.",
      order_required: "Cần xác nhận đơn rửa trước.",
      payment_not_required: "Gói thành viên hoặc công nợ đã được ghi nhận theo chính sách mẫu.",
      exit_blocked: "Chưa đủ điều kiện rời trạm. Cần hoàn tất đơn, thanh toán và bàn giao hoặc nhập lý do ngoại lệ.",
      invalid_transition: "Thao tác không phù hợp với trạng thái hiện tại.",
      payment_required: "Cần ghi nhận thanh toán trước khi bàn giao xe.",
      shift_required: "Mở ca làm việc trước khi ghi nhận khoản thu.",
      actor_required: "Không thể ghi nhận giao dịch nếu thiếu thông tin nhân viên thực hiện.",
      day_closed: "Ngày kinh doanh đã chốt, không thể ghi nhận giao dịch mới.",
      membership_required: "Không tìm thấy gói thành viên được giữ cho đơn này.",
      membership_inactive: "Thẻ thành viên đã hết hạn hoặc đang bị tạm khóa; chưa thể sử dụng gói.",
      membership_customer_mismatch: "Gói thành viên không thuộc khách hàng của lượt xe.",
      incompatible_membership: "Gói thành viên không áp dụng cho loại xe hoặc hình thức rửa này.",
      customer_package_reservation_failed: "Không thể hoàn tất lượt gói đã giữ. Vui lòng kiểm tra sổ giao dịch.",
      permission_denied: "Bạn không có quyền bỏ qua điều kiện rời trạm.",
      cash_permission_required: "Chỉ thu ngân hoặc quản lý trạm được phân quyền thu tiền mới ghi nhận được khoản thu.",
      recipient_required: "Cần xác nhận người nhận xe.",
      kiosk_visit: "Lượt này bán tại kiosk. Hãy bắt đầu, kết thúc hoặc báo lỗi ở mục Kiosk W-station.",
    };
    const statusCode = result.error === "not_found"
      ? 404
      : result.error === "permission_denied" || result.error === "cash_permission_required"
        ? 403
        : result.error === "recipient_required"
          ? 400
          : 409;
    const detail = result.error === "exit_blocked" && exitBlockers.length ? ` ${exitBlockers.join(" ")}` : "";
    res.status(statusCode).json({ error: messages[result.error] + detail, ...(exitBlockers.length ? { blockers: exitBlockers } : {}) });
    return;
  }
  const response = await getOperationVisitView(result.id);
  if (response) publishOperationVisitChange(response.branchId, response.id);
  res.json(response);
});

// Transfer QR for the visit's order: amount and transfer content are fixed so the
// cashier (or a bank webhook later) can match the incoming transfer to this visit.
router.get("/operations/visits/:id/payment-qr", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) {
    res.status(400).json({ error: "Mã lượt xe không hợp lệ." });
    return;
  }
  const [visit] = await db.select({ id: washVisitsTable.id, locationId: washVisitsTable.locationId, branchId: washVisitsTable.branchId })
    .from(washVisitsTable).where(eq(washVisitsTable.id, id)).limit(1);
  if (!visit) {
    res.status(404).json({ error: "Không tìm thấy lượt xe." });
    return;
  }
  const [order] = await db.select({ totalAmount: washOrdersTable.totalAmount, paymentStatus: washOrdersTable.paymentStatus, paymentMethod: washOrdersTable.paymentMethod })
    .from(washOrdersTable).where(eq(washOrdersTable.visitId, id)).limit(1);
  const [location] = visit.locationId
    ? await db.select({ profile: locationsTable.developmentProfile }).from(locationsTable).where(eq(locationsTable.id, visit.locationId)).limit(1)
    : [];
  const config = readBankQr(location?.profile);
  const amount = Number(order?.totalAmount ?? 0);
  const content = transferContentForVisit(visit.id);
  res.json({
    configured: Boolean(config),
    amount,
    transferContent: content,
    paymentStatus: order?.paymentStatus ?? null,
    bankName: config ? bankLabel(config.bankBin) : null,
    accountNumber: config?.accountNumber ?? null,
    accountName: config?.accountName ?? null,
    imageUrl: config && amount > 0 ? vietQrImageUrl(config, amount, content) : null,
  });
});

router.get("/operations/visits/:id/workflow", async (req, res): Promise<void> => {
  const params = GetOperationVisitWorkflowParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [visit] = await db
    .select({ id: washVisitsTable.id, locationId: washVisitsTable.locationId })
    .from(washVisitsTable)
    .where(eq(washVisitsTable.id, params.data.id))
    .limit(1);
  if (!visit) {
    res.status(404).json({ error: "Không tìm thấy lượt xe." });
    return;
  }
  if (!visit.locationId) {
    res.json(GetOperationVisitWorkflowResponse.parse({
      visitId: visit.id,
      statusHistory: [],
      qualityChecks: [],
      reworks: [],
      handover: null,
      exitValidation: null,
    }));
    return;
  }

  const [statusHistory, qualityChecks, reworks, handovers, exitValidations] = await Promise.all([
    db.select()
      .from(washVisitStatusHistoriesTable)
      .where(eq(washVisitStatusHistoriesTable.visitId, visit.id))
      .orderBy(asc(washVisitStatusHistoriesTable.createdAt)),
    db.select()
      .from(visitQualityChecksTable)
      .where(eq(visitQualityChecksTable.visitId, visit.id))
      .orderBy(asc(visitQualityChecksTable.createdAt)),
    db.select()
      .from(visitReworksTable)
      .where(eq(visitReworksTable.visitId, visit.id))
      .orderBy(asc(visitReworksTable.createdAt)),
    db.select()
      .from(visitHandoversTable)
      .where(eq(visitHandoversTable.visitId, visit.id))
      .limit(1),
    db.select()
      .from(visitExitValidationsTable)
      .where(eq(visitExitValidationsTable.visitId, visit.id))
      .limit(1),
  ]);
  res.json(GetOperationVisitWorkflowResponse.parse({
    visitId: visit.id,
    statusHistory: statusHistory.map((entry) => ({
      id: entry.id,
      previousStatus: entry.previousStatus,
      nextStatus: entry.nextStatus,
      action: entry.action,
      reason: entry.reason,
      actorId: entry.actorId,
      createdAt: entry.createdAt,
    })),
    qualityChecks: qualityChecks.map((entry) => ({
      id: entry.id,
      attemptNumber: entry.attemptNumber,
      result: entry.result,
      checklist: entry.checklist,
      notes: entry.notes,
      reason: entry.reason,
      actorId: entry.actorId,
      createdAt: entry.createdAt,
    })),
    reworks: reworks.map((entry) => ({
      id: entry.id,
      reason: entry.reason,
      status: entry.status,
      requestedBy: entry.requestedBy,
      completedBy: entry.completedBy,
      createdAt: entry.createdAt,
      completedAt: entry.completedAt,
    })),
    handover: handovers[0]
      ? {
          recipientName: handovers[0].recipientName,
          relationship: handovers[0].relationship,
          notes: handovers[0].notes,
          actorId: handovers[0].confirmedBy,
          confirmedAt: handovers[0].confirmedAt,
        }
      : null,
    exitValidation: exitValidations[0]
      ? {
          result: exitValidations[0].result,
          checkedPlate: exitValidations[0].checkedPlate,
          keysReturned: exitValidations[0].keysReturned,
          blockers: exitValidations[0].blockers,
          overrideReason: exitValidations[0].overrideReason,
          actorId: exitValidations[0].validatedBy,
          validatedAt: exitValidations[0].validatedAt,
        }
      : null,
  }));
});

export default router;
