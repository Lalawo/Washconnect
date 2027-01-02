import { Router, type IRouter, type Response } from "express";
import { and, desc, eq, gte, inArray, isNotNull, lt, sql, type SQL } from "drizzle-orm";
import { GetNetworkReportResponse, GetNetworkSyncResponse } from "@workspace/api-zod";
import {
  configReleaseDevicesTable, configReleasesTable, db, deviceCredentialsTable, devicesTable, locationBaysTable, locationsTable, machineSessionsTable, partnersTable, vehicleTypesTable, washOrdersTable, washVisitsTable,
} from "@workspace/db";
import { hasBranchAccess, hasBranchPermission, requirePermission, type AccessContext } from "../lib/access-control";
import { isGateway } from "../lib/configReleases";
import { withConnection } from "../lib/deviceConnection";
import { paymentStatusSql } from "../lib/orderStatus";
import { isKiosk } from "../lib/stationQueue";
import { buildBi, toReportQuery } from "./dashboard";

/** Operations of the whole network, and which stations are offline or behind. Money and wash counts come from the same report as /dashboard/bi. */
const router: IRouter = Router();
const ctx = (res: Response) => res.locals.accessContext as AccessContext;
type Device = typeof devicesTable.$inferSelect;
const connected = (device: Device) => device.lastOnline !== null && device.status !== "offline";

// --- Machine time -----------------------------------------------------------

/** What opens and what ends a time in which a machine cannot wash. Each cause is followed by itself. */
const CAUSES: Record<string, [cause: string, down: boolean]> = {
  "connection.lost": ["link", true], "connection.restored": ["link", false], "device.disconnected": ["gateway", true], "device.connected": ["gateway", false],
  "machine.error": ["error", true], "machine.recovered": ["error", false], "machine.estop": ["estop", true], "machine.estop_released": ["estop", false], "plc.offline": ["plc", true], "plc.online": ["plc", false],
};
type MachineEvent = { type: string; at: number };

/** Milliseconds of the period in which at least one cause was open. Events are in order and may start before the period. */
export function downtime(events: MachineEvent[], from: number, to: number) {
  const open = new Set<string>();
  let total = 0, since = from;
  for (const { type, at } of events) {
    const cause = CAUSES[type];
    if (!cause) continue;
    const moment = Math.min(to, Math.max(from, at));
    if (open.size) total += moment - since;
    since = moment;
    if (cause[1]) open.add(cause[0]); else open.delete(cause[0]);
  }
  return total + (open.size ? to - since : 0);
}

type MachineTime = { elapsed: number; washing: number; down: number };
async function machineTimes(branchIds: number[], start: Date, end: Date) {
  const machines = (await db.selectDistinct({ id: devicesTable.id, branchId: devicesTable.branchId, createdAt: devicesTable.createdAt }).from(locationBaysTable).innerJoin(devicesTable, eq(devicesTable.id, locationBaysTable.machineId)).where(inArray(devicesTable.branchId, branchIds)));
  const byBranch = new Map<number, MachineTime>(), to = Math.min(end.getTime(), Date.now());
  if (!machines.length) return byBranch;
  const ids = sql.join(machines.map((machine) => sql`${machine.id}`), sql`, `), types = sql.join(Object.keys(CAUSES).map((type) => sql`${type}`), sql`, `);
  const [washing, events] = await Promise.all([
    db.select({ id: machineSessionsTable.deviceId, seconds: sql<number>`sum(extract(epoch from least(coalesce(${machineSessionsTable.endedAt}, now()), ${end.toISOString()}::timestamptz) - greatest(${machineSessionsTable.startedAt}, ${start.toISOString()}::timestamptz)))::float8` })
      .from(machineSessionsTable).where(and(inArray(machineSessionsTable.deviceId, machines.map((machine) => machine.id)), isNotNull(machineSessionsTable.startedAt), lt(machineSessionsTable.startedAt, end), sql`coalesce(${machineSessionsTable.endedAt}, now()) > ${start.toISOString()}::timestamptz`)).groupBy(machineSessionsTable.deviceId),
    // The last event of each kind before the period says how the machine entered it.
    db.execute(sql`select device_id, event_type, created_at from (
      select device_id, event_type, created_at, id from device_events where device_id in (${ids}) and event_type in (${types}) and created_at >= ${start.toISOString()}::timestamptz and created_at < ${end.toISOString()}::timestamptz
      union all select * from (select distinct on (device_id, event_type) device_id, event_type, created_at, id from device_events where device_id in (${ids}) and event_type in (${types}) and created_at < ${start.toISOString()}::timestamptz order by device_id, event_type, id desc) before
    ) e order by created_at, id`),
  ]);
  for (const machine of machines) {
    const from = Math.max(start.getTime(), machine.createdAt.getTime());
    if (from >= to) continue;
    const own = (events.rows as Array<{ device_id: number; event_type: string; created_at: string | Date }>).filter((row) => row.device_id === machine.id).map((row) => ({ type: row.event_type, at: new Date(row.created_at).getTime() }));
    const sum = byBranch.get(machine.branchId) ?? { elapsed: 0, washing: 0, down: 0 };
    sum.elapsed += to - from; sum.down += downtime(own, from, to); sum.washing += (washing.find((row) => row.id === machine.id)?.seconds ?? 0) * 1000;
    byBranch.set(machine.branchId, sum);
  }
  return byBranch;
}

