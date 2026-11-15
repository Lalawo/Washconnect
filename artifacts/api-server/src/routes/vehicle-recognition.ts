import { Router, type IRouter } from "express";
import {
  db,
  branchesTable,
  vehicleRecognitionEventsTable,
  vehicleRecognitionSettingsTable,
  vehiclesTable,
  washServicesTable,
  usersTable,
} from "@workspace/db";
import { and, desc, eq, gte, ilike, isNull, or } from "drizzle-orm";
import {
  CreateVehicleRecognitionEventBody,
  GetVehicleRecognitionEventParams,
  GetVehicleRecognitionEventResponse,
  GetVehicleRecognitionMetricsQueryParams,
  GetVehicleRecognitionMetricsResponse,
  GetVehicleRecognitionSettingsQueryParams,
  GetVehicleRecognitionSettingsResponse,
  ListRecognitionCompatibleServicesQueryParams,
  ListRecognitionCompatibleServicesResponse,
  ListVehicleRecognitionEventsQueryParams,
  ListVehicleRecognitionEventsResponse,
  ReviewVehicleRecognitionEventBody,
  ReviewVehicleRecognitionEventParams,
  ReviewVehicleRecognitionEventResponse,
  UpdateVehicleRecognitionSettingsBody,
  UpdateVehicleRecognitionSettingsQueryParams,
  UpdateVehicleRecognitionSettingsResponse,
} from "@workspace/api-zod";
import { requireManager, type AuthenticatedUser } from "../lib/auth-session";

const router: IRouter = Router();
const DEFAULT_HIGH_THRESHOLD = 95;
const DEFAULT_MEDIUM_THRESHOLD = 80;

type VehicleCategory = "motorcycle" | "car" | "truck" | "bus" | "unknown";
type ReviewStatus = "needs_review" | "auto_confirmed" | "confirmed" | "rejected";

function normalizePlate(value: string | null | undefined) {
  return value?.trim().toUpperCase() || null;
}

function confidenceBand(plateConfidence: number | null, vehicleConfidence: number | null, high: number, medium: number) {
  if (plateConfidence == null || vehicleConfidence == null) return "unknown" as const;
  const lowest = Math.min(plateConfidence, vehicleConfidence);
  if (lowest >= high) return "high" as const;
  if (lowest >= medium) return "medium" as const;
  return "low" as const;
}

