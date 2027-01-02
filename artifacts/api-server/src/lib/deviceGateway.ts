import { and, asc, desc, eq, inArray, isNotNull, lt, or, sql } from "drizzle-orm";
import {
  db, deviceCredentialsTable, deviceEventsTable, deviceRequirementAssignmentsTable, devicesTable, machineCommandsTable, machineSessionsTable, stationResourceItemsTable, washSessionStepsTable,
  type DeviceLiveState, type MachineCommand,
} from "@workspace/db";
import { silentDevices } from "./deviceConnection";
import { queueRules } from "./stationQueue";

/**
 * Devices behind a station gateway. The gateway reports their state and takes their commands; this file decides which
 * command may leave at all. The machine controller has the last word: it refuses a command that its own interlocks do
 * not allow, whatever the server thinks.
 */
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Reader = Tx | typeof db;
type Device = typeof devicesTable.$inferSelect;

/** Simulated devices work in development, and on a test server that asks for them. Never in production by default. */
export const simulatorEnabled = () => process.env.NODE_ENV === "development" || process.env.DEVICE_SIMULATOR === "true";

/** Commands that can make a machine move or switch an output on. */
export const MOVING_COMMANDS = ["authorize_wash", "test_program", "reset_error"];
/** The gateway reports every 15 seconds. After this the state is too old to move a machine on. */
const FRESH_MS = 60_000;
const AUTHORIZE_TTL_MS = 60_000;
const RETRY_MS = 15_000;
const OPEN_COMMANDS = ["queued", "sent", "acknowledged"];

/** Devices the gateway speaks for. Kiosks sign in by themselves, so they are not among them. */
export async function gatewayDevices(reader: Reader, locationId: string) {
  return reader.select({ device: devicesTable, item: stationResourceItemsTable }).from(deviceRequirementAssignmentsTable)
    .innerJoin(stationResourceItemsTable, eq(stationResourceItemsTable.id, deviceRequirementAssignmentsTable.itemId))
    .innerJoin(devicesTable, eq(devicesTable.id, deviceRequirementAssignmentsTable.deviceId))
    .where(and(
      eq(stationResourceItemsTable.locationId, locationId), eq(stationResourceItemsTable.status, "active"), eq(deviceRequirementAssignmentsTable.status, "active"),
      sql`${stationResourceItemsTable.role} is distinct from 'gateway' and ${stationResourceItemsTable.role} is distinct from 'kiosk'`,
    ));
}

export type StatusReport = {
  deviceId: number; connected: boolean; machineState?: string | null; safety?: DeviceLiveState["safety"]; errorCode?: string | null; message?: string; firmwareVersion?: string; simulated?: boolean;
};

const statusOf = (report: StatusReport) => !report.connected ? "offline"
  : report.safety?.estop || ["fault", "estop"].includes(report.machineState ?? "") ? "error" : report.machineState === "maintenance" ? "maintenance" : "online";

/** What changed since the last report, in words for the event log. */
function changes(old: DeviceLiveState | null, report: StatusReport) {
  const events: Array<{ type: string; severity: string; message: string }> = [];
  const add = (type: string, severity: string, message: string) => events.push({ type, severity, message });
  const was = old?.connected ?? null;
  if (report.connected !== was) {
    if (report.connected) add("device.connected", "info", "Gateway đã kết nối được thiết bị.");
    else add("device.disconnected", "error", `Gateway mất kết nối với thiết bị.${report.message ? ` ${report.message}` : ""}`);
  }
  if (!report.connected) return events;
  if (Boolean(report.safety?.estop) !== Boolean(old?.safety?.estop)) {
    if (report.safety?.estop) add("machine.estop", "critical", "Nút dừng khẩn cấp đang được nhấn.");
    else add("machine.estop_released", "info", "Nút dừng khẩn cấp đã nhả.");
  }
  if (report.safety && (report.safety.interlockOk !== (old?.safety?.interlockOk ?? true))) {
    if (report.safety.interlockOk) add("interlock.closed", "info", "Khóa liên động đã đóng, máy an toàn.");
    else add("interlock.opened", "warning", "Khóa liên động đang mở, máy không chạy được.");
  }
  if ((report.machineState === "fault") !== (old?.machineState === "fault")) {
    if (report.machineState === "fault") add("machine.error", "error", `Máy báo lỗi${report.errorCode ? ` ${report.errorCode}` : ""}.${report.message ? ` ${report.message}` : ""}`);
    else add("machine.recovered", "info", "Máy hoạt động lại bình thường.");
  }
  return events;
}