// --- Report -----------------------------------------------------------------

const list = (ids: number[]) => sql.join(ids.map((id) => sql`${id}`), sql`, `);
const at = (time: Date) => sql`${time.toISOString()}::timestamptz`;
/** Washes that were finished and paid, the same rule as /dashboard/bi. */
const doneBefore = (branchIds: number[], end: Date): SQL => sql`with done as (
  select v.id, v.branch_id, v.exited_at, v.arrived_at, v.vehicle_type, v.vehicle_type_code, o.services, o.discount_amount,
    coalesce('c' || v.customer_id, regexp_replace(upper(v.plate_number), '[^A-Z0-9]', '', 'g')) as who,
    case when o.payment_status in ('refunded', 'package_covered') then 0 else o.total_amount end as value,
    s.id as session_id, s.paid_at, coalesce(s.called_at, s.started_at) as called_at, s.started_at, s.ended_at
  from wash_visits v join wash_orders o on o.visit_id = v.id left join machine_sessions s on s.visit_id = v.id
  where v.branch_id in (${list(branchIds)}) and v.exited_at < ${at(end)} and o.payment_status <> 'unpaid' and (s.status = 'completed' or (s.id is null and v.handover_confirmed)))`;

/** Customers, or plates of unknown owners, that came in the period. New: they never came before. Counted inside each group of stations. */
async function customers(groups: Map<number, string>, start: Date, end: Date) {
  const pairs = sql.join([...groups].map(([branchId, key]) => sql`(${branchId}::int, ${key}::text)`), sql`, `);
  const { rows } = await db.execute(sql`${doneBefore([...groups.keys()], end)}, seen as (
      select g.key, d.who, min(d.exited_at) as first, max(d.exited_at) as last from done d join (values ${pairs}) g(branch_id, key) on g.branch_id = d.branch_id group by 1, 2)
    select key, (count(*) filter (where first >= ${at(start)}))::int as fresh, count(*)::int as total from seen where last >= ${at(start)} group by key`);
  return new Map((rows as Array<{ key: string; fresh: number; total: number }>).map((row) => [row.key, { newCustomers: row.fresh, returningCustomers: row.total - row.fresh }]));
}

type Times = { discount: number; waitSum: number; waits: number; serviceSum: number; services: number };
async function visitTimes(branchIds: number[], start: Date, end: Date) {
  // A kiosk order waits from payment to the call, a car at the counter from arrival to the first wash step.
  const { rows } = await db.execute(sql`${doneBefore(branchIds, end)}, timed as (
      select d.branch_id, d.discount_amount,
        extract(epoch from case when d.session_id is null then h.washing - d.arrived_at else d.called_at - d.paid_at end) as wait,
        extract(epoch from case when d.session_id is null then h.ready - h.washing else d.ended_at - d.started_at end) as service
      from done d left join lateral (select min(created_at) filter (where next_status = 'washing') as washing, min(created_at) filter (where next_status = 'ready') as ready from wash_visit_status_histories where visit_id = d.id) h on d.session_id is null
      where d.exited_at >= ${at(start)})
    select branch_id, sum(discount_amount)::float8 as discount, coalesce(sum(wait) filter (where wait >= 0), 0)::float8 as wait_sum, (count(*) filter (where wait >= 0))::int as waits,
      coalesce(sum(service) filter (where service >= 0), 0)::float8 as service_sum, (count(*) filter (where service >= 0))::int as services from timed group by branch_id`);
  return new Map((rows as Array<Record<string, number>>).map((row) => [row.branch_id!, { discount: row.discount!, waitSum: row.wait_sum!, waits: row.waits!, serviceSum: row.service_sum!, services: row.services! }]));
}

