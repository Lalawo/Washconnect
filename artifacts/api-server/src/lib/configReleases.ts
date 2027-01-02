import { and, desc, eq, inArray, or } from "drizzle-orm";
import { configReleaseDevicesTable, configReleasesTable, db, deviceEventsTable, devicesTable, machineSessionsTable, type ConfigReleaseSettings, type DeviceSyncState } from "@workspace/db";

/**
 * Delivery of a published release. The device asks (its heartbeat), so a device that was offline gets the release as
 * soon as it is back. Nothing is changed while the device has an open order or wash.
 */
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Device = typeof devicesTable.$inferSelect;
const CONFIRM_MS = 30 * 60_000;

const record = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {});

/** The device's configuration with the fields of the release on top. Everything the release does not name stays. */
export function mergeSettings(configuration: Record<string, unknown>, settings: ConfigReleaseSettings, kind: "kiosk" | "gateway") {
  if (kind === "gateway") return { ...configuration, gateway: { ...record(configuration.gateway), ...settings.gateway } };
  const kiosk = record(configuration.kiosk), { welcome, notice, idleSeconds, ...rest } = settings.kiosk ?? {};
  const screen = Object.fromEntries(Object.entries({ welcome, notice, idleSeconds }).filter(([, value]) => value !== undefined));
  return { ...configuration, kiosk: { ...kiosk, ...rest, ...(Object.keys(screen).length ? { screen: { ...record(kiosk.screen), ...screen } } : {}) } };
}
export const isGateway = (device: Pick<Device, "deviceType" | "deviceTypeCode">) => device.deviceTypeCode === "NETWORK_GATEWAY" || device.deviceType.toLowerCase() === "gateway";

async function busy(tx: Tx, deviceId: number) {
  const [open] = await tx.select({ id: machineSessionsTable.id }).from(machineSessionsTable).where(or(
    and(eq(machineSessionsTable.deviceId, deviceId), inArray(machineSessionsTable.status, ["pending_payment", "paid", "washing"])),
    and(eq(machineSessionsTable.kioskDeviceId, deviceId), eq(machineSessionsTable.status, "pending_payment")),
  )).limit(1);
  return Boolean(open);
}

const newest = (tx: Tx | typeof db, deviceId: number) => tx.select({ row: configReleaseDevicesTable, release: configReleasesTable }).from(configReleaseDevicesTable)
  .innerJoin(configReleasesTable, eq(configReleasesTable.id, configReleaseDevicesTable.releaseId))
  .where(and(eq(configReleaseDevicesTable.deviceId, deviceId), inArray(configReleaseDevicesTable.status, ["pending", "sent", "failed", "applied"]))).orderBy(desc(configReleasesTable.version)).limit(1);

/** Saves a waiting release for this device. Returns the changed device, or null when there is nothing to do or it is busy. */
export async function deliverRelease(deviceId: number, deviceBusy: boolean): Promise<Device | null> {
  const [found] = await newest(db, deviceId);
  if (found?.row.status !== "pending" || deviceBusy) return null;
  return db.transaction(async (tx) => {
    const [device] = await tx.select().from(devicesTable).where(eq(devicesTable.id, deviceId)).for("update");
    const [row] = await tx.select().from(configReleaseDevicesTable).where(eq(configReleaseDevicesTable.id, found.row.id)).for("update");
    if (!device || row?.status !== "pending" || await busy(tx, deviceId)) return null;
    const kind = isGateway(device) ? "gateway" as const : "kiosk" as const;
    const [changed] = await tx.update(devicesTable).set({ configuration: mergeSettings(device.configuration, found.release.settings, kind) }).where(eq(devicesTable.id, deviceId)).returning();
    await tx.update(configReleaseDevicesTable).set({ status: "sent", sentAt: new Date(), previous: record(device.configuration[kind]) }).where(eq(configReleaseDevicesTable.id, row.id));
    await tx.insert(deviceEventsTable).values({ deviceId, branchId: device.branchId, eventType: "configuration_updated", message: `Đã gửi cấu hình phiên bản ${found.release.version} xuống thiết bị.`, details: { releaseId: found.release.id, version: found.release.version, settings: found.release.settings[kind] ?? {} } });
    return changed!;
  });
}

/** What the device says it runs, against what it should run. Only the device itself can confirm a release. */
export async function recordSync(device: Device, report: { expected: string; applied: string | undefined; error: string | null | undefined; outboxPending: number; busy: boolean }) {
  // The first heartbeat after a restart comes before the program has loaded its configuration: the last answer stands.
  const now = new Date(), applied = report.applied ?? device.syncState?.appliedVersion ?? null, same = applied === null || applied === report.expected;
  const state: DeviceSyncState = { expectedVersion: report.expected, appliedVersion: applied, behindSince: same ? null : device.syncState?.behindSince ?? now.toISOString(), outboxPending: report.outboxPending, reportedAt: now.toISOString() };
  await db.update(devicesTable).set({ syncState: state }).where(eq(devicesTable.id, device.id));
  if (report.applied === undefined) return;
  const [found] = await newest(db, device.id);
  if (!found?.row.sentAt || !["sent", "failed"].includes(found.row.status)) return;
  const finish = async (status: "applied" | "failed", message: string) => {
    const [row] = await db.update(configReleaseDevicesTable).set({ status, message, ...(status === "applied" ? { appliedAt: now } : {}) })
      .where(and(eq(configReleaseDevicesTable.id, found.row.id), eq(configReleaseDevicesTable.status, found.row.status))).returning({ id: configReleaseDevicesTable.id });
    if (row) await db.insert(deviceEventsTable).values({ deviceId: device.id, branchId: device.branchId, eventType: `configuration_${status}`, severity: status === "applied" ? "info" : "error", message: status === "applied" ? `Thiết bị xác nhận đã dùng cấu hình phiên bản ${found.release.version}.` : `Cấu hình phiên bản ${found.release.version} chưa dùng được: ${message}`, source: "device", details: { releaseId: found.release.id } });
  };
  if (report.applied === report.expected) await finish("applied", "");
  else if (found.row.status === "sent" && report.error) await finish("failed", report.error);
  else if (found.row.status === "sent" && !report.busy && now.getTime() - found.row.sentAt.getTime() > CONFIRM_MS) await finish("failed", "Thiết bị vẫn kết nối nhưng không xác nhận sau 30 phút.");
}
