import { Router, type IRouter, type Response } from "express";
import { and, asc, desc, eq, inArray, type SQL } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import {
  auditLogsTable,
  db,
  deviceCredentialsTable,
  machineCommandsTable,
  deviceEventsTable,
  deviceMaintenanceTable,
  devicesTable,
  deviceModelsTable,
  deviceTypesTable,
  equipmentManufacturersTable,
  locationsTable,
  washBoxesTable,
} from "@workspace/db";
import {
  CreateDeviceBody,
  CreateDeviceMaintenanceBody,
  GetDeviceParams,
  GetDeviceResponse,
  GetDeviceTelemetryParams,
  GetDeviceTelemetryResponse,
  ListDeviceEventsParams,
  ListDeviceEventsResponse,
  ListDeviceEventsResponseItem,
  ListDeviceMaintenanceResponse,
  ListDeviceMaintenanceResponseItem,
  ListDevicesResponse,
  ReportDeviceIssueBody,
  ReportDeviceIssueParams,
  RestartDeviceBody,
  SimulateDeviceStatusBody,
  SimulateDeviceStatusParams,
  UpdateDeviceBody,
  UpdateDeviceResponse,
  UpdateDeviceMaintenanceBody,
  UpdateDeviceMaintenanceParams,
  UpdateDeviceMaintenanceResponse,
  ListDevicesQueryParams,
  ListDeviceMaintenanceQueryParams,
  CreateDeviceCredentialBody,
  CreateMachineCommandBody,
} from "@workspace/api-zod";
import { withConnection } from "../lib/deviceConnection";
import { commandBlocked, MOVING_COMMANDS } from "../lib/deviceGateway";
import { formatDeviceToken, hashDeviceSecret, newDeviceSecret, tokenPrefix } from "../lib/deviceTokens";
import { commandView } from "./deviceApi";
import {
  hasBranchAccess,
  hasBranchPermission,
  requirePermission,
  type AccessContext,
} from "../lib/access-control";

const router: IRouter = Router();
router.use(requirePermission("devices.read"));

function accessContext(res: Response) {
  return res.locals.accessContext as AccessContext;
}

function parseDevice(d: typeof devicesTable.$inferSelect) {
  return {
    ...d,
    lastOnline: d.lastOnline?.toISOString() ?? null,
    installedAt: d.installedAt?.toISOString() ?? null,
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
    pressure: d.pressure == null ? null : Number(d.pressure),
    temperature: d.temperature == null ? null : Number(d.temperature),
    flowRate: d.flowRate == null ? null : Number(d.flowRate),
  };
}

function parseEvent(event: typeof deviceEventsTable.$inferSelect) {
  return { ...event, createdAt: event.createdAt.toISOString() };
}

function parseMaintenance(item: typeof deviceMaintenanceTable.$inferSelect) {
  return {
    ...item,
    scheduledAt: item.scheduledAt.toISOString(),
    startedAt: item.startedAt?.toISOString() ?? null,
    completedAt: item.completedAt?.toISOString() ?? null,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  };
}

function canReadDevice(context: AccessContext, branchId: number) {
  return hasBranchAccess(context, branchId) && hasBranchPermission(context, branchId, "devices.read");
}

function canManageDevice(context: AccessContext, branchId: number) {
  return hasBranchAccess(context, branchId) && hasBranchPermission(context, branchId, "devices.manage");
}

async function getScopedDevice(id: number, context: AccessContext, permission: "devices.read" | "devices.manage") {
  const [device] = await db.select().from(devicesTable).where(eq(devicesTable.id, id)).limit(1);
  if (!device) return null;
  const allowed = permission === "devices.manage"
    ? canManageDevice(context, device.branchId)
    : canReadDevice(context, device.branchId);
  return allowed ? device : null;
}