/** Commands that would move a machine are dropped when the link is lost: they must not run when it comes back. */
async function dropMovingCommands(tx: Tx, deviceIds: number[], message: string) {
  if (!deviceIds.length) return;
  await tx.update(machineCommandsTable).set({ status: "failed", message, completedAt: new Date() })
    .where(and(inArray(machineCommandsTable.deviceId, deviceIds), inArray(machineCommandsTable.status, ["queued", "sent"]), inArray(machineCommandsTable.commandType, MOVING_COMMANDS)));
}

export async function applyStatusReports(gateway: Device, locationId: string, reports: StatusReport[]) {
  const unknown: number[] = [];
  await db.transaction(async (tx) => {
    const held = new Map((await gatewayDevices(tx, locationId)).map((row) => [row.device.id, row.device])), lost: number[] = [], now = new Date();
    for (const report of reports) {
      if (!held.has(report.deviceId)) { unknown.push(report.deviceId); continue; }
      const [device] = await tx.select().from(devicesTable).where(eq(devicesTable.id, report.deviceId)).for("update");
      const live: DeviceLiveState = { connected: report.connected, machineState: report.machineState ?? null, safety: report.safety ?? null, message: report.message ?? "", reportedAt: now.toISOString() };
      const events = changes(device!.liveState, report);
      await tx.update(devicesTable).set({
        status: statusOf(report), liveState: live, gatewayDeviceId: gateway.id, simulated: report.simulated === true, ...(report.connected ? { lastOnline: now } : {}), ...(report.firmwareVersion ? { firmwareVersion: report.firmwareVersion } : {}),
      }).where(eq(devicesTable.id, device!.id));
      if (events.length) await tx.insert(deviceEventsTable).values(events.map((event) => ({
        deviceId: device!.id, branchId: device!.branchId, eventType: event.type, severity: event.severity, message: event.message.slice(0, 500), source: "gateway", simulated: report.simulated === true,
        details: { gatewayDeviceId: gateway.id, errorCode: report.errorCode ?? null },
      })));
      if (!report.connected) lost.push(device!.id);
    }
    await dropMovingCommands(tx, lost, "Thiết bị mất kết nối trước khi nhận lệnh.");
  });
  return { accepted: reports.length - unknown.length, unknown };
}

/** Why this command may not be sent to the device now, or null. A device that signs in by itself has no live safety report, so only its connection counts. */
export async function commandBlocked(reader: Reader, device: Device, type: string): Promise<{ code: string; message: string } | null> {
  const managed = device.gatewayDeviceId !== null, live = device.liveState;
  if (!managed && !MOVING_COMMANDS.includes(type)) return null;
  const connected = managed
    ? live?.connected === true && Date.now() - new Date(live.reportedAt).getTime() < FRESH_MS
    : device.lastOnline !== null && device.status !== "offline" && !(await silentDevices(reader, [device])).has(device.id);
  if (!connected) return { code: "DEVICE_NOT_CONNECTED", message: "Thiết bị đang mất kết nối nên không gửi lệnh. Nếu cần dừng máy, hãy bấm nút dừng khẩn cấp tại máy." };
  if (!MOVING_COMMANDS.includes(type) && type !== "restart_app") return null;
  if (managed) {
    if (!live!.safety) return { code: "SAFETY_UNKNOWN", message: "Bộ điều khiển chưa báo trạng thái an toàn nên không cho máy chạy." };
    if (live!.safety.estop) return { code: "ESTOP", message: "Nút dừng khẩn cấp đang được nhấn. Kiểm tra và nhả nút tại máy trước." };
    if (type !== "reset_error" && !live!.safety.interlockOk) return { code: "INTERLOCK_OPEN", message: "Khóa liên động đang mở nên không cho máy chạy." };
  }
  if (type === "authorize_wash" && ["error", "maintenance"].includes(device.status)) return { code: "DEVICE_NOT_READY", message: "Máy đang lỗi hoặc bảo trì." };
  if (type !== "authorize_wash") {
    const [busy] = await reader.select({ id: machineSessionsTable.id }).from(machineSessionsTable)
      .where(and(eq(machineSessionsTable.deviceId, device.id), inArray(machineSessionsTable.status, managed ? ["paid", "washing"] : ["washing"]))).limit(1);
    if (busy) return { code: "WASH_IN_PROGRESS", message: "Máy đang phục vụ một lượt rửa. Chờ xong rồi gửi lệnh." };
  }
  return null;
}

