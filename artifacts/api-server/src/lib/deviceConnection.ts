import { and, inArray, isNull, max } from "drizzle-orm";
import { db, deviceCredentialsTable, devicesTable } from "@workspace/db";
import { getSystemSetting } from "./systemSettings";

type Reader = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;
type Device = Pick<typeof devicesTable.$inferSelect, "id" | "status" | "lastOnline" | "gatewayDeviceId">;

/**
 * Devices that used to talk to the server and stopped. Connected devices report every 30 seconds, so after the
 * minutes set in the platform settings without a word they are off or out of network. The stored status is the last thing a device said, so a kiosk
 * that lost power would stay "online" for ever. A device behind a gateway counts by the gateway's last report. Devices that never
 * connected keep the status staff gave them.
 */
export async function silentDevices(reader: Reader, devices: Device[]): Promise<Set<number>> {
  if (!devices.length) return new Set();
  const rows = await reader.select({ deviceId: deviceCredentialsTable.deviceId, lastUsedAt: max(deviceCredentialsTable.lastUsedAt) })
    .from(deviceCredentialsTable)
    .where(and(inArray(deviceCredentialsTable.deviceId, devices.map((device) => device.id)), isNull(deviceCredentialsTable.revokedAt)))
    .groupBy(deviceCredentialsTable.deviceId);
  const limit = Date.now() - await getSystemSetting(reader, "devices.offline_after_minutes") * 60_000;
  const silent = new Set<number>();
  for (const device of devices) if (device.gatewayDeviceId !== null && device.lastOnline && device.lastOnline.getTime() < limit) silent.add(device.id);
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
