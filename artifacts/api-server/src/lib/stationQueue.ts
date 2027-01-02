import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import {
  db,
  devicesTable,
  locationBaysTable,
  machineSessionsTable,
  washOrdersTable,
  washVisitEventsTable,
  washVisitsTable,
  type MachineSession,
} from "@workspace/db";
import { silentDevices } from "./deviceConnection";
import { closedServicesByBay } from "./stationServices";
import { getSystemSetting } from "./systemSettings";
import { bayWashModel, type WashModelCode } from "./washWorkflow";
import { KIOSK_ACTOR, moveVisit } from "./washSessionRunner";

/**
 * Shared station queue: several kiosks sell, cars wait once for the whole station and are called to any free bay that
 * takes their vehicle type and wash model. The queue is the open rows of machine_sessions, there is no second copy.
 *
 *   pending_payment (kiosk) -> paid -> queued -> paid + bay (called) -> washing -> completed
 *
 * While the customer pays the session belongs to the kiosk. A called session moves to the machine of its bay
 * (device_id), so that machine reports the wash with the same events as a single-bay station, and the
 * one-open-session-per-device index guarantees one car per bay.
 */
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Reader = Tx | typeof db;
type Device = typeof devicesTable.$inferSelect;

export const VEHICLE_TYPES = ["motorcycle", "car", "commercial"] as const;
export type QueueVehicleType = (typeof VEHICLE_TYPES)[number];
/**
 * Rules of the queue, set on the system settings page: how long a called car has to enter before the next car may take
 * its bay, and after how many missed calls it waits for staff instead of being called again.
 */
export async function queueRules(reader: Reader) {
  const [seconds, maxMissedCalls] = await Promise.all([getSystemSetting(reader, "queue.call_timeout_seconds"), getSystemSetting(reader, "queue.max_missed_calls")]);
  return { callTimeoutMs: seconds * 1000, maxMissedCalls };
}
const DEFAULT_WASH_SECONDS = 600;
const OPEN = ["pending_payment", "paid", "queued", "washing"];

const record = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {});

export function readVehicleTypes(value: unknown): QueueVehicleType[] {
  return Array.isArray(value) ? VEHICLE_TYPES.filter((type) => value.includes(type)) : [];
}

/** Queue settings of a bay, kept on its machine: location_bays is part of the signed launch approval. */
export function bayQueueSettings(machine: Pick<Device, "configuration">) {
  const bay = record(record(machine.configuration).bay);
  return { sharedQueue: bay.sharedQueue === true, vehicleTypes: readVehicleTypes(bay.vehicleTypes) };
}

export function isKiosk(device: Pick<Device, "deviceType" | "configuration">) {
  return device.deviceType.toLowerCase() === "kiosk" || Boolean(record(device.configuration).kiosk);
}

export type SharedBay = {
  id: string;
  code: string;
  name: string;
  machineId: number;
  machineStatus: string;
  /** Its controller stopped answering: do not send cars there. */
  silent: boolean;
  /** Empty means every vehicle type. */
  vehicleTypes: QueueVehicleType[];
  washModel: WashModelCode;
  /** Services the station reserved for other bays. */
  closedServices: string[];
};

/** Active bays that take cars from the shared queue. */
export async function sharedBays(reader: Reader, locationId: string): Promise<SharedBay[]> {
  const rows = await reader.select({ bay: locationBaysTable, machine: devicesTable }).from(locationBaysTable)
    .innerJoin(devicesTable, eq(devicesTable.id, locationBaysTable.machineId))
    .where(and(eq(locationBaysTable.locationId, locationId), eq(locationBaysTable.status, "active")))
    .orderBy(asc(locationBaysTable.bayCode));
  const silent = await silentDevices(reader, rows.map(({ machine }) => machine));
  const closedFor = await closedServicesByBay(reader, locationId);
  const bays: SharedBay[] = [];
  for (const { bay, machine } of rows) {
    const settings = bayQueueSettings(machine);
    if (!settings.sharedQueue || isKiosk(machine)) continue;
    bays.push({
      id: bay.id,
      code: bay.bayCode,
      name: bay.bayName,
      machineId: machine.id,
      machineStatus: silent.has(machine.id) && machine.status === "online" ? "offline" : machine.status,
      silent: silent.has(machine.id),
      vehicleTypes: settings.vehicleTypes,
      washModel: await bayWashModel(reader, bay),
      closedServices: closedFor(bay.id),
    });
  }
  return bays;
}