/**
 * Tells the controller of a bay which paid car it may wash. It is a permission, not a start: the controller starts by
 * itself once the car is in place and its interlocks are closed. The permission lasts as long as the car is called.
 */
async function authorizeWash(tx: Tx, deviceId: number) {
  const [device] = await tx.select().from(devicesTable).where(eq(devicesTable.id, deviceId)).for("update");
  if (!device) return;
  const now = new Date(), insert = async (commandType: string, payload: Record<string, unknown>) => {
    await tx.insert(machineCommandsTable).values({ deviceId, branchId: device.branchId, commandType, payload, expiresAt: new Date(now.getTime() + AUTHORIZE_TTL_MS), createdBy: null });
  };
  const [[session], [last]] = await Promise.all([
    tx.select().from(machineSessionsTable).where(and(eq(machineSessionsTable.deviceId, deviceId), inArray(machineSessionsTable.status, ["paid", "washing"]))).limit(1),
    tx.select().from(machineCommandsTable).where(and(eq(machineCommandsTable.deviceId, deviceId), inArray(machineCommandsTable.commandType, ["authorize_wash", "cancel_wash"]))).orderBy(desc(machineCommandsTable.createdAt), desc(machineCommandsTable.id)).limit(1),
  ]);
  const lastVisit = Number(last?.payload.visitId), validSeconds = Number(last?.payload.validSeconds ?? 0);
  const holds = last?.commandType === "authorize_wash" && (last.status === "verified" ? now.getTime() - last.completedAt!.getTime() < validSeconds * 1000 : OPEN_COMMANDS.includes(last.status) && last.expiresAt > now);
  if (holds && session?.visitId !== lastVisit) {
    // The car this bay was opened for went elsewhere or was cancelled.
    if (last.status === "queued") await tx.update(machineCommandsTable).set({ status: "failed", message: "Xe không còn được mời vào khoang này.", completedAt: now }).where(eq(machineCommandsTable.id, last.id));
    else { await insert("cancel_wash", { visitId: lastVisit }); return; }
  } else if (holds) return;
  // The cancellation goes out before the next permission, so the controller never holds two cars.
  if (last?.commandType === "cancel_wash" && OPEN_COMMANDS.includes(last.status) && last.expiresAt > now) return;
  if (!session || session.status !== "paid") return;
  if (last && lastVisit === session.visitId && ["rejected", "failed"].includes(last.status) && now.getTime() - (last.completedAt ?? last.createdAt).getTime() < RETRY_MS) return;
  if (await commandBlocked(tx, device, "authorize_wash")) return;
  const [steps, { callTimeoutMs }] = await Promise.all([
    tx.select({ sequenceNo: washSessionStepsTable.sequenceNo, stageCode: washSessionStepsTable.stageCode, deviceFunction: washSessionStepsTable.deviceFunction, seconds: washSessionStepsTable.targetDurationSec })
      .from(washSessionStepsTable).where(eq(washSessionStepsTable.machineSessionId, session.id)).orderBy(asc(washSessionStepsTable.sequenceNo)),
    queueRules(tx),
  ]);
  await insert("authorize_wash", {
    visitId: session.visitId, washModel: session.washModel, programId: session.programId, optionsMask: session.optionsMask, plannedSeconds: session.plannedSeconds, validSeconds: Math.round(callTimeoutMs / 1000), stages: steps,
  });
}