/** Who changed which device. Payloads and keys stay out: the log only says what kind of change it was. */
async function recordDeviceAudit(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  context: AccessContext,
  device: { id: number; branchId: number },
  action: string,
  afterData: Record<string, unknown>,
  beforeData: Record<string, unknown> | null = null,
) {
  const [location] = await tx.select({ id: locationsTable.id, partnerId: locationsTable.partnerId }).from(locationsTable)
    .where(eq(locationsTable.legacyBranchId, device.branchId)).limit(1);
  await tx.insert(auditLogsTable).values({
    userId: context.user.id,
    portalType: context.isPlatformAdmin ? "super_admin"
      : context.roles.some((role) => /^(partner_|organization_admin$|brand_manager$)/.test(role)) ? "partner" : "staff",
    locationId: location?.id ?? null,
    partnerId: location?.partnerId ?? null,
    action,
    module: "devices",
    entityType: "device",
    entityId: String(device.id),
    beforeData,
    afterData,
  });
}

/** A catalog model names the type, maker and model, so the device carries the same words as the catalog. */
async function catalogModel(code: string | null | undefined, held: string | null = null) {
  if (!code) return { values: {} };
  const [found] = await db.select({
    model: deviceModelsTable.name, status: deviceModelsTable.status, deviceType: deviceTypesTable.name, deviceTypeCode: deviceTypesTable.code, manufacturer: equipmentManufacturersTable.name,
  }).from(deviceModelsTable)
    .innerJoin(deviceTypesTable, eq(deviceTypesTable.code, deviceModelsTable.deviceTypeCode))
    .innerJoin(equipmentManufacturersTable, eq(equipmentManufacturersTable.code, deviceModelsTable.manufacturerCode))
    .where(eq(deviceModelsTable.code, code)).limit(1);
  if (!found || (found.status !== "active" && code !== held)) return { error: "Mẫu thiết bị không tồn tại hoặc đã ngừng dùng." };
  return { values: { deviceType: found.deviceType, deviceTypeCode: found.deviceTypeCode, manufacturer: found.manufacturer, model: found.model } };
}

const auditedDeviceFields = ["boxId", "deviceModelCode", "deviceType", "iotTopic", "status", "manufacturer", "model", "serialNumber", "firmwareVersion", "installedAt"] as const;

router.get("/devices", async (req, res): Promise<void> => {
  const parsed = ListDevicesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const context = accessContext(res);
  if (parsed.data.branchId && !canReadDevice(context, parsed.data.branchId)) {
    res.status(404).json({ error: "Resource not found." });
    return;
  }
  const branchIds = context.isPlatformAdmin
    ? undefined
    : context.allowedBranchIds.filter((id) => hasBranchPermission(context, id, "devices.read"));
  if (branchIds && !branchIds.length) {
    res.json([]);
    return;
  }
  const conditions = [
    parsed.data.branchId ? eq(devicesTable.branchId, parsed.data.branchId) : undefined,
    branchIds ? inArray(devicesTable.branchId, branchIds) : undefined,
  ].filter((condition): condition is SQL => condition !== undefined);
  const rows = (await withConnection(db, await db.select().from(devicesTable)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(asc(devicesTable.branchId), asc(devicesTable.id))))
    .filter((device) => !parsed.data.status || device.status === parsed.data.status);
  const needle = parsed.data.search?.trim().toLowerCase();
  res.json(ListDevicesResponse.parse(rows.filter((device) => !needle || [
    device.deviceType, device.iotTopic, device.manufacturer, device.model, device.serialNumber,
  ].some((field) => field?.toLowerCase().includes(needle))).map(parseDevice)));
});