function toEventResponse(row: any) {
  return {
    id: row.id,
    branchId: row.branchId,
    branchName: row.branchName ?? null,
    vehicleId: row.vehicleId ?? null,
    cameraId: row.cameraId,
    source: row.source,
    capturedAt: row.capturedAt.toISOString(),
    snapshotUrl: row.snapshotUrl ?? null,
    plateNumber: row.plateNumber ?? null,
    plateConfidence: row.plateConfidence == null ? null : Number(row.plateConfidence),
    vehicleCategory: row.vehicleCategory ?? null,
    vehicleType: row.vehicleType ?? null,
    vehicleColor: row.vehicleColor ?? null,
    vehicleBrand: row.vehicleBrand ?? null,
    vehicleModel: row.vehicleModel ?? null,
    vehicleConfidence: row.vehicleConfidence == null ? null : Number(row.vehicleConfidence),
    anprEngine: row.anprEngine ?? null,
    visionEngine: row.visionEngine ?? null,
    confidenceBand: row.confidenceBand,
    reviewStatus: row.reviewStatus,
    confirmedPlateNumber: row.confirmedPlateNumber ?? null,
    confirmedVehicleCategory: row.confirmedVehicleCategory ?? null,
    confirmedVehicleType: row.confirmedVehicleType ?? null,
    confirmedVehicleColor: row.confirmedVehicleColor ?? null,
    confirmedVehicleBrand: row.confirmedVehicleBrand ?? null,
    confirmedVehicleModel: row.confirmedVehicleModel ?? null,
    reviewedBy: row.reviewedBy ?? null,
    reviewerName: row.reviewerName ?? null,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

function eventQuery() {
  return db
    .select({
      id: vehicleRecognitionEventsTable.id,
      branchId: vehicleRecognitionEventsTable.branchId,
      branchName: branchesTable.name,
      vehicleId: vehicleRecognitionEventsTable.vehicleId,
      cameraId: vehicleRecognitionEventsTable.cameraId,
      source: vehicleRecognitionEventsTable.source,
      capturedAt: vehicleRecognitionEventsTable.capturedAt,
      snapshotUrl: vehicleRecognitionEventsTable.snapshotUrl,
      plateNumber: vehicleRecognitionEventsTable.plateNumber,
      plateConfidence: vehicleRecognitionEventsTable.plateConfidence,
      vehicleCategory: vehicleRecognitionEventsTable.vehicleCategory,
      vehicleType: vehicleRecognitionEventsTable.vehicleType,
      vehicleColor: vehicleRecognitionEventsTable.vehicleColor,
      vehicleBrand: vehicleRecognitionEventsTable.vehicleBrand,
      vehicleModel: vehicleRecognitionEventsTable.vehicleModel,
      vehicleConfidence: vehicleRecognitionEventsTable.vehicleConfidence,
      anprEngine: vehicleRecognitionEventsTable.anprEngine,
      visionEngine: vehicleRecognitionEventsTable.visionEngine,
      confidenceBand: vehicleRecognitionEventsTable.confidenceBand,
      reviewStatus: vehicleRecognitionEventsTable.reviewStatus,
      confirmedPlateNumber: vehicleRecognitionEventsTable.confirmedPlateNumber,
      confirmedVehicleCategory: vehicleRecognitionEventsTable.confirmedVehicleCategory,
      confirmedVehicleType: vehicleRecognitionEventsTable.confirmedVehicleType,
      confirmedVehicleColor: vehicleRecognitionEventsTable.confirmedVehicleColor,
      confirmedVehicleBrand: vehicleRecognitionEventsTable.confirmedVehicleBrand,
      confirmedVehicleModel: vehicleRecognitionEventsTable.confirmedVehicleModel,
      reviewedBy: vehicleRecognitionEventsTable.reviewedBy,
      reviewerName: usersTable.name,
      reviewedAt: vehicleRecognitionEventsTable.reviewedAt,
      createdAt: vehicleRecognitionEventsTable.createdAt,
    })
    .from(vehicleRecognitionEventsTable)
    .leftJoin(branchesTable, eq(vehicleRecognitionEventsTable.branchId, branchesTable.id))
    .leftJoin(usersTable, eq(vehicleRecognitionEventsTable.reviewedBy, usersTable.id));
}

async function getEvent(id: number) {
  const [event] = await eventQuery()
    .where(eq(vehicleRecognitionEventsTable.id, id))
    .limit(1);
  return event ? toEventResponse(event) : null;
}

async function branchExists(branchId: number) {
  const [branch] = await db.select({ id: branchesTable.id }).from(branchesTable).where(eq(branchesTable.id, branchId));
  return Boolean(branch);
}

async function getThresholds(branchId: number) {
  const [settings] = await db
    .select()
    .from(vehicleRecognitionSettingsTable)
    .where(eq(vehicleRecognitionSettingsTable.branchId, branchId));
  return {
    high: settings ? Number(settings.highConfidenceThreshold) : DEFAULT_HIGH_THRESHOLD,
    medium: settings ? Number(settings.mediumConfidenceThreshold) : DEFAULT_MEDIUM_THRESHOLD,
    autoConfirmEnabled: settings?.autoConfirmEnabled ?? false,
  };
}

function vietnamDayStart(now: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return new Date(`${part("year")}-${part("month")}-${part("day")}T00:00:00+07:00`);
}

router.get("/vehicle-recognition/events", async (req, res): Promise<void> => {
  if (!requireManager(res)) return;
  const parsed = ListVehicleRecognitionEventsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { status, branchId, q, limit } = parsed.data;
  const conditions = [];
  if (status) conditions.push(eq(vehicleRecognitionEventsTable.reviewStatus, status));
  if (branchId != null) conditions.push(eq(vehicleRecognitionEventsTable.branchId, branchId));
  if (q?.trim()) {
    const pattern = `%${q.trim()}%`;
    conditions.push(or(
      ilike(vehicleRecognitionEventsTable.plateNumber, pattern),
      ilike(vehicleRecognitionEventsTable.confirmedPlateNumber, pattern),
      ilike(vehicleRecognitionEventsTable.cameraId, pattern),
    )!);
  }
  const rows = await eventQuery()
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(vehicleRecognitionEventsTable.capturedAt))
    .limit(limit);
  res.json(ListVehicleRecognitionEventsResponse.parse(rows.map(toEventResponse)));
});

router.post("/vehicle-recognition/events", async (req, res): Promise<void> => {
  if (!requireManager(res)) return;
  const parsed = CreateVehicleRecognitionEventBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const input = parsed.data;
  if (!(await branchExists(input.branchId))) {
    res.status(404).json({ error: "Branch not found" });
    return;
  }
  const plateNumber = normalizePlate(input.plateNumber);
  const category = (input.vehicleCategory ?? "unknown") as VehicleCategory;
  if (!plateNumber || category === "unknown") {
    res.status(400).json({ error: "Manual records need a plate number and a vehicle category." });
    return;
  }

  const [matchedVehicle] = await db
    .select({ id: vehiclesTable.id })
    .from(vehiclesTable)
    .where(ilike(vehiclesTable.plateNumber, plateNumber))
    .limit(1);
  const thresholds = await getThresholds(input.branchId);
  const band = confidenceBand(
    input.plateConfidence == null ? null : Number(input.plateConfidence),
    input.vehicleConfidence == null ? null : Number(input.vehicleConfidence),
    thresholds.high,
    thresholds.medium,
  );
  const reviewer = res.locals.authUser as AuthenticatedUser;
  const now = new Date();
  const [created] = await db.insert(vehicleRecognitionEventsTable).values({
    branchId: input.branchId,
    cameraId: input.cameraId.trim(),
    source: "manual",
    capturedAt: input.capturedAt,
    snapshotUrl: input.snapshotUrl ?? null,
    plateNumber,
    plateConfidence: input.plateConfidence == null ? null : String(input.plateConfidence),
    vehicleCategory: category,
    vehicleType: input.vehicleType?.trim() || null,
    vehicleColor: input.vehicleColor?.trim() || null,
    vehicleBrand: input.vehicleBrand?.trim() || null,
    vehicleModel: input.vehicleModel?.trim() || null,
    vehicleConfidence: input.vehicleConfidence == null ? null : String(input.vehicleConfidence),
    anprEngine: input.anprEngine ?? null,
    visionEngine: input.visionEngine ?? null,
    confidenceBand: band,
    reviewStatus: "confirmed",
    vehicleId: matchedVehicle?.id ?? null,
    confirmedPlateNumber: plateNumber,
    confirmedVehicleCategory: category,
    confirmedVehicleType: input.vehicleType?.trim() || null,
    confirmedVehicleColor: input.vehicleColor?.trim() || null,
    confirmedVehicleBrand: input.vehicleBrand?.trim() || null,
    confirmedVehicleModel: input.vehicleModel?.trim() || null,
    reviewedBy: reviewer.id,
    reviewedAt: now,
  }).returning({ id: vehicleRecognitionEventsTable.id });
  const response = await getEvent(created.id);
  if (!response) {
    res.status(500).json({ error: "Recognition record could not be loaded" });
    return;
  }
  res.status(201).json(GetVehicleRecognitionEventResponse.parse(response));
});

router.get("/vehicle-recognition/events/:id", async (req, res): Promise<void> => {
  if (!requireManager(res)) return;
  const params = GetVehicleRecognitionEventParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const event = await getEvent(params.data.id);
  if (!event) {
    res.status(404).json({ error: "Recognition event not found" });
    return;
  }
  res.json(GetVehicleRecognitionEventResponse.parse(event));
});

router.patch("/vehicle-recognition/events/:id/review", async (req, res): Promise<void> => {
  if (!requireManager(res)) return;
  const params = ReviewVehicleRecognitionEventParams.safeParse(req.params);
  const parsed = ReviewVehicleRecognitionEventBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [current] = await db
    .select()
    .from(vehicleRecognitionEventsTable)
    .where(eq(vehicleRecognitionEventsTable.id, params.data.id));
  if (!current) {
    res.status(404).json({ error: "Recognition event not found" });
    return;
  }

  const body = parsed.data;
  let confirmedPlateNumber: string | null = null;
  let confirmedVehicleCategory: VehicleCategory | null = null;
  let vehicleId: number | null = null;
  if (body.reviewStatus === "confirmed") {
    confirmedPlateNumber = normalizePlate(body.confirmedPlateNumber ?? current.plateNumber);
    confirmedVehicleCategory = (body.confirmedVehicleCategory ?? current.vehicleCategory ?? null) as VehicleCategory | null;
    if (!confirmedPlateNumber || !confirmedVehicleCategory || confirmedVehicleCategory === "unknown") {
      res.status(400).json({ error: "Confirming a record requires a valid plate and vehicle category." });
      return;
    }
    if (body.vehicleId != null) {
      const [vehicle] = await db.select({ id: vehiclesTable.id, plateNumber: vehiclesTable.plateNumber })
        .from(vehiclesTable)
        .where(eq(vehiclesTable.id, body.vehicleId));
      if (!vehicle) {
        res.status(404).json({ error: "Vehicle master record not found" });
        return;
      }
      if (normalizePlate(vehicle.plateNumber) !== confirmedPlateNumber) {
        res.status(400).json({ error: "Selected vehicle plate does not match the confirmed plate." });
        return;
      }
      vehicleId = vehicle.id;
    } else {
      const [match] = await db.select({ id: vehiclesTable.id }).from(vehiclesTable)
        .where(ilike(vehiclesTable.plateNumber, confirmedPlateNumber))
        .limit(1);
      vehicleId = match?.id ?? null;
    }
  }

  const reviewer = res.locals.authUser as AuthenticatedUser;
  await db.update(vehicleRecognitionEventsTable).set({
    reviewStatus: body.reviewStatus as ReviewStatus,
    confirmedPlateNumber: body.reviewStatus === "confirmed" ? confirmedPlateNumber : null,
    confirmedVehicleCategory: body.reviewStatus === "confirmed" ? confirmedVehicleCategory : null,
    confirmedVehicleType: body.reviewStatus === "confirmed" ? body.confirmedVehicleType ?? current.vehicleType : null,
    confirmedVehicleColor: body.reviewStatus === "confirmed" ? body.confirmedVehicleColor ?? current.vehicleColor : null,
    confirmedVehicleBrand: body.reviewStatus === "confirmed" ? body.confirmedVehicleBrand ?? current.vehicleBrand : null,
    confirmedVehicleModel: body.reviewStatus === "confirmed" ? body.confirmedVehicleModel ?? current.vehicleModel : null,
    vehicleId,
    reviewedBy: reviewer.id,
    reviewedAt: new Date(),
  }).where(eq(vehicleRecognitionEventsTable.id, current.id));

  const event = await getEvent(current.id);
  if (!event) {
    res.status(500).json({ error: "Reviewed record could not be loaded" });
    return;
  }
  res.json(ReviewVehicleRecognitionEventResponse.parse(event));
});

router.get("/vehicle-recognition/metrics", async (req, res): Promise<void> => {
  if (!requireManager(res)) return;
  const parsed = GetVehicleRecognitionMetricsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (parsed.data.branchId != null && !(await branchExists(parsed.data.branchId))) {
    res.status(404).json({ error: "Branch not found" });
    return;
  }
  const conditions = [gte(vehicleRecognitionEventsTable.capturedAt, vietnamDayStart(new Date()))];
  if (parsed.data.branchId != null) conditions.push(eq(vehicleRecognitionEventsTable.branchId, parsed.data.branchId));
  const events = await db.select().from(vehicleRecognitionEventsTable).where(and(...conditions));
  const confirmed = events.filter((event) => event.reviewStatus === "confirmed" || event.reviewStatus === "auto_confirmed");
  const corrected = confirmed.filter((event) =>
    normalizePlate(event.plateNumber) !== normalizePlate(event.confirmedPlateNumber)
    || event.vehicleCategory !== event.confirmedVehicleCategory
    || event.vehicleType !== event.confirmedVehicleType
    || event.vehicleColor !== event.confirmedVehicleColor
    || event.vehicleBrand !== event.confirmedVehicleBrand
    || event.vehicleModel !== event.confirmedVehicleModel,
  );
  res.json(GetVehicleRecognitionMetricsResponse.parse({
    totalToday: events.length,
    needsReview: events.filter((event) => event.reviewStatus === "needs_review").length,
    confirmedToday: confirmed.length,
    rejectedToday: events.filter((event) => event.reviewStatus === "rejected").length,
    lowConfidenceToday: events.filter((event) => event.confidenceBand === "low").length,
    correctedToday: corrected.length,
    correctionRate: confirmed.length ? Math.round((corrected.length / confirmed.length) * 1000) / 10 : 0,
  }));
});

router.get("/vehicle-recognition/settings", async (req, res): Promise<void> => {
  if (!requireManager(res)) return;
  const parsed = GetVehicleRecognitionSettingsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { branchId } = parsed.data;
  if (!(await branchExists(branchId))) {
    res.status(404).json({ error: "Branch not found" });
    return;
  }
  const [settings] = await db.select().from(vehicleRecognitionSettingsTable)
    .where(eq(vehicleRecognitionSettingsTable.branchId, branchId));
  res.json(GetVehicleRecognitionSettingsResponse.parse({
    branchId,
    highConfidenceThreshold: settings ? Number(settings.highConfidenceThreshold) : DEFAULT_HIGH_THRESHOLD,
    mediumConfidenceThreshold: settings ? Number(settings.mediumConfidenceThreshold) : DEFAULT_MEDIUM_THRESHOLD,
    isCalibrated: settings?.isCalibrated ?? false,
    calibrationNotes: settings?.calibrationNotes ?? null,
    autoConfirmEnabled: settings?.autoConfirmEnabled ?? false,
    updatedAt: settings?.updatedAt.toISOString() ?? new Date().toISOString(),
  }));
});

router.patch("/vehicle-recognition/settings", async (req, res): Promise<void> => {
  if (!requireManager(res)) return;
  const params = UpdateVehicleRecognitionSettingsQueryParams.safeParse(req.query);
  const parsed = UpdateVehicleRecognitionSettingsBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { branchId } = params.data;
  const body = parsed.data;
  if (!(await branchExists(branchId))) {
    res.status(404).json({ error: "Branch not found" });
    return;
  }
  if (body.mediumConfidenceThreshold >= body.highConfidenceThreshold) {
    res.status(400).json({ error: "Medium confidence threshold must be lower than the high threshold." });
    return;
  }
  const calibrationNotes = body.calibrationNotes?.trim() || null;
  if (body.isCalibrated && (!calibrationNotes || calibrationNotes.length < 10)) {
    res.status(400).json({ error: "Add calibration notes from real camera testing before marking this branch calibrated." });
    return;
  }
  if (body.autoConfirmEnabled && !body.isCalibrated) {
    res.status(400).json({ error: "Automatic confirmation stays off until real-camera calibration is recorded." });
    return;
  }
  const user = res.locals.authUser as AuthenticatedUser;
  const [settings] = await db.insert(vehicleRecognitionSettingsTable).values({
    branchId,
    highConfidenceThreshold: String(body.highConfidenceThreshold),
    mediumConfidenceThreshold: String(body.mediumConfidenceThreshold),
    isCalibrated: body.isCalibrated,
    calibrationNotes,
    autoConfirmEnabled: body.autoConfirmEnabled,
    updatedBy: user.id,
  }).onConflictDoUpdate({
    target: vehicleRecognitionSettingsTable.branchId,
    set: {
      highConfidenceThreshold: String(body.highConfidenceThreshold),
      mediumConfidenceThreshold: String(body.mediumConfidenceThreshold),
      isCalibrated: body.isCalibrated,
      calibrationNotes,
      autoConfirmEnabled: body.autoConfirmEnabled,
      updatedBy: user.id,
      updatedAt: new Date(),
    },
  }).returning();
  res.json(UpdateVehicleRecognitionSettingsResponse.parse({
    branchId: settings.branchId,
    highConfidenceThreshold: Number(settings.highConfidenceThreshold),
    mediumConfidenceThreshold: Number(settings.mediumConfidenceThreshold),
    isCalibrated: settings.isCalibrated,
    calibrationNotes: settings.calibrationNotes,
    autoConfirmEnabled: settings.autoConfirmEnabled,
    updatedAt: settings.updatedAt.toISOString(),
  }));
});

router.get("/vehicle-recognition/compatible-services", async (req, res): Promise<void> => {
  if (!requireManager(res)) return;
  const parsed = ListRecognitionCompatibleServicesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { branchId, vehicleCategory } = parsed.data;
  if (!(await branchExists(branchId))) {
    res.status(404).json({ error: "Branch not found" });
    return;
  }
  const mappedType = vehicleCategory === "motorcycle" ? "motorcycle"
    : vehicleCategory === "car" ? "car"
      : vehicleCategory === "truck" || vehicleCategory === "bus" ? "commercial"
        : null;
  if (!mappedType) {
    res.json(ListRecognitionCompatibleServicesResponse.parse([]));
    return;
  }

  const [globalServices, localServices] = await Promise.all([
    db.select().from(washServicesTable).where(and(isNull(washServicesTable.branchId), eq(washServicesTable.isActive, true))),
    db.select().from(washServicesTable).where(and(eq(washServicesTable.branchId, branchId), eq(washServicesTable.isActive, true))),
  ]);
  const servicesByCode = new Map(globalServices.map((service) => [service.code, service]));
  for (const service of localServices) servicesByCode.set(service.code, service);
  const compatible = [...servicesByCode.values()]
    .filter((service) => service.vehicleTypes.includes(mappedType))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
    .map((service) => ({
      id: service.id,
      code: service.code,
      name: service.name,
      description: service.description,
      price: Number(service.pricingRules.find((rule) => rule.vehicleType === mappedType)?.price ?? service.price),
      vehicleType: mappedType,
      modes: service.modes,
      branchId: service.branchId,
    }));
  res.json(ListRecognitionCompatibleServicesResponse.parse(compatible));
});

export default router;
