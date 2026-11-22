import { Router, type IRouter, type Response } from "express";
import { and, asc, desc, eq, gte, inArray, isNull, lt, or, sql } from "drizzle-orm";
import {
  alertsTable,
  branchesTable,
  customerPackageEntitlementsTable,
  dailySettlementsTable,
  db,
  devicesTable,
  locationsTable,
  packageLedgerTable,
  partnersTable,
  provincesTable,
  regionsTable,
  usersTable,
  vehiclesTable,
  washBoxesTable,
  washSessionsTable,
} from "@workspace/db";
import {
  GetBranchPerformanceResponse,
  GetDashboardAlertsResponse,
  GetDashboardStatsResponse,
  GetDeviceHealthResponse,
  GetNationwideBiQueryParams,
  GetNationwideBiResponse,
  GetRevenueSummaryResponse,
} from "@workspace/api-zod";
import { hasBranchPermission, requirePermission, type AccessContext } from "../lib/access-control";

const router: IRouter = Router();
router.use(requirePermission("reports.read"));

type ReportQuery = {
  from?: Date;
  to?: Date;
  regionId?: string;
  partnerId?: string;
  branchId?: number;
  provinceId?: string;
  model?: string;
  vehicleType?: string;
  customerType?: string;
};

type BranchMetadata = {
  branchId: number;
  branchName: string;
  partnerId: string | null;
  partnerName: string | null;
  regionId: string | null;
  regionName: string | null;
  provinceId: string | null;
  provinceName: string | null;
};

function accessContext(res: Response) {
  return res.locals.accessContext as AccessContext;
}

function dateString(value: Date) {
  return value.toISOString().slice(0, 10);
}

function toReportQuery(input: Record<string, unknown>) {
  const query = GetNationwideBiQueryParams.safeParse({
    ...input,
    from: input.from == null ? undefined : new Date(String(input.from)),
    to: input.to == null ? undefined : new Date(String(input.to)),
  });
  if (!query.success) return { error: query.error.message } as const;

  const to = query.data.to ?? new Date();
  const from = query.data.from ?? new Date(to.getTime() - 29 * 24 * 60 * 60 * 1000);
  const fromDay = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  const toDay = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate()));
  const dayCount = Math.floor((toDay.getTime() - fromDay.getTime()) / (24 * 60 * 60 * 1000));
  if (dayCount < 0 || dayCount > 365) {
    return { error: "Khoảng báo cáo phải nằm trong 366 ngày liên tiếp." } as const;
  }
  const endExclusive = new Date(toDay);
  endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
  return {
    value: {
      from: dateString(fromDay),
      to: dateString(toDay),
      start: fromDay,
      endExclusive,
      regionId: query.data.regionId,
      partnerId: query.data.partnerId,
      branchId: query.data.branchId,
      provinceId: query.data.provinceId,
      model: query.data.model,
      vehicleType: query.data.vehicleType,
      customerType: query.data.customerType,
    },
  } as const;
}

async function visibleBranches(context: AccessContext): Promise<BranchMetadata[]> {
  const rows = await db.select({
    branchId: branchesTable.id,
    branchName: branchesTable.name,
    partnerId: locationsTable.partnerId,
    partnerName: partnersTable.partnerName,
    regionId: regionsTable.id,
    regionName: regionsTable.regionName,
    provinceId: provincesTable.id,
    provinceName: provincesTable.provinceName,
  })
    .from(branchesTable)
    .leftJoin(locationsTable, eq(locationsTable.legacyBranchId, branchesTable.id))
    .leftJoin(partnersTable, eq(partnersTable.id, locationsTable.partnerId))
    .leftJoin(provincesTable, eq(provincesTable.id, locationsTable.provinceId))
    .leftJoin(regionsTable, eq(regionsTable.id, provincesTable.regionId))
    .orderBy(asc(branchesTable.name));
  return rows.filter((row) => hasBranchPermission(context, row.branchId, "reports.read"));
}