const GROUPS: Record<string, "two_wheel" | "four_wheel" | "other"> = { motorcycle: "two_wheel", car: "four_wheel" };
const round = (amount: number) => Math.round(amount * 100) / 100;
const percent = (part: number, whole: number) => whole > 0 ? Math.round(part / whole * 1000) / 10 : null;

router.get("/v1/network-report", requirePermission("reports.read"), async (req, res): Promise<void> => {
  const parsed = toReportQuery(req.query as Record<string, unknown>), context = ctx(res);
  if ("error" in parsed) { res.status(400).json({ error: parsed.error }); return; }
  const range = parsed.value!, { start, endExclusive: end } = range, bi = await buildBi(context, range), branchIds = bi.branches.map((branch) => branch.branchId);
  const filtered = Boolean(range.partnerId || range.regionId || range.branchId != null);
  const allPartners = context.isPlatformAdmin && !filtered ? await db.select({ id: partnersTable.id, status: partnersTable.status }).from(partnersTable)
    : await db.select({ id: partnersTable.id, status: partnersTable.status }).from(partnersTable).where(inArray(partnersTable.id, [...new Set(bi.branches.flatMap((branch) => branch.partnerId ?? [])), "00000000-0000-0000-0000-000000000000"]));
  const empty = { total: 0, online: 0, offline: 0 }, partnerKey = (partnerId: string | null | undefined) => partnerId ?? "none";
  if (!branchIds.length) {
    const none = { washes: 0, value: 0, discount: 0, netCollected: 0, refunds: 0, waitSeconds: null, serviceSeconds: null, newCustomers: 0, returningCustomers: 0, utilizationPercent: null, downtimePercent: null };
    res.json(GetNetworkReportResponse.parse({ from: new Date(range.from), to: new Date(range.to), overview: { partners: allPartners.length, activePartners: allPartners.filter((row) => row.status === "active").length, stations: { total: 0, operating: 0, offline: 0, inactive: 0 }, kiosks: empty, machines: empty }, total: none, vehicles: [], services: [], payments: [], partners: [], stations: [] }));
    return;
  }
  const payment = sql<string>`${paymentStatusSql}`;
  const [locations, stored, bays, times, machines, byStation, byPartner, overall, vehicles, services, payments] = await Promise.all([
    db.select({ id: locationsTable.id, branchId: locationsTable.legacyBranchId, status: locationsTable.status }).from(locationsTable).where(inArray(locationsTable.legacyBranchId, branchIds)),
    db.select().from(devicesTable).where(inArray(devicesTable.branchId, branchIds)),
    db.select({ machineId: locationBaysTable.machineId }).from(locationBaysTable).where(isNotNull(locationBaysTable.machineId)),
    visitTimes(branchIds, start, end), machineTimes(branchIds, start, end),
    customers(new Map(bi.branches.map((branch) => [branch.branchId, String(branch.branchId)])), start, end),
    customers(new Map(bi.branches.map((branch) => [branch.branchId, partnerKey(branch.partnerId)])), start, end),
    customers(new Map(branchIds.map((id) => [id, "all"])), start, end),
    db.execute(sql`${doneBefore(branchIds, end)} select vehicle_type, vehicle_type_code, count(*)::int as washes, sum(value)::float8 as value from done where exited_at >= ${at(start)} group by 1, 2 order by 3 desc`),
    // A discount is spread over the services of its order by their listed price.
    db.execute(sql`${doneBefore(branchIds, end)} select item->>'id' as code, max(item->>'name') as name, count(distinct d.id)::int as washes,
      sum(case when listed.total > 0 then d.value * (item->>'price')::numeric / listed.total else 0 end)::float8 as value
      from done d cross join lateral jsonb_array_elements(d.services) item cross join lateral (select sum((x->>'price')::numeric) as total from jsonb_array_elements(d.services) x) listed
      where d.exited_at >= ${at(start)} group by 1 order by 4 desc, 3 desc limit 100`),
    db.select({ status: payment, orders: sql<number>`count(*)::int`, amount: sql<number>`sum(${washOrdersTable.totalAmount})::float8` }).from(washOrdersTable).innerJoin(washVisitsTable, eq(washVisitsTable.id, washOrdersTable.visitId)).leftJoin(machineSessionsTable, eq(machineSessionsTable.visitId, washVisitsTable.id))
      .where(and(inArray(washVisitsTable.branchId, branchIds), gte(washOrdersTable.createdAt, start), lt(washOrdersTable.createdAt, end))).groupBy(sql`1`),
  ]);
  const devices = await withConnection(db, stored), typeRows = await db.select({ code: vehicleTypesTable.typeCode, name: vehicleTypesTable.typeName }).from(vehicleTypesTable);
  const count = (rows: Device[]) => ({ total: rows.length, online: rows.filter(connected).length, offline: rows.filter((row) => !connected(row)).length });
  const noTimes: Times = { discount: 0, waitSum: 0, waits: 0, serviceSum: 0, services: 0 }, noMachine: MachineTime = { elapsed: 0, washing: 0, down: 0 }, nobody = { newCustomers: 0, returningCustomers: 0 };
  const operations = (branches: typeof bi.branches, people: { newCustomers: number; returningCustomers: number } | undefined) => {
    const time = branches.reduce((sum, branch) => { const own = times.get(branch.branchId) ?? noTimes; return { discount: sum.discount + own.discount, waitSum: sum.waitSum + own.waitSum, waits: sum.waits + own.waits, serviceSum: sum.serviceSum + own.serviceSum, services: sum.services + own.services }; }, noTimes);
    const machine = branches.reduce((sum, branch) => { const own = machines.get(branch.branchId) ?? noMachine; return { elapsed: sum.elapsed + own.elapsed, washing: sum.washing + own.washing, down: sum.down + own.down }; }, noMachine);
    const sum = (key: "washes" | "revenue" | "netCollected" | "refunds") => round(branches.reduce((total, branch) => total + branch[key], 0));
    return { washes: sum("washes"), value: sum("revenue"), discount: round(time.discount), netCollected: sum("netCollected"), refunds: sum("refunds"), waitSeconds: time.waits ? Math.round(time.waitSum / time.waits) : null, serviceSeconds: time.services ? Math.round(time.serviceSum / time.services) : null,
      ...(people ?? nobody), utilizationPercent: percent(machine.washing, machine.elapsed), downtimePercent: percent(machine.down, machine.elapsed) };
  };
  const stations = bi.branches.map((branch) => {
    const location = locations.find((row) => row.branchId === branch.branchId), own = devices.filter((device) => device.branchId === branch.branchId && device.lastOnline !== null);
    return { branchId: branch.branchId, locationId: location?.id ?? null, name: branch.branchName, partnerId: branch.partnerId, partnerName: branch.partnerName, state: location?.status !== "active" ? "inactive" as const : own.length && !own.some(connected) ? "offline" as const : "operating" as const, operations: operations([branch], byStation.get(String(branch.branchId))) };
  });
  const partnerIds = [...new Set(bi.branches.map((branch) => branch.partnerId))];
  const vehicleRows = (vehicles.rows as Array<{ vehicle_type: string; vehicle_type_code: string | null; washes: number; value: number }>).map((row) => ({ group: GROUPS[row.vehicle_type] ?? "other" as const, typeCode: row.vehicle_type_code, typeName: typeRows.find((type) => type.code === row.vehicle_type_code)?.name ?? null, washes: row.washes, value: round(row.value) }));
  // Sessions of the old wash boxes never recorded a vehicle.
  const unknown = bi.summary.completedWashes - vehicleRows.reduce((sum, row) => sum + row.washes, 0), machineIds = new Set(bays.map((bay) => bay.machineId));
  res.json(GetNetworkReportResponse.parse({
    from: new Date(range.from), to: new Date(range.to),
    overview: {
      partners: allPartners.length, activePartners: allPartners.filter((row) => row.status === "active").length,
      stations: { total: stations.length, operating: stations.filter((row) => row.state === "operating").length, offline: stations.filter((row) => row.state === "offline").length, inactive: stations.filter((row) => row.state === "inactive").length },
      kiosks: count(devices.filter(isKiosk)), machines: count(devices.filter((device) => !isKiosk(device) && (machineIds.has(device.id) || device.deviceTypeCode === "MCU_PLC"))),
    },
    total: operations(bi.branches, overall.get("all")),
    vehicles: [...vehicleRows, ...(unknown > 0 ? [{ group: "unknown" as const, typeCode: null, typeName: null, washes: unknown, value: round(bi.summary.revenue - vehicleRows.reduce((sum, row) => sum + row.value, 0)) }] : [])],
    services: (services.rows as Array<{ code: string; name: string; washes: number; value: number }>).map((row) => ({ ...row, value: round(row.value) })),
    payments: payments.map((row) => ({ ...row, amount: round(row.amount) })),
    partners: partnerIds.map((partnerId) => { const own = bi.branches.filter((branch) => branch.partnerId === partnerId); return { partnerId, name: own[0]!.partnerName ?? "Chưa có đối tác", stations: own.length, operations: operations(own, byPartner.get(partnerKey(partnerId))) }; }).sort((a, b) => b.operations.value - a.operations.value),
    stations,
  }));
});

