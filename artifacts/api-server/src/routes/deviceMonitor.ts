import { Router, type IRouter, type Response } from "express";
import { and, desc, eq, inArray } from "drizzle-orm";
import { GetDeviceMonitorQueryParams, GetDeviceMonitorResponse } from "@workspace/api-zod";
import { db, deviceCredentialsTable, deviceEventsTable, deviceRequirementAssignmentsTable, devicesTable, locationsTable, machineCommandsTable, stationResourceItemsTable } from "@workspace/db";
import { hasBranchAccess, hasBranchPermission, requirePermission, type AccessContext } from "../lib/access-control";
import { withConnection } from "../lib/deviceConnection";
import { commandBlocked, commandsFor } from "../lib/deviceGateway";
import { commandView } from "./deviceApi";

/** Live view of the devices of one station for the people who run it. */
const router: IRouter = Router();

router.get("/v1/device-monitor", requirePermission("devices.read"), async (req, res: Response): Promise<void> => {
  const query = GetDeviceMonitorQueryParams.safeParse(req.query), context = res.locals.accessContext as AccessContext;
  if (!query.success) { res.status(400).json({ error: "Chọn trạm cần xem." }); return; }
  const [location] = await db.select({ branchId: locationsTable.legacyBranchId }).from(locationsTable).where(eq(locationsTable.id, query.data.locationId)).limit(1);
  const branchId = location?.branchId, allowed = (permission: string) => context.isPlatformAdmin || (branchId != null && hasBranchAccess(context, branchId) && hasBranchPermission(context, branchId, permission));
  if (!location || !allowed("devices.read")) { res.status(404).json({ error: "Không tìm thấy trạm.", code: "RESOURCE_NOT_FOUND" }); return; }
  const canManage = allowed("devices.manage");
  if (branchId == null) { res.json({ gateway: null, devices: [], events: [], commands: [], canManage }); return; }
  const stored = await db.select().from(devicesTable).where(eq(devicesTable.branchId, branchId)).orderBy(devicesTable.id), ids = stored.map((device) => device.id);
  if (!ids.length) { res.json({ gateway: null, devices: [], events: [], commands: [], canManage }); return; }
  const [devices, places, keys, events, commands] = await Promise.all([
    withConnection(db, stored),
    db.select({ deviceId: deviceRequirementAssignmentsTable.deviceId, item: stationResourceItemsTable }).from(deviceRequirementAssignmentsTable)
      .innerJoin(stationResourceItemsTable, eq(stationResourceItemsTable.id, deviceRequirementAssignmentsTable.itemId))
      .where(and(inArray(deviceRequirementAssignmentsTable.deviceId, ids), eq(deviceRequirementAssignmentsTable.status, "active"))),
    db.selectDistinct({ deviceId: deviceCredentialsTable.deviceId }).from(deviceCredentialsTable).where(inArray(deviceCredentialsTable.deviceId, ids)),
    db.select().from(deviceEventsTable).where(and(inArray(deviceEventsTable.deviceId, ids), query.data.deviceId ? eq(deviceEventsTable.deviceId, query.data.deviceId) : undefined, query.data.severity ? eq(deviceEventsTable.severity, query.data.severity) : undefined))
      .orderBy(desc(deviceEventsTable.id)).limit(100),
    db.select().from(machineCommandsTable).where(and(inArray(machineCommandsTable.deviceId, ids), query.data.deviceId ? eq(machineCommandsTable.deviceId, query.data.deviceId) : undefined)).orderBy(desc(machineCommandsTable.createdAt)).limit(50),
  ]);
  const rows = await Promise.all(devices.map(async (device, index) => {
    const item = places.find((place) => place.deviceId === device.id)?.item, live = device.gatewayDeviceId !== null ? device.liveState : null, actions = commandsFor(device, item?.role ?? null);
    return {
      id: device.id, name: [device.manufacturer, device.model].filter(Boolean).join(" ") || device.serialNumber || `${device.deviceType} #${device.id}`, deviceType: device.deviceType, deviceTypeCode: device.deviceTypeCode,
      resourceCode: item?.resourceCode ?? null, place: item?.name ?? null, role: item?.role ?? null, status: device.status, lastSeenAt: device.lastOnline?.toISOString() ?? null, firmwareVersion: device.firmwareVersion, softwareVersion: device.softwareVersion,
      serialNumber: device.serialNumber, simulated: device.simulated, link: device.gatewayDeviceId !== null ? "gateway" : keys.some((key) => key.deviceId === device.id) ? "direct" : "none",
      machineState: live?.machineState ?? null, safety: live?.safety ?? null, message: live?.message ?? "",
      blockedReason: actions.includes("test_program") ? (await commandBlocked(db, stored[index]!, "test_program"))?.message ?? null : null, commands: canManage ? actions : [],
    };
  }));
  res.json(GetDeviceMonitorResponse.parse({
    gateway: rows.find((row) => row.role === "gateway") ?? null, devices: rows.filter((row) => row.role !== "gateway"), canManage, commands: commands.map(commandView),
    events: events.map((event) => ({ id: event.id, deviceId: event.deviceId, eventType: event.eventType, severity: event.severity, message: event.message, simulated: event.simulated, createdAt: event.createdAt.toISOString() })),
  }));
});

export default router;