router.post("/devices", requirePermission("devices.manage"), async (req, res): Promise<void> => {
  const parsed = CreateDeviceBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const context = accessContext(res);
  if (!canManageDevice(context, parsed.data.branchId)) {
    res.status(404).json({ error: "Resource not found." });
    return;
  }
  if (parsed.data.boxId != null) {
    const [box] = await db.select({ id: washBoxesTable.id }).from(washBoxesTable)
      .where(and(eq(washBoxesTable.id, parsed.data.boxId), eq(washBoxesTable.branchId, parsed.data.branchId))).limit(1);
    if (!box) {
      res.status(400).json({ error: "Buồng rửa không thuộc địa điểm đã chọn." });
      return;
    }
  }
  const fromCatalog = await catalogModel(parsed.data.deviceModelCode);
  if (fromCatalog.error) {
    res.status(400).json({ error: fromCatalog.error });
    return;
  }
  try {
    const created = await db.transaction(async (tx) => {
      const [device] = await tx.insert(devicesTable).values({
        branchId: parsed.data.branchId,
        boxId: parsed.data.boxId ?? null,
        deviceType: parsed.data.deviceType,
        iotTopic: parsed.data.iotTopic,
        status: "offline",
        manufacturer: parsed.data.manufacturer ?? "",
        model: parsed.data.model ?? "",
        serialNumber: parsed.data.serialNumber ?? null,
        firmwareVersion: parsed.data.firmwareVersion ?? "",
        installedAt: parsed.data.installedAt ? new Date(parsed.data.installedAt) : null,
        configuration: parsed.data.configuration ?? {},
        deviceModelCode: parsed.data.deviceModelCode ?? null,
        ...fromCatalog.values,
      }).returning();
      await tx.insert(deviceEventsTable).values({
        deviceId: device!.id,
        branchId: device!.branchId,
        eventType: "registered",
        message: "Đã đăng ký thiết bị vào danh mục.",
        actorId: context.user.id,
      });
      await recordDeviceAudit(tx, context, device!, "create", {
        deviceType: device!.deviceType, manufacturer: device!.manufacturer, model: device!.model, serialNumber: device!.serialNumber,
      });
      return device!;
    });
    res.status(201).json(GetDeviceResponse.parse(parseDevice(created)));
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
      res.status(409).json({ error: "Số serial này đã được đăng ký." });
      return;
    }
    throw error;
  }
});

router.get("/devices/:id", async (req, res): Promise<void> => {
  const params = GetDeviceParams.safeParse(req.params);
  if (!params.success || !Number.isSafeInteger(params.data.id) || params.data.id <= 0) {
    res.status(400).json({ error: "Mã thiết bị không hợp lệ." });
    return;
  }
  const device = await getScopedDevice(params.data.id, accessContext(res), "devices.read");
  if (!device) {
    res.status(404).json({ error: "Resource not found." });
    return;
  }
  res.json(GetDeviceResponse.parse(parseDevice((await withConnection(db, [device]))[0]!)));
});

router.patch("/devices/:id", requirePermission("devices.manage"), async (req, res): Promise<void> => {
  const params = GetDeviceParams.safeParse(req.params);
  const parsed = UpdateDeviceBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: "Mã thiết bị không hợp lệ." });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!Object.keys(parsed.data).length) {
    res.status(400).json({ error: "Cần ít nhất một trường để cập nhật." });
    return;
  }
  const id = params.data.id;
  const context = accessContext(res);
  const existing = await getScopedDevice(id, context, "devices.manage");
  if (!existing) {
    res.status(404).json({ error: "Resource not found." });
    return;
  }
  if (parsed.data.boxId != null) {
    const [box] = await db.select({ id: washBoxesTable.id }).from(washBoxesTable)
      .where(and(eq(washBoxesTable.id, parsed.data.boxId), eq(washBoxesTable.branchId, existing.branchId))).limit(1);
    if (!box) {
      res.status(400).json({ error: "Buồng rửa không thuộc địa điểm thiết bị." });
      return;
    }
  }
  const fromCatalog = await catalogModel(parsed.data.deviceModelCode, existing.deviceModelCode);
  if (fromCatalog.error) {
    res.status(400).json({ error: fromCatalog.error });
    return;
  }
  try {
    const device = await db.transaction(async (tx) => {
      const [updated] = await tx.update(devicesTable).set({
        ...parsed.data,
        ...fromCatalog.values,
        installedAt: parsed.data.installedAt === undefined ? undefined : parsed.data.installedAt,
        boxId: parsed.data.boxId,
        updatedAt: new Date(),
      }).where(eq(devicesTable.id, id)).returning();
      if (!updated) return null;
      await tx.insert(deviceEventsTable).values({
        deviceId: id,
        branchId: updated.branchId,
        eventType: "configuration_updated",
        message: "Cấu hình hoặc thông tin thiết bị đã được cập nhật.",
        actorId: context.user.id,
      });
      const changed = auditedDeviceFields.filter((field) => String(existing[field] ?? "") !== String(updated[field] ?? ""));
      const configurationChanged = JSON.stringify(existing.configuration ?? {}) !== JSON.stringify(updated.configuration ?? {});
      await recordDeviceAudit(tx, context, updated, "update",
        { ...Object.fromEntries(changed.map((field) => [field, updated[field]])), configurationChanged },
        Object.fromEntries(changed.map((field) => [field, existing[field]])));
      return updated;
    });
    if (!device) {
      res.status(404).json({ error: "Resource not found." });
      return;
    }
    res.json(UpdateDeviceResponse.parse(parseDevice(device)));
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
      res.status(409).json({ error: "Số serial này đã được đăng ký." });
      return;
    }
    throw error;
  }
});