/** Commands for the devices the gateway is connected to right now. Nothing is handed out for the others. */
export async function takeStationCommands(locationId: string, connectedIds: number[]): Promise<MachineCommand[]> {
  const ids = (await gatewayDevices(db, locationId)).filter((row) => connectedIds.includes(row.device.id)), deviceIds = ids.map((row) => row.device.id);
  if (!deviceIds.length) return [];
  for (const { device, item } of ids) if (item.role === "controller") await db.transaction((tx) => authorizeWash(tx, device.id));
  return db.transaction(async (tx) => {
    const now = new Date();
    await tx.update(machineCommandsTable).set({ status: "expired" }).where(and(inArray(machineCommandsTable.deviceId, deviceIds), inArray(machineCommandsTable.status, ["queued", "sent"]), lt(machineCommandsTable.expiresAt, now)));
    const rows = await tx.select().from(machineCommandsTable).where(and(inArray(machineCommandsTable.deviceId, deviceIds), inArray(machineCommandsTable.status, ["queued", "sent"]))).orderBy(asc(machineCommandsTable.createdAt)).limit(50).for("update");
    const out: MachineCommand[] = [];
    for (const row of rows) {
      // Checked again when it leaves: the emergency stop may have been pressed since the command was given.
      const blocked = MOVING_COMMANDS.includes(row.commandType) ? await commandBlocked(tx, (await tx.select().from(devicesTable).where(eq(devicesTable.id, row.deviceId)))[0]!, row.commandType) : null;
      if (blocked) { await tx.update(machineCommandsTable).set({ status: "failed", message: blocked.message, completedAt: now }).where(eq(machineCommandsTable.id, row.id)); continue; }
      if (row.status === "queued") await tx.update(machineCommandsTable).set({ status: "sent", sentAt: now }).where(eq(machineCommandsTable.id, row.id));
      out.push({ ...row, status: "sent", sentAt: row.sentAt ?? now });
    }
    return out;
  });
}

/**
 * Logs every connection that was lost or came back, once each. Devices do not say goodbye, so the server has to look.
 * Runs every minute; the keys make a second run, or a second server, harmless.
 */
export async function watchConnections() {
  const devices = await db.select().from(devicesTable).where(or(
    and(isNotNull(devicesTable.gatewayDeviceId), isNotNull(devicesTable.lastOnline)),
    sql`exists (select 1 from ${deviceCredentialsTable} c where c.device_id = ${devicesTable.id} and c.revoked_at is null and c.last_used_at is not null)`,
  ));
  if (!devices.length) return { lost: 0, restored: 0 };
  const silent = await silentDevices(db, devices);
  const last = new Map((await db.selectDistinctOn([deviceEventsTable.deviceId]).from(deviceEventsTable)
    .where(and(inArray(deviceEventsTable.deviceId, devices.map((device) => device.id)), inArray(deviceEventsTable.eventType, ["connection.lost", "connection.restored"])))
    .orderBy(deviceEventsTable.deviceId, desc(deviceEventsTable.id))).map((event) => [event.deviceId, event]));
  const values: Array<typeof deviceEventsTable.$inferInsert> = [];
  for (const device of devices) {
    const event = last.get(device.id), base = { deviceId: device.id, branchId: device.branchId, simulated: device.simulated };
    if (silent.has(device.id) && event?.eventType !== "connection.lost") values.push({ ...base, eventType: "connection.lost", severity: "error", message: "Thiết bị ngừng gửi tín hiệu về hệ thống.", details: { lastSeenAt: device.lastOnline?.toISOString() ?? null }, idempotencyKey: `connection-lost:${device.id}:${event?.id ?? 0}` });
    if (!silent.has(device.id) && event?.eventType === "connection.lost") values.push({ ...base, eventType: "connection.restored", message: "Thiết bị gửi tín hiệu trở lại.", idempotencyKey: `connection-restored:${device.id}:${event.id}` });
  }
  await db.transaction(async (tx) => {
    if (values.length) await tx.insert(deviceEventsTable).values(values).onConflictDoNothing();
    await dropMovingCommands(tx, [...silent], "Thiết bị mất kết nối trước khi nhận lệnh.");
  });
  return { lost: values.filter((row) => row.eventType === "connection.lost").length, restored: values.filter((row) => row.eventType === "connection.restored").length };
}

/** Commands a person may send from the monitor page, by what the device is. */
export function commandsFor(device: Device, role: string | null): string[] {
  if (role === "controller") return ["request_status", "stop_wash", "reset_error", "test_program"];
  if (role === "gateway") return ["reload_config", "restart_app"];
  return device.gatewayDeviceId !== null ? ["request_status"] : [];
}
