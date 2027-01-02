import { Router, type IRouter } from "express";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import {
  CreateWashModelBody,
  GetLocationConfigurationParams,
  GetLocationConfigurationResponse,
  GetLocationServiceAssignmentsParams,
  GetLocationServiceAssignmentsResponse,
  ListWashModelsResponse,
  UpdateLocationConfigurationBody,
  UpdateLocationConfigurationParams,
  UpdateLocationConfigurationResponse,
  UpdateLocationServiceAssignmentsBody,
  UpdateLocationServiceAssignmentsParams,
  UpdateLocationServiceAssignmentsResponse,
  UpdateWashModelBody,
  UpdateWashModelParams,
  UpdateWashModelResponse,
} from "@workspace/api-zod";
import {
  db,
  devicesTable,
  appUsersTable,
  locationBaysTable,
  locationLanesTable,
  locationOperatingHoursTable,
  locationStatusHistoriesTable,
  locationServiceAssignmentsTable,
  locationWashModelsTable,
  locationZonesTable,
  locationsTable,
  platformWashModelsTable,
  serviceCatalogItemsTable,
  washModelsTable,
} from "@workspace/db";
import { requirePermission, type AccessContext } from "../lib/access-control";
import { modelRightMessage, serviceRightMessage, unauthorizedModels, unauthorizedServices } from "../lib/partnerRights";
import { incompatibleMessage, incompatibleServices } from "../lib/serviceCompatibility";
import { canManageLocation, recordTenancyAudit, visibleLocations } from "./tenancy";

const router: IRouter = Router();

function asDate(value: Date | string | null | undefined) {
  if (value == null) return null;
  return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}