router.post("/devices/:id/restart", requirePermission("devices.manage"), async (req, res): Promise<void> => {
  const params = GetDeviceParams.safeParse(req.params);
  const parsed = RestartDeviceBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: "Mã thiết bị không hợp lệ." });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (process.env.NODE_ENV !== "development") {
    res.status(503).json({ error: "Gateway thiết bị chưa được cấu hình; không có lệnh nào được gửi." });
    return;
  }
  const id = params.data.id;
  const context = accessContext(res);
  const device = await getScopedDevice(id, context, "devices.manage");
  if (!device) {
    res.status(404).json({ error: "Resource not found." });
    return;
  }
  const result = await db.transaction(async (tx) => {
    const [event] = await tx.insert(deviceEventsTable).values({
      deviceId: id,
      branchId: device.branchId,
      eventType: "command",
      message: "Đã ghi nhận yêu cầu khôi phục mô phỏng; không gửi lệnh tới phần cứng.",
      details: { command: "restart", result: "simulated_only" },
      source: "development_simulation",
      simulated: true,
      idempotencyKey: parsed.data.idempotencyKey,
      actorId: context.user.id,
    }).onConflictDoNothing().returning();
    if (event) return { event, replay: false };
    const [previous] = await tx.select().from(deviceEventsTable)
      .where(eq(deviceEventsTable.idempotencyKey, parsed.data.idempotencyKey)).limit(1);
    return { event: previous ?? null, replay: true };
  });
  if (!result.event) {
    res.status(409).json({ error: "Không thể xác nhận kết quả yêu cầu." });
    return;
  }
  if (result.event.deviceId !== id || result.event.eventType !== "command") {
    res.status(409).json({ error: "Idempotency key đã được dùng cho thao tác khác." });
    return;
  }
  res.status(result.replay ? 200 : 201).json(ListDeviceEventsResponseItem.parse(parseEvent(result.event)));
});