export function bayTakes(bay: Pick<SharedBay, "vehicleTypes" | "washModel" | "closedServices">, vehicleType: string, washModel: string | null, serviceCode: string) {
  return bay.washModel === washModel && !bay.closedServices.includes(serviceCode) && (!bay.vehicleTypes.length || bay.vehicleTypes.some((type) => type === vehicleType));
}

const running = (bay: SharedBay) => !bay.silent && !["error", "maintenance"].includes(bay.machineStatus);

/** Lock a session with its visit and order. Staff may have confirmed the money by hand: treat it as paid. */
export async function lockSessionRows(tx: Tx, session: MachineSession | undefined) {
  if (!session) return null;
  const [visit] = await tx.select().from(washVisitsTable).where(eq(washVisitsTable.id, session.visitId)).for("update");
  const [order] = await tx.select().from(washOrdersTable).where(eq(washOrdersTable.id, session.orderId)).for("update");
  if (!visit || !order) return null;
  if (session.status === "pending_payment" && order.paymentStatus !== "unpaid") {
    const now = new Date();
    const [updated] = await tx.update(machineSessionsTable).set({
      status: "paid",
      paidAt: now,
      paidAmount: order.totalAmount,
      paidMethod: order.paymentMethod === "cash" ? "cash" : "vietqr",
      confirmedBy: "staff",
      updatedAt: now,
    }).where(eq(machineSessionsTable.id, session.id)).returning();
    return { session: updated!, visit, order };
  }
  return { session, visit, order };
}

export async function lockSessionById(tx: Tx, sessionId: string) {
  const [session] = await tx.select().from(machineSessionsTable).where(eq(machineSessionsTable.id, sessionId)).for("update");
  return lockSessionRows(tx, session);
}

/**
 * Staff can close a visit or refund its order on other screens. Its session must end too,
 * otherwise the bay (or the kiosk) would stay busy for ever. Returns true when the session was ended.
 */
export async function closeIfVisitEnded(tx: Tx, locked: NonNullable<Awaited<ReturnType<typeof lockSessionRows>>>) {
  const { session, visit, order } = locked;
  const refunded = order.paymentStatus === "refunded" && session.status !== "washing";
  if (!["exited", "handed"].includes(visit.status) && !refunded) return false;
  const now = new Date();
  const done = session.status === "washing" && !refunded;
  await tx.update(machineSessionsTable).set({
    status: done ? "completed" : "cancelled",
    endedAt: now,
    endReason: refunded ? "refunded" : "closed_by_staff",
    updatedAt: now,
  }).where(eq(machineSessionsTable.id, session.id));
  if (refunded && visit.status !== "exited") {
    await moveVisit(tx, visit, "exited", "queue_refunded", "Đơn đã được hoàn tiền; lượt rời hàng chờ.", "refunded");
  }
  return true;
}

async function note(tx: Tx, visitId: number, eventType: string, message: string, actorId: string = KIOSK_ACTOR) {
  await tx.insert(washVisitEventsTable).values({ visitId, eventType, message, actorId });
}

export const ticketLabel = (vehicleType: string, ticketNo: number | null) =>
  ticketNo === null ? "" : `${vehicleType === "motorcycle" ? "X" : "A"}${String(ticketNo).padStart(3, "0")}`;