async function buildBi(context: AccessContext, range: NonNullable<ReturnType<typeof toReportQuery>["value"]>) {
  const allBranches = await visibleBranches(context);
  const branches = allBranches.filter((branch) =>
    (!range.regionId || branch.regionId === range.regionId) &&
    (!range.partnerId || branch.partnerId === range.partnerId) &&
    (!range.provinceId || branch.provinceId === range.provinceId) &&
    (range.branchId == null || branch.branchId === range.branchId),
  );
  const branchIds = branches.map(({ branchId }) => branchId);
  if (!branchIds.length) {
    return GetNationwideBiResponse.parse({
      from: range.from,
      to: range.to,
      summary: {
        revenue: 0, completedWashes: 0, uniqueCustomers: 0, uniqueVehicles: 0, repeatCustomers: 0,
        repeatCustomerRate: 0, packageRedemptions: 0, activeDevices: 0,
        totalDevices: 0, deviceUptimePercent: 0, payoutDue: 0,
      },
      trend: [],
      byMode: [],
      byVehicleType: [],
      byCustomerType: [],
      branches: [],
    });
  }
  const dateConditions = [
    gte(washSessionsTable.startTime, range.start),
    lt(washSessionsTable.startTime, range.endExclusive),
    eq(washSessionsTable.status, "completed"),
    inArray(washBoxesTable.branchId, branchIds),
    ...(range.model
      ? [range.model === "unclassified"
        ? or(isNull(washSessionsTable.currentMode), eq(washSessionsTable.currentMode, ""))
        : eq(washSessionsTable.currentMode, range.model)]
      : []),
  ];
  const completedRows = await db.select({
    branchId: washBoxesTable.branchId,
    startTime: washSessionsTable.startTime,
    revenue: washSessionsTable.totalAmount,
    userId: washSessionsTable.userId,
    mode: washSessionsTable.currentMode,
    plateNumber: washSessionsTable.plateNumber,
  })
    .from(washSessionsTable)
    .innerJoin(washBoxesTable, eq(washBoxesTable.id, washSessionsTable.boxId))
    .where(and(...dateConditions));
  const customerIds = [...new Set(completedRows.map((row) => row.userId).filter((id): id is number => id != null))];
  const [customers, vehicles] = customerIds.length
    ? await Promise.all([
      db.select({ id: usersTable.id, customerType: usersTable.customerType })
        .from(usersTable).where(inArray(usersTable.id, customerIds)),
      db.select({
        customerId: vehiclesTable.customerId,
        plateNumber: vehiclesTable.plateNumber,
        vehicleType: vehiclesTable.vehicleType,
      }).from(vehiclesTable).where(inArray(vehiclesTable.customerId, customerIds)),
    ])
    : [[], []];
  const customerTypeById = new Map(customers.map((customer) => [customer.id, customer.customerType]));
  const vehicleTypeByKey = new Map<string, string>();
  for (const vehicle of vehicles) {
    const key = `${vehicle.customerId}:${normalizePlate(vehicle.plateNumber)}`;
    if (!vehicleTypeByKey.has(key)) vehicleTypeByKey.set(key, vehicle.vehicleType);
  }
  const completed = completedRows.map((row) => ({
    ...row,
    customerType: row.userId == null ? "unclassified" : customerTypeById.get(row.userId) ?? "unclassified",
    vehicleType: row.userId == null || !row.plateNumber
      ? "unclassified"
      : vehicleTypeByKey.get(`${row.userId}:${normalizePlate(row.plateNumber)}`) ?? "unclassified",
  })).filter((row) =>
    (!range.vehicleType || row.vehicleType === range.vehicleType) &&
    (!range.customerType || row.customerType === range.customerType),
  );

  const activeRows = await db.select({
    branchId: washBoxesTable.branchId,
    count: sql<number>`count(*)::int`,
  })
    .from(washSessionsTable)
    .innerJoin(washBoxesTable, eq(washBoxesTable.id, washSessionsTable.boxId))
    .where(and(
      eq(washSessionsTable.status, "active"),
      inArray(washBoxesTable.branchId, branchIds),
    ))
    .groupBy(washBoxesTable.branchId);
  const activeByBranch = new Map(activeRows.map((row) => [row.branchId, row.count]));

  const devices = await db.select({
    branchId: devicesTable.branchId,
    status: devicesTable.status,
  }).from(devicesTable).where(inArray(devicesTable.branchId, branchIds));
  const deviceStats = new Map<number, { total: number; online: number }>();
  for (const device of devices) {
    const stats = deviceStats.get(device.branchId) ?? { total: 0, online: 0 };
    stats.total += 1;
    if (device.status === "online") stats.online += 1;
    deviceStats.set(device.branchId, stats);
  }

  const redemptions = await db.select({
    branchId: packageLedgerTable.branchId,
    count: sql<number>`count(*)::int`,
  })
    .from(packageLedgerTable)
    .innerJoin(customerPackageEntitlementsTable, eq(customerPackageEntitlementsTable.id, packageLedgerTable.entitlementId))
    .where(and(
      inArray(packageLedgerTable.branchId, branchIds),
      eq(packageLedgerTable.action, "redeem"),
      gte(packageLedgerTable.createdAt, range.start),
      lt(packageLedgerTable.createdAt, range.endExclusive),
    ))
    .groupBy(packageLedgerTable.branchId);
  const redemptionByBranch = new Map(redemptions.map((row) => [row.branchId, row.count]));

  const settlements = await db.select({
    payoutDue: dailySettlementsTable.payoutDue,
  }).from(dailySettlementsTable).where(and(
    inArray(dailySettlementsTable.branchId, branchIds),
    gte(dailySettlementsTable.businessDate, range.from),
    lt(dailySettlementsTable.businessDate, dateString(range.endExclusive)),
    eq(dailySettlementsTable.status, "closed"),
  ));
  const payoutDue = settlements.reduce((sum, item) => sum + Number(item.payoutDue), 0);

  const totalsByBranch = new Map<number, {
    revenue: number;
    washes: number;
    customers: Set<number>;
  }>();
  const daily = new Map<string, { revenue: number; washes: number }>();
  const totalsByMode = new Map<string, { revenue: number; washes: number }>();
  const totalsByVehicleType = new Map<string, { revenue: number; washes: number; vehicles: Set<string> }>();
  const totalsByCustomerType = new Map<string, { revenue: number; washes: number; customers: Set<number> }>();
  const customerWashCounts = new Map<number, number>();
  for (const session of completed) {
    const day = dateString(session.startTime);
    const dayTotal = daily.get(day) ?? { revenue: 0, washes: 0 };
    dayTotal.revenue += Number(session.revenue);
    dayTotal.washes += 1;
    daily.set(day, dayTotal);

    const mode = session.mode || "unclassified";
    const modeTotal = totalsByMode.get(mode) ?? { revenue: 0, washes: 0 };
    modeTotal.revenue += Number(session.revenue);
    modeTotal.washes += 1;
    totalsByMode.set(mode, modeTotal);

    const vehicleType = totalsByVehicleType.get(session.vehicleType) ?? { revenue: 0, washes: 0, vehicles: new Set<string>() };
    vehicleType.revenue += Number(session.revenue);
    vehicleType.washes += 1;
    const plate = normalizePlate(session.plateNumber);
    if (plate && session.userId != null) vehicleType.vehicles.add(`${session.userId}:${plate}`);
    totalsByVehicleType.set(session.vehicleType, vehicleType);

    const customerType = totalsByCustomerType.get(session.customerType) ?? { revenue: 0, washes: 0, customers: new Set<number>() };
    customerType.revenue += Number(session.revenue);
    customerType.washes += 1;
    if (session.userId != null) customerType.customers.add(session.userId);
    totalsByCustomerType.set(session.customerType, customerType);

    const total = totalsByBranch.get(session.branchId) ?? { revenue: 0, washes: 0, customers: new Set<number>() };
    total.revenue += Number(session.revenue);
    total.washes += 1;
    if (session.userId != null) {
      total.customers.add(session.userId);
      customerWashCounts.set(session.userId, (customerWashCounts.get(session.userId) ?? 0) + 1);
    }
    totalsByBranch.set(session.branchId, total);
  }

  const trend: Array<{ date: string; revenue: number; washes: number }> = [];
  for (let day = new Date(range.start); day < range.endExclusive; day.setUTCDate(day.getUTCDate() + 1)) {
    const key = dateString(day);
    const total = daily.get(key) ?? { revenue: 0, washes: 0 };
    trend.push({ date: key, revenue: Math.round(total.revenue * 100) / 100, washes: total.washes });
  }
  const branchReport = branches.map((branch) => {
    const activity = totalsByBranch.get(branch.branchId) ?? { revenue: 0, washes: 0, customers: new Set<number>() };
    const hardware = deviceStats.get(branch.branchId) ?? { total: 0, online: 0 };
    return {
      ...branch,
      revenue: Math.round(activity.revenue * 100) / 100,
      washes: activity.washes,
      uniqueCustomers: activity.customers.size,
      activeSessions: activeByBranch.get(branch.branchId) ?? 0,
      packageRedemptions: redemptionByBranch.get(branch.branchId) ?? 0,
      onlineDevices: hardware.online,
      totalDevices: hardware.total,
      uptimePercent: hardware.total ? Math.round((hardware.online / hardware.total) * 1000) / 10 : 0,
    };
  });
  const uniqueCustomers = customerWashCounts.size;
  const uniqueVehicles = new Set(completed.flatMap((session) => {
    const plate = normalizePlate(session.plateNumber);
    return plate && session.userId != null ? [`${session.userId}:${plate}`] : [];
  })).size;
  const repeatCustomers = [...customerWashCounts.values()].filter((count) => count > 1).length;
  const activeDevices = devices.filter((device) => device.status === "online").length;
  const totalDevices = devices.length;
  const report = {
    from: range.from,
    to: range.to,
    summary: {
      revenue: Math.round(completed.reduce((sum, session) => sum + Number(session.revenue), 0) * 100) / 100,
      completedWashes: completed.length,
      uniqueCustomers,
      uniqueVehicles,
      repeatCustomers,
      repeatCustomerRate: uniqueCustomers ? Math.round((repeatCustomers / uniqueCustomers) * 1000) / 10 : 0,
      packageRedemptions: redemptions.reduce((sum, item) => sum + item.count, 0),
      activeDevices,
      totalDevices,
      deviceUptimePercent: totalDevices ? Math.round((activeDevices / totalDevices) * 1000) / 10 : 0,
      payoutDue: Math.round(payoutDue * 100) / 100,
    },
    trend,
    byMode: [...totalsByMode.entries()]
      .map(([mode, total]) => ({
        mode,
        revenue: Math.round(total.revenue * 100) / 100,
        washes: total.washes,
      }))
      .sort((a, b) => b.revenue - a.revenue),
    byVehicleType: [...totalsByVehicleType.entries()]
      .map(([type, total]) => ({
        type,
        revenue: Math.round(total.revenue * 100) / 100,
        washes: total.washes,
        uniqueVehicles: total.vehicles.size,
      }))
      .sort((a, b) => b.revenue - a.revenue),
    byCustomerType: [...totalsByCustomerType.entries()]
      .map(([type, total]) => ({
        type,
        revenue: Math.round(total.revenue * 100) / 100,
        washes: total.washes,
        uniqueCustomers: total.customers.size,
      }))
      .sort((a, b) => b.revenue - a.revenue),
    branches: branchReport.sort((a, b) => b.revenue - a.revenue),
  };
  return GetNationwideBiResponse.parse(report);
}