router.post("/devices/:id/simulate-status", requirePermission("devices.manage"), async (req, res): Promise<void> => {
  const params = SimulateDeviceStatusParams.safeParse(req.params);
  const parsed = SimulateDeviceStatusBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: "Mã thiết bị không hợp lệ." });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (process.env.NODE_ENV !== "development") {
    res.status(503).json({ error: "Chỉ môi trường phát triển mới cho phép mô phỏng trạng thái thiết bị." });
    return;
  }
  const context = accessContext(res);
  const device = await getScopedDevice(params.data.id, context, "devices.manage");
  if (!device) {
    res.status(404).json({ error: "Resource not found." });
    return;
  }
  const result = await db.transaction(async (tx) => {
    const [previous] = await tx.select().from(deviceEventsTable)
      .where(eq(deviceEventsTable.idempotencyKey, parsed.data.idempotencyKey)).limit(1);
    if (previous) return { event: previous, replay: true };

    const now = new Date();
    const [event] = await tx.insert(deviceEventsTable).values({
      deviceId: device.id,
      branchId: device.branchId,
      eventType: "status_simulation",
      severity: parsed.data.status === "error" ? "error" : "info",
      message: `Đã mô phỏng trạng thái thiết bị: ${parsed.data.status}.`,
      details: { status: parsed.data.status },
      source: "development_simulation",
      simulated: true,
      idempotencyKey: parsed.data.idempotencyKey,
      actorId: context.user.id,
    }).onConflictDoNothing().returning();
    if (!event) {
      const [duplicate] = await tx.select().from(deviceEventsTable)
        .where(eq(deviceEventsTable.idempotencyKey, parsed.data.idempotencyKey)).limit(1);
      return { event: duplicate ?? null, replay: true };
    }
    const [updated] = await tx.update(devicesTable).set({
      status: parsed.data.status,
      lastOnline: parsed.data.status === "online" ? now : device.lastOnline,
      updatedAt: now,
    }).where(eq(devicesTable.id, device.id)).returning({ id: devicesTable.id });
    if (!updated) throw new Error("Device disappeared while recording simulated status.");
    return { event, replay: false };
  });
  if (!result.event || result.event.deviceId !== device.id ||
    result.event.eventType !== "status_simulation" ||
    (result.event.details as Record<string, unknown>).status !== parsed.data.status) {
    res.status(409).json({ error: "Idempotency key đã được dùng cho thao tác khác." });
    return;
  }
  res.status(result.replay ? 200 : 201).json(ListDeviceEventsResponseItem.parse(parseEvent(result.event)));
});

router.post("/devices/:id/issues", requirePermission("devices.manage"), async (req, res): Promise<void> => {
  const params = ReportDeviceIssueParams.safeParse(req.params);
  const parsed = ReportDeviceIssueBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: "Mã thiết bị không hợp lệ." });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const context = accessContext(res);
  const device = await getScopedDevice(params.data.id, context, "devices.manage");
  if (!device) {
    res.status(404).json({ error: "Resource not found." });
    return;
  }
  const event = await db.transaction(async (tx) => {
    const now = new Date();
    const nextStatus = parsed.data.severity === "warning" ? device.status : "error";
    await tx.update(devicesTable).set({ status: nextStatus, updatedAt: now })
      .where(eq(devicesTable.id, device.id));
    const [recorded] = await tx.insert(deviceEventsTable).values({
      deviceId: device.id,
      branchId: device.branchId,
      eventType: "issue_reported",
      severity: parsed.data.severity,
      message: parsed.data.message.trim(),
      details: { previousStatus: device.status, status: nextStatus },
      source: "staff_report",
      simulated: false,
      actorId: context.user.id,
    }).returning();
    return recorded!;
  });
  res.status(201).json(ListDeviceEventsResponseItem.parse(parseEvent(event)));
});

router.get("/devices/:id/telemetry", async (req, res): Promise<void> => {
  const params = GetDeviceTelemetryParams.safeParse(req.params);
  if (!params.success || !Number.isSafeInteger(params.data.id) || params.data.id <= 0) {
    res.status(400).json({ error: "Mã thiết bị không hợp lệ." });
    return;
  }
  const id = params.data.id;
  const device = await getScopedDevice(id, accessContext(res), "devices.read");
  if (!device) {
    res.status(404).json({ error: "Resource not found." });
    return;
  }
  res.json(GetDeviceTelemetryResponse.parse({
    deviceId: device.id,
    pressure: device.pressure == null ? null : Number(device.pressure),
    flowRate: device.flowRate == null ? null : Number(device.flowRate),
    temperature: device.temperature == null ? null : Number(device.temperature),
    chemicalLevel: null,
    timestamp: (device.lastOnline ?? device.updatedAt ?? device.createdAt).toISOString(),
    source: process.env.NODE_ENV === "development" ? "development_simulation" : "database_snapshot",
    simulated: process.env.NODE_ENV === "development",
  }));
});