async function openSessions(reader: Reader, locationId: string) {
  return reader.select({
    session: machineSessionsTable,
    vehicleType: washVisitsTable.vehicleType,
    plate: washVisitsTable.plateNumber,
    visitStatus: washVisitsTable.status,
    paymentStatus: washOrdersTable.paymentStatus,
    bayCode: locationBaysTable.bayCode,
    bayName: locationBaysTable.bayName,
  })
    .from(machineSessionsTable)
    .innerJoin(washVisitsTable, eq(washVisitsTable.id, machineSessionsTable.visitId))
    .innerJoin(washOrdersTable, eq(washOrdersTable.id, machineSessionsTable.orderId))
    .leftJoin(locationBaysTable, eq(locationBaysTable.id, machineSessionsTable.bayId))
    .where(and(
      eq(machineSessionsTable.locationId, locationId),
      isNotNull(machineSessionsTable.kioskDeviceId),
      inArray(machineSessionsTable.status, OPEN),
    ))
    .orderBy(asc(machineSessionsTable.queuedAt), asc(machineSessionsTable.createdAt));
}

/** Put a car that did not come behind the next car its bay can take; after the last allowed miss it waits for staff. */
async function missedCall(tx: Tx, session: MachineSession, queuedAt: Date, actorId?: string) {
  const { maxMissedCalls } = await queueRules(tx);
  const missedCalls = session.missedCalls + 1;
  await tx.update(machineSessionsTable).set({
    status: "queued",
    deviceId: session.kioskDeviceId!,
    bayId: null,
    calledAt: null,
    missedCalls,
    queuedAt,
    updatedAt: new Date(),
  }).where(eq(machineSessionsTable.id, session.id));
  await note(tx, session.visitId, "queue_missed", missedCalls >= maxMissedCalls
    ? `Đã mời ${missedCalls} lần mà xe chưa vào khoang; chờ nhân viên xếp lại.`
    : "Xe chưa vào khoang sau khi được mời; nhường xe kế tiếp.", actorId);
}

/**
 * Bring the station queue up to date: new payments take a ticket, cars that did not come step back, free bays call
 * the next car. Every reader calls it, so the queue moves without a background job. Safe to call at any time.
 */