function normalizePlate(value: string | null) {
  return value?.replace(/[^a-z0-9]/gi, "").toUpperCase() ?? "";
}

function previousDate(daysAgo: number) {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() - daysAgo);
  return dateString(date);
}

router.get("/dashboard/bi", async (req, res): Promise<void> => {
  const parsed = toReportQuery(req.query as Record<string, unknown>);
  if ("error" in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const report = await buildBi(accessContext(res), parsed.value);
  res.json(GetNationwideBiResponse.parse(report));
});

router.get("/dashboard/stats", async (req, res): Promise<void> => {
  const today = previousDate(0);
  const parsed = toReportQuery({ from: today, to: today });
  if ("error" in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const report = await buildBi(accessContext(res), parsed.value);
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const monthQuery = toReportQuery({ from: dateString(monthStart), to: today });
  const monthReport = "error" in monthQuery
    ? report
    : await buildBi(accessContext(res), monthQuery.value);
  const branchIds = report.branches.map((branch) => branch.branchId);
  let activeSessions = 0;
  let totalCustomers = 0;
  let durationSeconds = 0;
  if (branchIds.length) {
    const rows = await db.select({
      status: washSessionsTable.status,
      userId: washSessionsTable.userId,
      durationSeconds: washSessionsTable.durationSeconds,
    }).from(washSessionsTable)
      .innerJoin(washBoxesTable, eq(washBoxesTable.id, washSessionsTable.boxId))
      .where(and(
        gte(washSessionsTable.startTime, parsed.value.start),
        lt(washSessionsTable.startTime, parsed.value.endExclusive),
        inArray(washBoxesTable.branchId, branchIds),
      ));
    activeSessions = rows.filter((row) => row.status === "active").length;
    totalCustomers = new Set(rows.map((row) => row.userId).filter((id): id is number => id != null)).size;
    const completedRows = rows.filter((row) => row.status === "completed");
    durationSeconds = completedRows.reduce((sum, row) => sum + row.durationSeconds, 0);
    res.json(GetDashboardStatsResponse.parse({
      revenueToday: report.summary.revenue,
      revenueThisMonth: monthReport.summary.revenue,
      activeSessions,
      onlineDevicesPercent: report.summary.deviceUptimePercent,
      totalCustomers,
      totalBranches: report.branches.length,
      sessionsToday: report.summary.completedWashes + activeSessions,
      avgSessionDurationMinutes: completedRows.length ? durationSeconds / completedRows.length / 60 : 0,
    }));
    return;
  }
  res.json(GetDashboardStatsResponse.parse({
    revenueToday: 0,
    revenueThisMonth: monthReport.summary.revenue,
    activeSessions,
    onlineDevicesPercent: 0,
    totalCustomers,
    totalBranches: 0,
    sessionsToday: 0,
    avgSessionDurationMinutes: 0,
  }));
});

router.get("/dashboard/alerts", async (_req, res): Promise<void> => {
  const context = accessContext(res);
  if (!context.isPlatformAdmin) {
    res.json([]);
    return;
  }
  const rows = await db.select().from(alertsTable)
    .orderBy(desc(alertsTable.createdAt)).limit(20);
  res.json(GetDashboardAlertsResponse.parse(rows.map((alert) => ({
    ...alert,
    createdAt: alert.createdAt.toISOString(),
  }))));
});

router.get("/dashboard/revenue", async (req, res): Promise<void> => {
  const parsed = toReportQuery({ from: previousDate(13), to: previousDate(0), ...req.query });
  if ("error" in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const report = await buildBi(accessContext(res), parsed.value);
  res.json(GetRevenueSummaryResponse.parse(report.trend.map((entry) => ({
    date: entry.date,
    revenue: entry.revenue,
    sessions: entry.washes,
  }))));
});

router.get("/dashboard/branch-performance", async (req, res): Promise<void> => {
  const parsed = toReportQuery({ from: previousDate(13), to: previousDate(0), ...req.query });
  if ("error" in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const report = await buildBi(accessContext(res), parsed.value);
  res.json(GetBranchPerformanceResponse.parse(report.branches.map((branch) => ({
    branchId: branch.branchId,
    branchName: branch.branchName,
    revenue: branch.revenue,
    sessions: branch.washes,
    avgRating: null,
    deviceUptime: branch.uptimePercent,
  }))));
});

router.get("/dashboard/device-health", async (_req, res): Promise<void> => {
  const context = accessContext(res);
  const branches = await visibleBranches(context);
  const branchIds = branches.map((branch) => branch.branchId);
  const devices = branchIds.length
    ? await db.select({ status: devicesTable.status }).from(devicesTable).where(inArray(devicesTable.branchId, branchIds))
    : [];
  const online = devices.filter((device) => device.status === "online").length;
  const offline = devices.filter((device) => device.status === "offline").length;
  const error = devices.filter((device) => device.status === "error").length;
  const maintenance = devices.filter((device) => device.status === "maintenance").length;
  res.json(GetDeviceHealthResponse.parse({
    total: devices.length,
    online,
    offline,
    error,
    maintenance,
    uptimePercent: devices.length ? Math.round((online / devices.length) * 100) : 0,
  }));
});

export default router;