router.get("/devices/:id/events", async (req, res): Promise<void> => {
  const params = ListDeviceEventsParams.safeParse(req.params);
  if (!params.success || !Number.isSafeInteger(params.data.id) || params.data.id <= 0) {
    res.status(400).json({ error: "Mã thiết bị không hợp lệ." });
    return;
  }
  const id = params.data.id;
  const device = await getScopedDevice(id, accessContext(res), "devices.read");
  if (!device) {
    res.status(404).json({ error: "Resource not found." });
    return;
  }
  const events = await db.select().from(deviceEventsTable)
    .where(eq(deviceEventsTable.deviceId, id))
    .orderBy(desc(deviceEventsTable.createdAt))
    .limit(100);
  res.json(ListDeviceEventsResponse.parse(events.map(parseEvent)));
});

router.get("/device-maintenance", async (req, res): Promise<void> => {
  const parsed = ListDeviceMaintenanceQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const context = accessContext(res);
  if (parsed.data.branchId && !canReadDevice(context, parsed.data.branchId)) {
    res.status(404).json({ error: "Resource not found." });
    return;
  }
  const branchIds = context.isPlatformAdmin
    ? undefined
    : context.allowedBranchIds.filter((id) => hasBranchPermission(context, id, "devices.read"));
  if (branchIds && !branchIds.length) {
    res.json([]);
    return;
  }
  const conditions = [
    parsed.data.branchId ? eq(deviceMaintenanceTable.branchId, parsed.data.branchId) : undefined,
    branchIds ? inArray(deviceMaintenanceTable.branchId, branchIds) : undefined,
    parsed.data.status ? eq(deviceMaintenanceTable.status, parsed.data.status) : undefined,
  ].filter((condition): condition is SQL => condition !== undefined);
  const rows = await db.select().from(deviceMaintenanceTable)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(asc(deviceMaintenanceTable.scheduledAt))
    .limit(200);
  res.json(ListDeviceMaintenanceResponse.parse(rows.map(parseMaintenance)));
});

router.post("/devices/:id/maintenance", requirePermission("devices.manage"), async (req, res): Promise<void> => {
  const params = GetDeviceParams.safeParse(req.params);
  const parsed = CreateDeviceMaintenanceBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: "Mã thiết bị không hợp lệ." });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const id = params.data.id;
  const context = accessContext(res);
  const device = await getScopedDevice(id, context, "devices.manage");
  if (!device) {
    res.status(404).json({ error: "Resource not found." });
    return;
  }
  const created = await db.transaction(async (tx) => {
    const [item] = await tx.insert(deviceMaintenanceTable).values({
      deviceId: id,
      branchId: device.branchId,
      maintenanceType: parsed.data.maintenanceType,
      title: parsed.data.title,
      description: parsed.data.description ?? "",
      scheduledAt: new Date(parsed.data.scheduledAt),
      createdBy: context.user.id,
    }).returning();
    await tx.insert(deviceEventsTable).values({
      deviceId: id,
      branchId: device.branchId,
      eventType: "maintenance_scheduled",
      message: `Đã lên lịch bảo trì: ${parsed.data.title}`,
      details: { maintenanceId: item!.id },
      actorId: context.user.id,
    });
    return item!;
  });
  res.status(201).json(ListDeviceMaintenanceResponseItem.parse(parseMaintenance(created)));
});