export async function dispatchStation(locationId: string) {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`station-queue:${locationId}`}))`);
    const candidates = await openSessions(tx, locationId);
    if (!candidates.length) return;
    const rules = await queueRules(tx);

    for (const { session: { id, status, bayId }, visitStatus, paymentStatus } of candidates) {
      const unassigned = !bayId && (status === "paid" || (status === "pending_payment" && paymentStatus !== "unpaid"));
      if (!unassigned && !["exited", "handed"].includes(visitStatus) && paymentStatus !== "refunded") continue;
      const locked = await lockSessionById(tx, id);
      if (!locked || !OPEN.includes(locked.session.status) || await closeIfVisitEnded(tx, locked)) continue;
      if (locked.session.status !== "paid" || locked.session.bayId) continue;
      const [last] = await tx.select({ no: sql<number>`coalesce(max(${machineSessionsTable.ticketNo}), 0)::int` }).from(machineSessionsTable)
        .where(and(
          eq(machineSessionsTable.locationId, locationId),
          sql`${machineSessionsTable.queuedAt} >= date_trunc('day', now() at time zone 'Asia/Ho_Chi_Minh') at time zone 'Asia/Ho_Chi_Minh'`,
        ));
      const ticketNo = (last?.no ?? 0) + 1;
      await tx.update(machineSessionsTable).set({ status: "queued", ticketNo, queuedAt: locked.session.paidAt ?? new Date(), updatedAt: new Date() })
        .where(eq(machineSessionsTable.id, id));
      await note(tx, locked.visit.id, "queue_joined", `Đã nhận tiền, cấp số ${ticketLabel(locked.visit.vehicleType, ticketNo)} trong hàng chờ chung.`);
    }

    const bays = await sharedBays(tx, locationId);
    let open = await openSessions(tx, locationId);
    let stepped = false;
    // A bay that stopped or left the queue cannot serve its called car: the car keeps its place and goes elsewhere.
    for (const { session } of open) {
      if (session.status !== "paid" || !session.calledAt || bays.some((bay) => bay.id === session.bayId && running(bay))) continue;
      const locked = await lockSessionById(tx, session.id);
      if (locked?.session.status !== "paid" || !locked.session.bayId) continue;
      await tx.update(machineSessionsTable).set({ status: "queued", deviceId: session.kioskDeviceId!, bayId: null, calledAt: null, updatedAt: new Date() })
        .where(eq(machineSessionsTable.id, session.id));
      await note(tx, session.visitId, "queue_bay_stopped", "Khoang được mời vừa ngưng; xe giữ nguyên thứ tự và chờ khoang khác.");
      stepped = true;
    }
    if (stepped) open = await openSessions(tx, locationId);
    stepped = false;
    const canCall = (row: (typeof open)[number]) => row.session.status === "queued" && row.session.missedCalls < rules.maxMissedCalls;
    for (const row of open) {
      const { session } = row;
      if (session.status !== "paid" || !session.calledAt || Date.now() - session.calledAt.getTime() < rules.callTimeoutMs) continue;
      const bay = bays.find((item) => item.id === session.bayId);
      const next = open.find((other) => canCall(other) && bay && bayTakes(bay, other.vehicleType, other.session.washModel, other.session.serviceCode));
      if (!next) continue; // Nobody else can use the bay: keep it for this car.
      const locked = await lockSessionById(tx, session.id);
      if (locked?.session.status !== "paid" || locked.session.calledAt?.getTime() !== session.calledAt.getTime()) continue;
      await missedCall(tx, locked.session, new Date(next.session.queuedAt!.getTime() + 1));
      stepped = true;
    }
    if (stepped) open = await openSessions(tx, locationId);

    const waiting = open.filter(canCall);
    if (!waiting.length || !bays.length) return;
    const busy = await tx.select({ deviceId: machineSessionsTable.deviceId, bayId: machineSessionsTable.bayId }).from(machineSessionsTable)
      .where(and(eq(machineSessionsTable.locationId, locationId), inArray(machineSessionsTable.status, ["pending_payment", "paid", "washing"])));
    // Bays that take fewer vehicle types are used first, so flexible bays stay free for the others.
    const free = bays
      .filter((bay) => running(bay) && !busy.some((item) => item.bayId === bay.id || item.deviceId === bay.machineId))
      .sort((a, b) => (a.vehicleTypes.length || 9) - (b.vehicleTypes.length || 9));
    for (const { session, vehicleType } of waiting) {
      const index = free.findIndex((bay) => bayTakes(bay, vehicleType, session.washModel, session.serviceCode));
      if (index < 0) continue;
      const [bay] = free.splice(index, 1);
      const now = new Date();
      const [called] = await tx.update(machineSessionsTable)
        .set({ status: "paid", deviceId: bay!.machineId, bayId: bay!.id, calledAt: now, updatedAt: now })
        .where(and(eq(machineSessionsTable.id, session.id), eq(machineSessionsTable.status, "queued"))).returning({ id: machineSessionsTable.id });
      if (!called) continue;
      await tx.update(washVisitsTable).set({ lane: bay!.code, updatedAt: now }).where(eq(washVisitsTable.id, session.visitId));
      await note(tx, session.visitId, "queue_called", `Mời số ${ticketLabel(vehicleType, session.ticketNo)} vào ${bay!.name}.`);
    }
  });
}

export type QueueEntry = {
  sessionId: string;
  visitId: number;
  code: string;
  ticket: string;
  plateNumber: string | null;
  vehicleType: string;
  packageId: string;
  /** held: did not come when called, waits for staff. */
  state: "waiting" | "called" | "washing" | "held";
  position: number | null;
  etaMinutes: number | null;
  bayId: string | null;
  bayCode: string | null;
  bayName: string | null;
  kioskDeviceId: number | null;
  queuedAt: string | null;
  calledAt: string | null;
  startedAt: string | null;
};

/** The queue as kiosks, the calling board and staff see it. Call dispatchStation first. */
export async function stationQueue(locationId: string) {
  const [bays, open, { maxMissedCalls }] = await Promise.all([sharedBays(db, locationId), openSessions(db, locationId), queueRules(db)]);
  const inQueue = open.filter((row) => row.session.ticketNo !== null && row.session.status !== "pending_payment");
  const canCall = inQueue.filter((row) => row.session.status === "queued" && row.session.missedCalls < maxMissedCalls);
  const usable = (row: (typeof open)[number]) => bays.filter((bay) => running(bay) && bayTakes(bay, row.vehicleType, row.session.washModel, row.session.serviceCode));
  const entries = inQueue.map((row): QueueEntry => {
    const { session } = row;
    const state = session.status === "washing" ? "washing" : session.status === "paid" ? "called" : session.missedCalls >= maxMissedCalls ? "held" : "waiting";
    let position: number | null = null;
    let etaMinutes: number | null = null;
    if (state === "waiting") {
      const own = usable(row);
      const ahead = canCall.slice(0, canCall.indexOf(row)).filter((other) => usable(other).some((bay) => own.some((item) => item.id === bay.id)));
      position = ahead.length + 1;
      if (own.length) {
        const inBay = inQueue.filter((other) => own.some((bay) => bay.id === other.session.bayId));
        const left = inBay.reduce((sum, { session: other }) => sum + Math.max(60, (other.plannedSeconds ?? DEFAULT_WASH_SECONDS)
          - (other.startedAt ? (Date.now() - other.startedAt.getTime()) / 1000 : 0)), 0);
        const work = ahead.reduce((sum, { session: other }) => sum + (other.plannedSeconds ?? DEFAULT_WASH_SECONDS), left);
        etaMinutes = Math.max(1, Math.ceil(work / own.length / 60));
      }
    }
    return {
      sessionId: session.id,
      visitId: session.visitId,
      code: `WC${session.visitId}`,
      ticket: ticketLabel(row.vehicleType, session.ticketNo),
      plateNumber: row.plate.startsWith("KIOSK-") ? null : row.plate,
      vehicleType: row.vehicleType,
      packageId: session.serviceCode,
      state,
      position,
      etaMinutes,
      bayId: session.bayId,
      bayCode: row.bayCode,
      bayName: row.bayName,
      kioskDeviceId: session.kioskDeviceId,
      queuedAt: session.queuedAt?.toISOString() ?? null,
      calledAt: session.calledAt?.toISOString() ?? null,
      startedAt: session.startedAt?.toISOString() ?? null,
    };
  });
  return {
    serverTime: new Date().toISOString(),
    entries,
    bays: bays.map((bay) => ({
      id: bay.id,
      code: bay.code,
      name: bay.name,
      washModel: bay.washModel,
      vehicleTypes: bay.vehicleTypes.length ? bay.vehicleTypes : [...VEHICLE_TYPES],
      status: !running(bay) ? "stopped" as const : entries.find((entry) => entry.bayId === bay.id)?.state === "washing"
        ? "washing" as const : entries.some((entry) => entry.bayId === bay.id) ? "called" as const : "free" as const,
    })),
  };
}

/** Staff: the called car is not here, let the next one in. */
export async function skipCalled(tx: Tx, session: MachineSession, actorId: string) {
  await missedCall(tx, session, new Date(), actorId);
}

/** Staff: the car is ready, put it first in the queue again. */
export async function recallToFront(tx: Tx, session: MachineSession, actorId: string) {
  const [first] = await tx.select({ at: sql<Date | null>`min(${machineSessionsTable.queuedAt})`.mapWith(machineSessionsTable.queuedAt) }).from(machineSessionsTable)
    .where(and(eq(machineSessionsTable.locationId, session.locationId), eq(machineSessionsTable.status, "queued")));
  await tx.update(machineSessionsTable).set({ missedCalls: 0, queuedAt: new Date((first?.at ?? new Date()).getTime() - 1), updatedAt: new Date() })
    .where(eq(machineSessionsTable.id, session.id));
  await note(tx, session.visitId, "queue_recalled", "Nhân viên đưa xe lên đầu hàng chờ.", actorId);
}