function isCalendarDate(value: string | null | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function normalizeTime(value: string | null | undefined) {
  return value == null ? null : value.slice(0, 5);
}

function uniqueBy(values: string[]) {
  return new Set(values).size === values.length;
}

async function loadLocationConfiguration(locationId: string) {
  const [washModels, hours, zones, lanes, bays, statusHistory] = await Promise.all([
    db.select({
      id: locationWashModelsTable.id,
      washModelId: locationWashModelsTable.washModelId,
      modelCode: washModelsTable.modelCode,
      modelName: washModelsTable.modelName,
      enabled: locationWashModelsTable.enabled,
      effectiveFrom: locationWashModelsTable.effectiveFrom,
      effectiveTo: locationWashModelsTable.effectiveTo,
      status: locationWashModelsTable.status,
    })
      .from(locationWashModelsTable)
      .innerJoin(washModelsTable, eq(locationWashModelsTable.washModelId, washModelsTable.id))
      .where(eq(locationWashModelsTable.locationId, locationId))
      .orderBy(desc(locationWashModelsTable.effectiveFrom), asc(washModelsTable.modelName)),
    db.select().from(locationOperatingHoursTable)
      .where(and(
        eq(locationOperatingHoursTable.locationId, locationId),
        eq(locationOperatingHoursTable.status, "active"),
      ))
      .orderBy(asc(locationOperatingHoursTable.dayOfWeek), desc(locationOperatingHoursTable.effectiveFrom)),
    db.select().from(locationZonesTable)
      .where(eq(locationZonesTable.locationId, locationId))
      .orderBy(asc(locationZonesTable.zoneName)),
    db.select().from(locationLanesTable)
      .where(eq(locationLanesTable.locationId, locationId))
      .orderBy(asc(locationLanesTable.laneName)),
    db.select({
      id: locationBaysTable.id,
      zoneCode: locationZonesTable.zoneCode,
      bayCode: locationBaysTable.bayCode,
      bayName: locationBaysTable.bayName,
      bayType: locationBaysTable.bayType,
      washModelId: locationBaysTable.washModelId,
      machineId: locationBaysTable.machineId,
      status: locationBaysTable.status,
    })
      .from(locationBaysTable)
      .innerJoin(locationZonesTable, and(
        eq(locationBaysTable.zoneId, locationZonesTable.id),
        eq(locationBaysTable.locationId, locationZonesTable.locationId),
      ))
      .where(eq(locationBaysTable.locationId, locationId))
      .orderBy(asc(locationZonesTable.zoneName), asc(locationBaysTable.bayName)),
    db.select({
      id: locationStatusHistoriesTable.id,
      previousStatus: locationStatusHistoriesTable.previousStatus,
      nextStatus: locationStatusHistoriesTable.nextStatus,
      reason: locationStatusHistoriesTable.reason,
      changedBy: locationStatusHistoriesTable.changedBy,
      changedByName: appUsersTable.displayName,
      createdAt: locationStatusHistoriesTable.createdAt,
    })
      .from(locationStatusHistoriesTable)
      .leftJoin(appUsersTable, eq(locationStatusHistoriesTable.changedBy, appUsersTable.id))
      .where(eq(locationStatusHistoriesTable.locationId, locationId))
      .orderBy(desc(locationStatusHistoriesTable.createdAt))
      .limit(30),
  ]);

  const latestHours = new Map<number, (typeof hours)[number]>();
  for (const hour of hours) {
    if (!latestHours.has(hour.dayOfWeek)) latestHours.set(hour.dayOfWeek, hour);
  }

  return GetLocationConfigurationResponse.parse({
    locationId,
    washModels: washModels.map((item) => ({
      ...item,
      effectiveFrom: item.effectiveFrom,
      effectiveTo: item.effectiveTo,
    })),
    operatingHours: [...latestHours.values()].sort((a, b) => a.dayOfWeek - b.dayOfWeek).map((item) => ({
      id: item.id,
      dayOfWeek: item.dayOfWeek,
      opensAt: normalizeTime(item.opensAt),
      closesAt: normalizeTime(item.closesAt),
      isClosed: item.isClosed,
      effectiveFrom: item.effectiveFrom,
      effectiveTo: item.effectiveTo,
      status: item.status,
    })),
    zones: zones.map(({ id, zoneCode, zoneName, zoneType, status }) => ({ id, zoneCode, zoneName, zoneType, status })),
    lanes: lanes.map(({ id, laneCode, laneName, direction, status }) => ({ id, laneCode, laneName, direction, status })),
    bays,
    statusHistory,
  });
}

async function loadLocationServiceAssignments(locationId: string) {
  const assignments = await db.select({
    id: locationServiceAssignmentsTable.id,
    catalogItemId: serviceCatalogItemsTable.id,
    code: serviceCatalogItemsTable.code,
    itemType: serviceCatalogItemsTable.itemType,
    name: serviceCatalogItemsTable.name,
    description: serviceCatalogItemsTable.description,
    enabled: locationServiceAssignmentsTable.enabled,
    effectiveFrom: locationServiceAssignmentsTable.effectiveFrom,
    effectiveTo: locationServiceAssignmentsTable.effectiveTo,
    status: locationServiceAssignmentsTable.status,
    catalogStatus: serviceCatalogItemsTable.status,
  })
    .from(locationServiceAssignmentsTable)
    .innerJoin(serviceCatalogItemsTable, eq(locationServiceAssignmentsTable.catalogItemId, serviceCatalogItemsTable.id))
    .where(eq(locationServiceAssignmentsTable.locationId, locationId))
    .orderBy(desc(locationServiceAssignmentsTable.effectiveFrom), asc(serviceCatalogItemsTable.itemType), asc(serviceCatalogItemsTable.name));
  return GetLocationServiceAssignmentsResponse.parse({ locationId, assignments });
}

router.get(
  "/v1/tenancy/wash-models",
  requirePermission("tenancy.read"),
  async (_req, res, next): Promise<void> => {
    try {
      const rows = await db.select().from(washModelsTable).orderBy(asc(washModelsTable.modelName));
      res.json(ListWashModelsResponse.parse(rows));
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/tenancy/wash-models",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = CreateWashModelBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const [platformModel] = await db.select({ modelCode: platformWashModelsTable.modelCode })
        .from(platformWashModelsTable)
        .where(and(
          eq(platformWashModelsTable.modelCode, parsed.data.platformModelCode),
          eq(platformWashModelsTable.status, "active"),
          eq(platformWashModelsTable.approvalStatus, "approved"),
        ))
        .limit(1);
      if (!platformModel) {
        res.status(400).json({ error: "Chọn một mô hình nền tảng đang hoạt động." });
        return;
      }
      const [model] = await db.insert(washModelsTable).values({
        modelCode: parsed.data.modelCode.trim().toUpperCase(),
        platformModelCode: parsed.data.platformModelCode,
        modelName: parsed.data.modelName.trim(),
        description: parsed.data.description?.trim() ?? "",
      }).returning();
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
        "create",
        "wash_model",
        model.id,
        { modelCode: model.modelCode, platformModelCode: model.platformModelCode, modelName: model.modelName },
      );
      res.status(201).json(model);
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/v1/tenancy/wash-models/:id",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdateWashModelParams.safeParse(req.params);
      const parsed = UpdateWashModelBody.safeParse(req.body);
      if (!params.success || !parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
        res.status(400).json({ error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "No fields to update." });
        return;
      }
      const [before] = await db.select().from(washModelsTable)
        .where(eq(washModelsTable.id, params.data.id)).limit(1);
      if (!before) {
        res.status(404).json({ error: "Wash model not found." });
        return;
      }
      if (parsed.data.platformModelCode) {
        const [platformModel] = await db.select({ modelCode: platformWashModelsTable.modelCode })
          .from(platformWashModelsTable)
          .where(and(
            eq(platformWashModelsTable.modelCode, parsed.data.platformModelCode),
            eq(platformWashModelsTable.status, "active"),
            eq(platformWashModelsTable.approvalStatus, "approved"),
          ))
          .limit(1);
        if (!platformModel) {
          res.status(400).json({ error: "Chọn một mô hình nền tảng đang hoạt động." });
          return;
        }
      }
      if (parsed.data.status === "suspended" ||
          (parsed.data.platformModelCode && parsed.data.platformModelCode !== before.platformModelCode)) {
        const [activeAssignment] = await db.select({ id: locationWashModelsTable.id })
          .from(locationWashModelsTable)
          .where(and(
            eq(locationWashModelsTable.washModelId, before.id),
            eq(locationWashModelsTable.enabled, true),
            eq(locationWashModelsTable.status, "active"),
          ))
          .limit(1);
        if (activeAssignment) {
          res.status(409).json({ error: parsed.data.status === "suspended"
            ? "Tắt mô hình tại các trạm đang sử dụng trước khi tạm ngưng."
            : "Không thể đổi loại nền tảng khi mô hình còn được gắn vào trạm đang hoạt động." });
          return;
        }
      }
      const [model] = await db.update(washModelsTable)
        .set({
          ...parsed.data,
          modelName: parsed.data.modelName?.trim(),
          description: parsed.data.description?.trim(),
          updatedAt: new Date(),
        })
        .where(eq(washModelsTable.id, params.data.id))
        .returning();
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
        "update",
        "wash_model",
        model.id,
        { platformModelCode: model.platformModelCode, modelName: model.modelName, description: model.description, status: model.status },
        { platformModelCode: before.platformModelCode, modelName: before.modelName, description: before.description, status: before.status },
      );
      res.json(UpdateWashModelResponse.parse(model));
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/tenancy/locations/:locationId/configuration",
  requirePermission("tenancy.read"),
  async (req, res, next): Promise<void> => {
    try {
      const params = GetLocationConfigurationParams.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ error: params.error.message });
        return;
      }
      const context = res.locals.accessContext as AccessContext;
      const visible = await visibleLocations(context);
      if (!visible.some((location) => location.id === params.data.locationId)) {
        res.status(404).json({ error: "Location not found in the current scope.", code: "RESOURCE_NOT_FOUND" });
        return;
      }
      res.json(await loadLocationConfiguration(params.data.locationId));
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/tenancy/locations/:locationId/service-assignments",
  requirePermission("tenancy.read"),
  async (req, res, next): Promise<void> => {
    try {
      const params = GetLocationServiceAssignmentsParams.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ error: params.error.message });
        return;
      }
      const context = res.locals.accessContext as AccessContext;
      const visible = await visibleLocations(context);
      if (!visible.some((location) => location.id === params.data.locationId)) {
        res.status(404).json({ error: "Location not found in the current scope.", code: "RESOURCE_NOT_FOUND" });
        return;
      }
      res.json(await loadLocationServiceAssignments(params.data.locationId));
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/v1/tenancy/locations/:locationId/service-assignments",
  requirePermission("tenancy.write"),
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdateLocationServiceAssignmentsParams.safeParse(req.params);
      const parsed = UpdateLocationServiceAssignmentsBody.safeParse(req.body);
      if (!params.success || !parsed.success) {
        res.status(400).json({
          error: params.success ? parsed.error?.message ?? "Invalid service assignments." : params.error.message,
        });
        return;
      }
      const [location] = await db.select({
        id: locationsTable.id,
        partnerId: locationsTable.partnerId,
        brandId: locationsTable.brandId,
      }).from(locationsTable).where(eq(locationsTable.id, params.data.locationId)).limit(1);
      const context = res.locals.accessContext as AccessContext;
      if (!location || !await canManageLocation(context, location)) {
        res.status(404).json({ error: "Location not found in the current scope.", code: "RESOURCE_NOT_FOUND" });
        return;
      }

      const input = parsed.data.assignments;
      const assignmentKeys = input.map((item) => `${item.catalogItemId}:${asDate(item.effectiveFrom)}`);
      if (!uniqueBy(assignmentKeys) || input.some((item) =>
        !isCalendarDate(item.effectiveFrom) ||
        (item.effectiveTo && (
          !isCalendarDate(item.effectiveTo) || item.effectiveTo < item.effectiveFrom
        )),
      )) {
        res.status(400).json({ error: "Catalog assignments must be unique and have valid effective date ranges." });
        return;
      }
      const catalogIds = [...new Set(input.map((item) => item.catalogItemId))];
      const catalogItems = catalogIds.length
        ? await db.select().from(serviceCatalogItemsTable).where(inArray(serviceCatalogItemsTable.id, catalogIds))
        : [];
      const catalogById = new Map(catalogItems.map((item) => [item.id, item]));
      if (catalogItems.length !== catalogIds.length) {
        res.status(400).json({ error: "A selected service or amenity does not exist in the shared catalog." });
        return;
      }
      if (input.some((item) => item.enabled && (
        item.status === "suspended" || catalogById.get(item.catalogItemId)?.status !== "active"
      ))) {
        res.status(400).json({ error: "Only active shared catalog items can be enabled at a location." });
        return;
      }

      // A service the station already offers stays as it is; only a service being switched on is checked.
      const offered = new Set((await db.select({ id: locationServiceAssignmentsTable.catalogItemId }).from(locationServiceAssignmentsTable)
        .where(and(
          eq(locationServiceAssignmentsTable.locationId, location.id),
          eq(locationServiceAssignmentsTable.enabled, true),
          eq(locationServiceAssignmentsTable.status, "active"),
        ))).map((item) => item.id));
      const switchedOn = [...new Set(input.filter((item) => item.enabled && !offered.has(item.catalogItemId)
        && catalogById.get(item.catalogItemId)?.itemType === "service").map((item) => item.catalogItemId))];
      const refused = (await incompatibleServices(db, [{ locationId: location.id, serviceIds: switchedOn }])).get(location.id);
      if (refused) {
        res.status(409).json({ error: incompatibleMessage(refused.map((id) => catalogById.get(id)!.name)), code: "SERVICE_INCOMPATIBLE" });
        return;
      }
      const withoutRight = await unauthorizedServices(db, location, switchedOn);
      if (withoutRight.length) {
        res.status(409).json({ error: serviceRightMessage(withoutRight.map((id) => catalogById.get(id)!.name)), code: "PARTNER_SERVICE_NOT_AUTHORIZED" });
        return;
      }

      await db.transaction(async (tx) => {
        const currentAssignments = await tx.select().from(locationServiceAssignmentsTable)
          .where(eq(locationServiceAssignmentsTable.locationId, location.id));
        const includedAssignments = new Set(assignmentKeys);
        for (const current of currentAssignments) {
          const key = `${current.catalogItemId}:${current.effectiveFrom}`;
          if (!includedAssignments.has(key)) {
            await tx.update(locationServiceAssignmentsTable)
              .set({ enabled: false, status: "suspended", updatedAt: new Date() })
              .where(eq(locationServiceAssignmentsTable.id, current.id));
          }
        }
        for (const assignment of input) {
          await tx.insert(locationServiceAssignmentsTable).values({
            locationId: location.id,
            catalogItemId: assignment.catalogItemId,
            enabled: assignment.enabled,
            effectiveFrom: asDate(assignment.effectiveFrom)!,
            effectiveTo: asDate(assignment.effectiveTo),
            status: assignment.status ?? "active",
          }).onConflictDoUpdate({
            target: [
              locationServiceAssignmentsTable.locationId,
              locationServiceAssignmentsTable.catalogItemId,
              locationServiceAssignmentsTable.effectiveFrom,
            ],
            set: {
              enabled: assignment.enabled,
              effectiveTo: asDate(assignment.effectiveTo),
              status: assignment.status ?? "active",
              updatedAt: new Date(),
            },
          });
        }
      });

      await recordTenancyAudit(
        context,
        "update",
        "location_service_assignments",
        location.id,
        { assignments: input.length, enabled: input.filter((item) => item.enabled).length },
      );
      res.json(UpdateLocationServiceAssignmentsResponse.parse(await loadLocationServiceAssignments(location.id)));
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/v1/tenancy/locations/:locationId/configuration",
  requirePermission("tenancy.write"),
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdateLocationConfigurationParams.safeParse(req.params);
      const parsed = UpdateLocationConfigurationBody.safeParse(req.body);
      if (!params.success || !parsed.success) {
        res.status(400).json({
          error: params.success ? parsed.error?.message ?? "Invalid location configuration." : params.error.message,
        });
        return;
      }
      const [location] = await db.select({
        id: locationsTable.id,
        partnerId: locationsTable.partnerId,
        brandId: locationsTable.brandId,
        legacyBranchId: locationsTable.legacyBranchId,
      }).from(locationsTable).where(eq(locationsTable.id, params.data.locationId)).limit(1);
      const context = res.locals.accessContext as AccessContext;
      if (!location || !await canManageLocation(context, location)) {
        res.status(404).json({ error: "Location not found in the current scope.", code: "RESOURCE_NOT_FOUND" });
        return;
      }

      const input = parsed.data;
      const hoursByDay = new Set(input.operatingHours.map((item) => item.dayOfWeek));
      const normalizedZoneCodes = input.zones.map((item) => item.zoneCode.trim().toUpperCase());
      const normalizedLaneCodes = input.lanes.map((item) => item.laneCode.trim().toUpperCase());
      const normalizedBayCodes = input.bays.map((item) => item.bayCode.trim().toUpperCase());
      const normalizedModelAssignments = input.washModels.map((item) =>
        `${item.washModelId}:${asDate(item.effectiveFrom)}`,
      );

      if (
        hoursByDay.size !== 7 ||
        ![0, 1, 2, 3, 4, 5, 6].every((day) => hoursByDay.has(day)) ||
        !uniqueBy(normalizedZoneCodes) ||
        !uniqueBy(normalizedLaneCodes) ||
        !uniqueBy(normalizedBayCodes) ||
        !uniqueBy(normalizedModelAssignments)
      ) {
        res.status(400).json({ error: "Day-of-week, location codes, and effective wash-model assignments must be unique." });
        return;
      }
      for (const hour of input.operatingHours) {
        const opensAt = hour.opensAt ?? null;
        const closesAt = hour.closesAt ?? null;
        if (
          (hour.isClosed && (opensAt !== null || closesAt !== null)) ||
          (!hour.isClosed && (!opensAt || !closesAt || opensAt === closesAt)) ||
          (asDate(hour.effectiveTo) && asDate(hour.effectiveTo)! < asDate(hour.effectiveFrom)!)
        ) {
          res.status(400).json({ error: "Each operating day needs valid opening times and an effective date range." });
          return;
        }
      }
      if (input.washModels.some((item) => asDate(item.effectiveTo) && asDate(item.effectiveTo)! < asDate(item.effectiveFrom)!)) {
        res.status(400).json({ error: "Wash-model effective end dates cannot precede their start dates." });
        return;
      }

      const modelIds = [...new Set([
        ...input.washModels.map((item) => item.washModelId),
        ...input.bays.flatMap((item) => item.washModelId ? [item.washModelId] : []),
      ])];
      const models = modelIds.length
        ? await db.select().from(washModelsTable).where(inArray(washModelsTable.id, modelIds))
        : [];
      const modelsById = new Map(models.map((item) => [item.id, item]));
      if (models.length !== modelIds.length) {
        res.status(400).json({ error: "A selected wash model no longer exists." });
        return;
      }
      const enabledModelIds = new Set(input.washModels
        .filter((item) => item.enabled && item.status !== "suspended" && modelsById.get(item.washModelId)?.status === "active")
        .map((item) => item.washModelId));
      // A model the station already runs stays; only a model being switched on needs the partner's permission.
      const running = new Set((await db.select({ id: locationWashModelsTable.washModelId }).from(locationWashModelsTable)
        .where(and(
          eq(locationWashModelsTable.locationId, location.id),
          eq(locationWashModelsTable.enabled, true),
          eq(locationWashModelsTable.status, "active"),
        ))).map((item) => item.id));
      const withoutRight = await unauthorizedModels(db, location, [...enabledModelIds].filter((id) => !running.has(id)));
      if (withoutRight.length) {
        res.status(409).json({ error: modelRightMessage(withoutRight.map((model) => model.name)), code: "PARTNER_MODEL_NOT_AUTHORIZED" });
        return;
      }
      if (input.bays.some((item) => item.washModelId && !enabledModelIds.has(item.washModelId))) {
        res.status(400).json({ error: "A bay can only use a wash model enabled at this location." });
        return;
      }

      const zoneCodes = new Set(normalizedZoneCodes);
      if (input.bays.some((bay) =>
        !zoneCodes.has(bay.zoneCode.trim().toUpperCase()) ||
        !input.zones.some((zone) => zone.zoneCode.trim().toUpperCase() === bay.zoneCode.trim().toUpperCase() && zone.status === "active"),
      )) {
        res.status(400).json({ error: "Each bay must belong to an active zone in this location." });
        return;
      }

      const zoneIds = input.zones.flatMap((item) => item.id ? [item.id] : []);
      const laneIds = input.lanes.flatMap((item) => item.id ? [item.id] : []);
      const bayIds = input.bays.flatMap((item) => item.id ? [item.id] : []);
      const hourIds = input.operatingHours.flatMap((item) => item.id ? [item.id] : []);
      const [knownZones, knownLanes, knownBays] = await Promise.all([
        zoneIds.length ? db.select({ id: locationZonesTable.id }).from(locationZonesTable)
          .where(and(eq(locationZonesTable.locationId, location.id), inArray(locationZonesTable.id, zoneIds))) : [],
        laneIds.length ? db.select({ id: locationLanesTable.id }).from(locationLanesTable)
          .where(and(eq(locationLanesTable.locationId, location.id), inArray(locationLanesTable.id, laneIds))) : [],
        bayIds.length ? db.select({ id: locationBaysTable.id }).from(locationBaysTable)
          .where(and(eq(locationBaysTable.locationId, location.id), inArray(locationBaysTable.id, bayIds))) : [],
      ]);
      const knownHours = hourIds.length
        ? await db.select({ id: locationOperatingHoursTable.id, dayOfWeek: locationOperatingHoursTable.dayOfWeek })
          .from(locationOperatingHoursTable)
          .where(and(eq(locationOperatingHoursTable.locationId, location.id), inArray(locationOperatingHoursTable.id, hourIds)))
        : [];
      if (
        knownZones.length !== zoneIds.length ||
        knownLanes.length !== laneIds.length ||
        knownBays.length !== bayIds.length ||
        knownHours.length !== hourIds.length ||
        input.operatingHours.some((hour) => hour.id && !knownHours.some((existing) => existing.id === hour.id && existing.dayOfWeek === hour.dayOfWeek))
      ) {
        res.status(400).json({ error: "Configuration item IDs must belong to the selected location." });
        return;
      }

      const machineIds = [...new Set(input.bays.flatMap((item) => item.machineId ? [item.machineId] : []))];
      if (machineIds.length) {
        if (!location.legacyBranchId) {
          res.status(400).json({ error: "Link a legacy branch before assigning hardware to a bay." });
          return;
        }
        const machines = await db.select({ id: devicesTable.id })
          .from(devicesTable)
          .where(and(
            eq(devicesTable.branchId, location.legacyBranchId),
            inArray(devicesTable.id, machineIds),
          ));
        if (machines.length !== machineIds.length) {
          res.status(400).json({ error: "Hardware must belong to this location's linked branch." });
          return;
        }
      }

      await db.transaction(async (tx) => {
        const currentAssignments = await tx.select().from(locationWashModelsTable)
          .where(eq(locationWashModelsTable.locationId, location.id));
        const includedAssignments = new Set(normalizedModelAssignments);
        for (const current of currentAssignments) {
          const key = `${current.washModelId}:${current.effectiveFrom}`;
          if (!includedAssignments.has(key)) {
            await tx.update(locationWashModelsTable)
              .set({ enabled: false, status: "suspended", updatedAt: new Date() })
              .where(eq(locationWashModelsTable.id, current.id));
          }
        }
        for (const assignment of input.washModels) {
          if (assignment.enabled && assignment.status !== "suspended" && modelsById.get(assignment.washModelId)?.status !== "active") {
            throw new Error(`Wash model ${assignment.washModelId} is suspended and cannot be enabled.`);
          }
          const effectiveFrom = asDate(assignment.effectiveFrom)!;
          const existingAssignment = currentAssignments.find((current) =>
            current.washModelId === assignment.washModelId &&
            current.effectiveFrom === effectiveFrom,
          );
          const assignmentStatus = assignment.enabled && assignment.status !== "suspended"
            ? "active"
            : existingAssignment?.assignmentStatus === "active"
              ? "suspended"
              : existingAssignment?.assignmentStatus ?? "draft";
          await tx.insert(locationWashModelsTable).values({
            locationId: location.id,
            washModelId: assignment.washModelId,
            enabled: assignment.enabled,
            effectiveFrom,
            effectiveTo: asDate(assignment.effectiveTo),
            status: assignment.status ?? "active",
            assignmentStatus,
          }).onConflictDoUpdate({
            target: [
              locationWashModelsTable.locationId,
              locationWashModelsTable.washModelId,
              locationWashModelsTable.effectiveFrom,
            ],
            set: {
              enabled: assignment.enabled,
              effectiveTo: asDate(assignment.effectiveTo),
              status: assignment.status ?? "active",
              assignmentStatus,
              updatedAt: new Date(),
            },
          });
        }

        for (const hour of input.operatingHours) {
          const effectiveFrom = asDate(hour.effectiveFrom)!;
          const existingOpenEnded = await tx.select().from(locationOperatingHoursTable)
            .where(and(
              eq(locationOperatingHoursTable.locationId, location.id),
              eq(locationOperatingHoursTable.dayOfWeek, hour.dayOfWeek),
              eq(locationOperatingHoursTable.status, "active"),
            ))
            .orderBy(desc(locationOperatingHoursTable.effectiveFrom))
            .limit(1);
          const previous = existingOpenEnded[0];
          if (previous && previous.effectiveFrom > effectiveFrom) {
            throw new Error("An operating schedule cannot be backdated over a newer active schedule.");
          }
          if (previous && previous.effectiveFrom < effectiveFrom && previous.effectiveTo == null) {
            const endDate = new Date(`${effectiveFrom}T00:00:00.000Z`);
            endDate.setUTCDate(endDate.getUTCDate() - 1);
            await tx.update(locationOperatingHoursTable)
              .set({ effectiveTo: endDate.toISOString().slice(0, 10), updatedAt: new Date() })
              .where(eq(locationOperatingHoursTable.id, previous.id));
          }
          await tx.insert(locationOperatingHoursTable).values({
            locationId: location.id,
            dayOfWeek: hour.dayOfWeek,
            opensAt: hour.opensAt ?? null,
            closesAt: hour.closesAt ?? null,
            isClosed: hour.isClosed,
            effectiveFrom,
            effectiveTo: asDate(hour.effectiveTo),
            status: hour.status ?? "active",
          }).onConflictDoUpdate({
            target: [
              locationOperatingHoursTable.locationId,
              locationOperatingHoursTable.dayOfWeek,
              locationOperatingHoursTable.effectiveFrom,
            ],
            set: {
              opensAt: hour.opensAt ?? null,
              closesAt: hour.closesAt ?? null,
              isClosed: hour.isClosed,
              effectiveTo: asDate(hour.effectiveTo),
              status: hour.status ?? "active",
              updatedAt: new Date(),
            },
          });
        }

        const currentZones = await tx.select().from(locationZonesTable)
          .where(eq(locationZonesTable.locationId, location.id));
        const finalZoneIds = new Set<string>();
        for (const zone of input.zones) {
          const values = {
            zoneCode: zone.zoneCode.trim().toUpperCase(),
            zoneName: zone.zoneName.trim(),
            zoneType: zone.zoneType.trim(),
            status: zone.status,
            updatedAt: new Date(),
          };
          if (zone.id) {
            const [updated] = await tx.update(locationZonesTable).set(values)
              .where(and(eq(locationZonesTable.id, zone.id), eq(locationZonesTable.locationId, location.id)))
              .returning({ id: locationZonesTable.id });
            finalZoneIds.add(updated.id);
          } else {
            const [created] = await tx.insert(locationZonesTable).values({
              locationId: location.id,
              ...values,
            }).onConflictDoUpdate({
              target: [locationZonesTable.locationId, locationZonesTable.zoneCode],
              set: values,
            }).returning({ id: locationZonesTable.id });
            finalZoneIds.add(created.id);
          }
        }
        for (const current of currentZones) {
          if (!finalZoneIds.has(current.id)) {
            await tx.update(locationZonesTable)
              .set({ status: "suspended", updatedAt: new Date() })
              .where(eq(locationZonesTable.id, current.id));
          }
        }

        const currentLanes = await tx.select().from(locationLanesTable)
          .where(eq(locationLanesTable.locationId, location.id));
        const finalLaneIds = new Set<string>();
        for (const lane of input.lanes) {
          const values = {
            laneCode: lane.laneCode.trim().toUpperCase(),
            laneName: lane.laneName.trim(),
            direction: lane.direction,
            status: lane.status,
            updatedAt: new Date(),
          };
          if (lane.id) {
            const [updated] = await tx.update(locationLanesTable).set(values)
              .where(and(eq(locationLanesTable.id, lane.id), eq(locationLanesTable.locationId, location.id)))
              .returning({ id: locationLanesTable.id });
            finalLaneIds.add(updated.id);
          } else {
            const [created] = await tx.insert(locationLanesTable).values({
              locationId: location.id,
              ...values,
            }).onConflictDoUpdate({
              target: [locationLanesTable.locationId, locationLanesTable.laneCode],
              set: values,
            }).returning({ id: locationLanesTable.id });
            finalLaneIds.add(created.id);
          }
        }
        for (const current of currentLanes) {
          if (!finalLaneIds.has(current.id)) {
            await tx.update(locationLanesTable)
              .set({ status: "suspended", updatedAt: new Date() })
              .where(eq(locationLanesTable.id, current.id));
          }
        }

        const savedZones = await tx.select({
          id: locationZonesTable.id,
          zoneCode: locationZonesTable.zoneCode,
        }).from(locationZonesTable).where(eq(locationZonesTable.locationId, location.id));
        const zoneIdByCode = new Map(savedZones.map((item) => [item.zoneCode, item.id]));
        const currentBays = await tx.select().from(locationBaysTable)
          .where(eq(locationBaysTable.locationId, location.id));
        const finalBayIds = new Set<string>();
        for (const bay of input.bays) {
          const zoneId = zoneIdByCode.get(bay.zoneCode.trim().toUpperCase());
          if (!zoneId) throw new Error("A selected bay zone could not be resolved.");
          const values = {
            zoneId,
            bayCode: bay.bayCode.trim().toUpperCase(),
            bayName: bay.bayName.trim(),
            bayType: bay.bayType,
            washModelId: bay.washModelId,
            machineId: bay.machineId,
            status: bay.status,
            updatedAt: new Date(),
          };
          if (bay.id) {
            const [updated] = await tx.update(locationBaysTable).set(values)
              .where(and(eq(locationBaysTable.id, bay.id), eq(locationBaysTable.locationId, location.id)))
              .returning({ id: locationBaysTable.id });
            finalBayIds.add(updated.id);
          } else {
            const [created] = await tx.insert(locationBaysTable).values({
              locationId: location.id,
              ...values,
            }).onConflictDoUpdate({
              target: [locationBaysTable.locationId, locationBaysTable.bayCode],
              set: values,
            }).returning({ id: locationBaysTable.id });
            finalBayIds.add(created.id);
          }
        }
        for (const current of currentBays) {
          if (!finalBayIds.has(current.id)) {
            await tx.update(locationBaysTable)
              .set({ status: "suspended", updatedAt: new Date() })
              .where(eq(locationBaysTable.id, current.id));
          }
        }
      });

      await recordTenancyAudit(
        context,
        "update",
        "location_configuration",
        location.id,
        {
          washModels: input.washModels.length,
          operatingDays: input.operatingHours.length,
          zones: input.zones.length,
          lanes: input.lanes.length,
          bays: input.bays.length,
        },
      );
      res.json(UpdateLocationConfigurationResponse.parse(await loadLocationConfiguration(location.id)));
    } catch (error) {
      if (error instanceof Error && (
        error.message.includes("cannot be") ||
        error.message.includes("could not be resolved")
      )) {
        res.status(400).json({ error: error.message });
        return;
      }
      next(error);
    }
  },
);

export default router;