router.patch("/device-maintenance/:id", requirePermission("devices.manage"), async (req, res): Promise<void> => {
  const params = UpdateDeviceMaintenanceParams.safeParse(req.params);
  const parsed = UpdateDeviceMaintenanceBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const context = accessContext(res);
  const [existing] = await db.select().from(deviceMaintenanceTable)
    .where(eq(deviceMaintenanceTable.id, params.data.id)).limit(1);
  if (!existing || !canManageDevice(context, existing.branchId)) {
    res.status(404).json({ error: "Resource not found." });
    return;
  }
  const validTransitions: Record<string, string[]> = {
    scheduled: ["in_progress", "cancelled"],
    in_progress: ["completed", "cancelled"],
    completed: [],
    cancelled: [],
  };
  if (!validTransitions[existing.status]?.includes(parsed.data.status)) {
    res.status(409).json({ error: "Không thể chuyển trạng thái bảo trì theo luồng hiện tại." });
    return;
  }
  const now = new Date();
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx.update(deviceMaintenanceTable).set({
      status: parsed.data.status,
      startedAt: parsed.data.status === "in_progress" ? now : existing.startedAt,
      completedAt: parsed.data.status === "completed" ? now : existing.completedAt,
      updatedAt: now,
    }).where(and(
      eq(deviceMaintenanceTable.id, existing.id),
      eq(deviceMaintenanceTable.status, existing.status),
    )).returning();
    if (!row) return null;
    await tx.insert(deviceEventsTable).values({
      deviceId: existing.deviceId,
      branchId: existing.branchId,
      eventType: "maintenance_status",
      message: `Bảo trì "${existing.title}" chuyển sang ${parsed.data.status}.`,
      details: { maintenanceId: existing.id, status: parsed.data.status },
      actorId: context.user.id,
    });
    return row;
  });
  if (!updated) {
    res.status(409).json({ error: "Lịch bảo trì vừa được cập nhật bởi người khác; hãy tải lại dữ liệu." });
    return;
  }
  res.json(UpdateDeviceMaintenanceResponse.parse(parseMaintenance(updated)));
});

// ---------------------------------------------------------------------------
// Kiosk credentials and remote commands
// ---------------------------------------------------------------------------

function parseDeviceIdParam(value: string | undefined) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function credentialView(credential: typeof deviceCredentialsTable.$inferSelect) {
  return {
    id: credential.id,
    deviceId: credential.deviceId,
    label: credential.label,
    prefix: credential.tokenPrefix,
    createdAt: credential.createdAt.toISOString(),
    lastUsedAt: credential.lastUsedAt?.toISOString() ?? null,
    revokedAt: credential.revokedAt?.toISOString() ?? null,
  };
}

router.get("/devices/:id/credentials", requirePermission("devices.manage"), async (req, res): Promise<void> => {
  const id = parseDeviceIdParam(String(req.params.id));
  const device = id ? await getScopedDevice(id, accessContext(res), "devices.manage") : null;
  if (!device) {
    res.status(404).json({ error: "Resource not found." });
    return;
  }
  const rows = await db.select().from(deviceCredentialsTable)
    .where(eq(deviceCredentialsTable.deviceId, device.id))
    .orderBy(desc(deviceCredentialsTable.createdAt));
  res.json(rows.map(credentialView));
});

router.post("/devices/:id/credentials", requirePermission("devices.manage"), async (req, res): Promise<void> => {
  const id = parseDeviceIdParam(String(req.params.id));
  const parsed = CreateDeviceCredentialBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const context = accessContext(res);
  const device = id ? await getScopedDevice(id, context, "devices.manage") : null;
  if (!device) {
    res.status(404).json({ error: "Resource not found." });
    return;
  }
  const credentialId = randomUUID();
  const secret = newDeviceSecret();
  const token = formatDeviceToken(credentialId, secret);
  const created = await db.transaction(async (tx) => {
    const [credential] = await tx.insert(deviceCredentialsTable).values({
      id: credentialId,
      deviceId: device.id,
      label: parsed.data.label?.trim() || null,
      tokenPrefix: tokenPrefix(token),
      secretHash: hashDeviceSecret(secret),
      createdBy: context.user.id,
    }).returning();
    await tx.insert(deviceEventsTable).values({
      deviceId: device.id,
      branchId: device.branchId,
      eventType: "credential_issued",
      message: "Đã cấp khóa đăng nhập mới cho kiosk.",
      details: { credentialId },
      actorId: context.user.id,
    });
    await recordDeviceAudit(tx, context, device, "key_issued", { keyId: credentialId });
    return credential!;
  });
  res.status(201).json({ ...credentialView(created), token });
});