// --- Sync -------------------------------------------------------------------

const BEHIND_MS = 10 * 60_000;

router.get("/v1/network-sync", requirePermission("devices.read"), async (_req, res): Promise<void> => {
  const context = ctx(res), places = await db.select({ id: locationsTable.id, branchId: locationsTable.legacyBranchId, name: locationsTable.locationName, partnerName: partnersTable.partnerName }).from(locationsTable).leftJoin(partnersTable, eq(partnersTable.id, locationsTable.partnerId)).where(isNotNull(locationsTable.legacyBranchId));
  const allowed = places.filter((place) => context.isPlatformAdmin || (hasBranchAccess(context, place.branchId!) && hasBranchPermission(context, place.branchId!, "devices.read")));
  const stored = allowed.length ? await db.select().from(devicesTable).where(inArray(devicesTable.branchId, allowed.map((place) => place.branchId!))).orderBy(devicesTable.branchId, devicesTable.id) : [], ids = stored.map((device) => device.id);
  if (!ids.length) { res.json({ devices: [], stations: allowed.length, stationsBehind: 0, stationsOffline: 0 }); return; }
  const [devices, keys, releases] = await Promise.all([
    withConnection(db, stored), db.selectDistinct({ id: deviceCredentialsTable.deviceId }).from(deviceCredentialsTable).where(inArray(deviceCredentialsTable.deviceId, ids)),
    db.selectDistinctOn([configReleaseDevicesTable.deviceId], { deviceId: configReleaseDevicesTable.deviceId, status: configReleaseDevicesTable.status, message: configReleaseDevicesTable.message, version: configReleasesTable.version }).from(configReleaseDevicesTable)
      .innerJoin(configReleasesTable, eq(configReleasesTable.id, configReleaseDevicesTable.releaseId)).where(inArray(configReleaseDevicesTable.deviceId, ids)).orderBy(configReleaseDevicesTable.deviceId, desc(configReleasesTable.version)),
  ]);
  const rows = devices.filter((device) => isKiosk(device) || isGateway(device) || device.gatewayDeviceId !== null || keys.some((key) => key.id === device.id)).map((device) => {
    const place = allowed.find((item) => item.branchId === device.branchId)!, state = device.syncState, release = releases.find((row) => row.deviceId === device.id);
    const behind = state?.behindSince && Date.now() - new Date(state.behindSince).getTime() > BEHIND_MS, waiting = release && ["pending", "sent", "failed"].includes(release.status);
    return {
      deviceId: device.id, name: [device.manufacturer, device.model].filter(Boolean).join(" ") || device.serialNumber || `${device.deviceType} #${device.id}`, kind: isGateway(device) ? "gateway" as const : isKiosk(device) ? "kiosk" as const : device.deviceTypeCode === "MCU_PLC" || device.deviceType === "wash_machine" ? "machine" as const : device.deviceTypeCode?.endsWith("_CAMERA") || device.deviceType === "camera" ? "camera" as const : "other" as const,
      locationId: place.id, locationName: place.name, partnerName: place.partnerName, status: device.status, lastSeenAt: device.lastOnline?.toISOString() ?? null, outboxPending: state?.outboxPending ?? null,
      sync: !connected(device) ? "offline" as const : behind || waiting ? "behind" as const : !state || state.appliedVersion === null ? "unknown" as const : "synced" as const,
      behindSince: state?.behindSince ?? null, releaseVersion: release?.version ?? null, releaseStatus: release?.status ?? null, releaseMessage: release?.message ?? "",
    };
  });
  const stationsWith = (sync: string) => new Set(rows.filter((row) => row.sync === sync).map((row) => row.locationId)).size;
  res.json(GetNetworkSyncResponse.parse({ devices: rows, stations: allowed.length, stationsBehind: stationsWith("behind"), stationsOffline: stationsWith("offline") }));
});

export default router;
