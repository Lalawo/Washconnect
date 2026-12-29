import { and, inArray, isNull, max } from "drizzle-orm";
import { db, deviceCredentialsTable, devicesTable } from "@workspace/db";

type Reader = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;
type Device = Pick<typeof devicesTable.$inferSelect, "id" | "status" | "lastOnline">;

/** Connected devices report every 30 seconds; after this long without a word they are off or out of network. */
export const SILENT_AFTER_MS = 5 * 60 * 1000;

/**
 * Devices that used to talk to the server and stopped. The stored status is the last thing a device said, so a kiosk
 * that lost power would stay "online" for ever. Devices that never connected keep the status staff gave them.
 */
export async function silentDevices(reader: Reader, devices: Device[]): Promise<Set<number>> {
  if (!devices.length) return new Set();
  const rows = await reader.select({ deviceId: deviceCredentialsTable.deviceId, lastUsedAt: max(deviceCredentialsTable.lastUsedAt) })
    .from(deviceCredentialsTable)
    .where(and(inArray(deviceCredentialsTable.deviceId, devices.map((device) => device.id)), isNull(deviceCredentialsTable.revokedAt)))
    .groupBy(deviceCredentialsTable.deviceId);
  const limit = Date.now() - SILENT_AFTER_MS;
  const silent = new Set<number>();
  for (const { deviceId, lastUsedAt } of rows) {
    const device = devices.find((item) => item.id === deviceId);
    if (lastUsedAt && Math.max(lastUsedAt.getTime(), device?.lastOnline?.getTime() ?? 0) < limit) silent.add(deviceId);
  }
  return silent;
}

/** Same devices with "offline" in place of a status that is only a memory. Faults and maintenance stay visible. */
export async function withConnection<T extends Device>(reader: Reader, devices: T[]): Promise<T[]> {
  const silent = await silentDevices(reader, devices);
  return devices.map((device) => (silent.has(device.id) && device.status === "online" ? { ...device, status: "offline" } : device));
}