router.delete("/devices/:id/credentials/:credentialId", requirePermission("devices.manage"), async (req, res): Promise<void> => {
  const id = parseDeviceIdParam(String(req.params.id));
  const credentialId = String(req.params.credentialId ?? "");
  const context = accessContext(res);
  const device = id ? await getScopedDevice(id, context, "devices.manage") : null;
  if (!device || !/^[0-9a-f-]{36}$/i.test(credentialId)) {
    res.status(404).json({ error: "Resource not found." });
    return;
  }
  const revoked = await db.transaction(async (tx) => {
    const [row] = await tx.update(deviceCredentialsTable)
      .set({ revokedAt: new Date(), revokedBy: context.user.id })
      .where(and(eq(deviceCredentialsTable.id, credentialId), eq(deviceCredentialsTable.deviceId, device.id)))
      .returning();
    if (!row) return null;
    await tx.insert(deviceEventsTable).values({
      deviceId: device.id,
      branchId: device.branchId,
      eventType: "credential_revoked",
      message: "Đã thu hồi một khóa đăng nhập của kiosk.",
      details: { credentialId },
      actorId: context.user.id,
    });
    await recordDeviceAudit(tx, context, device, "key_revoked", { keyId: credentialId });
    return row;
  });
  if (!revoked) {
    res.status(404).json({ error: "Resource not found." });
    return;
  }
  res.status(204).end();
});

router.get("/devices/:id/commands", async (req, res): Promise<void> => {
  const id = parseDeviceIdParam(String(req.params.id));
  const device = id ? await getScopedDevice(id, accessContext(res), "devices.read") : null;
  if (!device) {
    res.status(404).json({ error: "Resource not found." });
    return;
  }
  const rows = await db.select().from(machineCommandsTable)
    .where(eq(machineCommandsTable.deviceId, device.id))
    .orderBy(desc(machineCommandsTable.createdAt))
    .limit(100);
  res.json(rows.map(commandView));
});

router.post("/devices/:id/commands", requirePermission("devices.manage"), async (req, res): Promise<void> => {
  const id = parseDeviceIdParam(String(req.params.id));
  const parsed = CreateMachineCommandBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const context = accessContext(res);
  const device = id ? await getScopedDevice(id, context, "devices.manage") : null;
  if (!device) {
    res.status(404).json({ error: "Resource not found." });
    return;
  }
  const payload = (parsed.data.payload ?? {}) as Record<string, unknown>;
  if (parsed.data.type === "test_program" && !Number.isInteger(Number(payload.programId))) {
    res.status(400).json({ error: "Lệnh chạy thử cần programId." });
    return;
  }
  if (["authorize_wash", "cancel_wash"].includes(parsed.data.type)) {
    res.status(400).json({ error: "Chỉ hệ thống cấp phép rửa theo lượt đã thanh toán." });
    return;
  }
  const blocked = await commandBlocked(db, device, parsed.data.type);
  if (blocked) {
    res.status(409).json({ error: blocked.message, code: blocked.code });
    return;
  }
  const ttlSeconds = Math.min(parsed.data.ttlSeconds ?? 300, MOVING_COMMANDS.includes(parsed.data.type) ? 60 : 86_400);
  const command = await db.transaction(async (tx) => {
    const [row] = await tx.insert(machineCommandsTable).values({
      deviceId: device.id,
      branchId: device.branchId,
      commandType: parsed.data.type,
      payload,
      expiresAt: new Date(Date.now() + ttlSeconds * 1000),
      createdBy: context.user.id,
    }).returning();
    if (parsed.data.type === "pause_sales" || parsed.data.type === "resume_sales") {
      // The backend stops selling immediately, even before the kiosk picks the command up.
      await tx.update(devicesTable).set({
        configuration: { ...(device.configuration ?? {}), salesPaused: parsed.data.type === "pause_sales" },
        updatedAt: new Date(),
      }).where(eq(devicesTable.id, device.id));
    }
    await tx.insert(deviceEventsTable).values({
      deviceId: device.id,
      branchId: device.branchId,
      eventType: "command",
      message: `Đã gửi lệnh ${parsed.data.type} cho thiết bị.`,
      details: { commandId: row!.id, type: parsed.data.type, payload },
      actorId: context.user.id,
    });
    await recordDeviceAudit(tx, context, device, "command", { commandId: row!.id, type: parsed.data.type });
    return row!;
  });
  res.status(201).json(commandView(command));
});

export default router;
