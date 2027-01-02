import { Router, type IRouter, type Response } from "express";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import {
  alertsTable,
  branchTransactionsTable,
  branchesTable,
  customerPackageEntitlementsTable,
  dailySettlementsTable,
  db,
  deviceEventsTable,
  devicesTable,
  kioskCreditsTable,
  locationsTable,
  machineSessionsTable,
  packageLedgerTable,
  partnersTable,
  paymentWebhookEventsTable,
  provincesTable,
  regionsTable,
  washBoxesTable,
  washOrdersTable,
  washSessionsTable,
  washVisitsTable,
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
import { withConnection } from "../lib/deviceConnection";
import { stationTransfers } from "../lib/kioskPayments";
import { hasBranchPermission, requirePermission, type AccessContext } from "../lib/access-control";
import { EXIT_UNEXPECTED } from "./deviceApi";

const router: IRouter = Router();
router.use(requirePermission("reports.read"));

type ReportQuery = {
  from?: Date;
  to?: Date;
  regionId?: string;
  partnerId?: string;
  branchId?: number;
};

type BranchMetadata = {
  branchId: number;
  branchName: string;
  partnerId: string | null;
  partnerName: string | null;
  regionId: string | null;
  regionName: string | null;
};

function accessContext(res: Response) {
  return res.locals.accessContext as AccessContext;
}

function dateString(value: Date) {
  return value.toISOString().slice(0, 10);
}

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;
/** Calendar day in Viet Nam of a moment. */
const vietnamDay = (value: Date) => dateString(new Date(value.getTime() + VIETNAM_OFFSET_MS));

export function toReportQuery(input: Record<string, unknown>) {
  const query = GetNationwideBiQueryParams.safeParse({
    ...input,
    from: input.from == null ? undefined : new Date(String(input.from)),
    to: input.to == null ? undefined : new Date(String(input.to)),
  });
  if (!query.success) return { error: query.error.message } as const;

  const to = query.data.to ?? new Date(`${vietnamDay(new Date())}T00:00:00Z`);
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
      // Days are Viet Nam days, like shifts and settlements.
      start: new Date(fromDay.getTime() - VIETNAM_OFFSET_MS),
      endExclusive: new Date(endExclusive.getTime() - VIETNAM_OFFSET_MS),
      afterTo: dateString(endExclusive),
      regionId: query.data.regionId,
      partnerId: query.data.partnerId,
      branchId: query.data.branchId,
    },
  } as const;
}

export async function visibleBranches(context: AccessContext): Promise<BranchMetadata[]> {
  const rows = await db.select({
    branchId: branchesTable.id,
    branchName: branchesTable.name,
    partnerId: locationsTable.partnerId,
    partnerName: partnersTable.partnerName,
    regionId: regionsTable.id,
    regionName: regionsTable.regionName,
  })
    .from(branchesTable)
    .leftJoin(locationsTable, eq(locationsTable.legacyBranchId, branchesTable.id))
    .leftJoin(partnersTable, eq(partnersTable.id, locationsTable.partnerId))
    .leftJoin(provincesTable, eq(provincesTable.id, locationsTable.provinceId))
    .leftJoin(regionsTable, eq(regionsTable.id, provincesTable.regionId))
    .orderBy(asc(branchesTable.name));
  return rows.filter((row) => hasBranchPermission(context, row.branchId, "reports.read"));
}

export async function buildBi(context: AccessContext, range: NonNullable<ReturnType<typeof toReportQuery>["value"]>) {
  const allBranches = await visibleBranches(context);
  const branches = allBranches.filter((branch) =>
    (!range.regionId || branch.regionId === range.regionId) &&
    (!range.partnerId || branch.partnerId === range.partnerId) &&
    (range.branchId == null || branch.branchId === range.branchId),
  );
  const branchIds = branches.map(({ branchId }) => branchId);
  if (!branchIds.length) {
    return { ratings: new Map<number, number | null>(), ...GetNationwideBiResponse.parse({
      from: range.from,
      to: range.to,
      summary: {
        revenue: 0, completedWashes: 0, uniqueCustomers: 0, repeatCustomers: 0,
        grossCollected: 0, refunds: 0, adjustments: 0, receivables: 0, netCollected: 0,
        settledGrossCollected: 0, settledRefunds: 0, settledNetCollected: 0, settlementVariance: 0,
        repeatCustomerRate: 0, packageRedemptions: 0, packageExchanges: 0, activeDevices: 0,
        totalDevices: 0, deviceUptimePercent: 0, payoutDue: 0, settlementCount: 0,
      },
      trend: [],
      byMode: [],
      branches: [],
    }) };
  }
  const dateConditions = [
    gte(washSessionsTable.startTime, range.start),
    lt(washSessionsTable.startTime, range.endExclusive),
    eq(washSessionsTable.status, "completed"),
    inArray(washBoxesTable.branchId, branchIds),
  ];
  const boxSessions = await db.select({
    branchId: washBoxesTable.branchId,
    startTime: washSessionsTable.startTime,
    revenue: washSessionsTable.totalAmount,
    userId: washSessionsTable.userId,
    mode: washSessionsTable.currentMode,
  })
    .from(washSessionsTable)
    .innerJoin(washBoxesTable, eq(washBoxesTable.id, washSessionsTable.boxId))
    .where(and(...dateConditions));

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

  // Washes sold at kiosks and at the counter. The older box sessions above are a different table, so nothing counts twice.
  const visits = await db.select({
    branchId: washVisitsTable.branchId,
    finishedAt: washVisitsTable.exitedAt,
    amount: washOrdersTable.totalAmount,
    paymentStatus: washOrdersTable.paymentStatus,
    customerId: washVisitsTable.customerId,
    mode: washVisitsTable.washMode,
    rating: machineSessionsTable.rating,
  }).from(washVisitsTable)
    .innerJoin(washOrdersTable, eq(washOrdersTable.visitId, washVisitsTable.id))
    .leftJoin(machineSessionsTable, eq(machineSessionsTable.visitId, washVisitsTable.id))
    .where(and(
      inArray(washVisitsTable.branchId, branchIds),
      gte(washVisitsTable.exitedAt, range.start),
      lt(washVisitsTable.exitedAt, range.endExclusive),
      ne(washOrdersTable.paymentStatus, "unpaid"),
      // A kiosk wash counts when the machine finished it, a counter wash when the car was handed over.
      or(eq(machineSessionsTable.status, "completed"), and(isNull(machineSessionsTable.id), eq(washVisitsTable.handoverConfirmed, true))),
    ));
  const completed = [
    ...boxSessions.map((row) => ({ ...row, rating: null as number | null })),
    ...visits.map((row) => ({
      branchId: row.branchId,
      startTime: row.finishedAt!,
      revenue: ["refunded", "package_covered"].includes(row.paymentStatus) ? "0" : row.amount,
      userId: row.customerId,
      mode: row.mode,
      rating: row.rating,
    })),
  ];
  const washing = await db.select({ branchId: washVisitsTable.branchId, count: sql<number>`count(*)::int` }).from(washVisitsTable)
    .where(and(eq(washVisitsTable.status, "washing"), inArray(washVisitsTable.branchId, branchIds))).groupBy(washVisitsTable.branchId);
  for (const row of washing) activeByBranch.set(row.branchId, (activeByBranch.get(row.branchId) ?? 0) + row.count);

  const devices = await withConnection(db, await db.select().from(devicesTable).where(inArray(devicesTable.branchId, branchIds)));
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

  const exchanges = await db.select({
    branchId: packageLedgerTable.branchId,
    count: sql<number>`count(*)::int`,
  })
    .from(packageLedgerTable)
    .where(and(
      inArray(packageLedgerTable.branchId, branchIds),
      eq(packageLedgerTable.action, "exchange"),
      gte(packageLedgerTable.createdAt, range.start),
      lt(packageLedgerTable.createdAt, range.endExclusive),
    ))
    .groupBy(packageLedgerTable.branchId);
  const exchangeByBranch = new Map(exchanges.map((row) => [row.branchId, row.count]));

  const transactions = await db.select({
    branchId: branchTransactionsTable.branchId,
    transactionType: branchTransactionsTable.transactionType,
    amount: branchTransactionsTable.amount,
    createdAt: branchTransactionsTable.createdAt,
  }).from(branchTransactionsTable).where(and(
    inArray(branchTransactionsTable.branchId, branchIds),
    gte(branchTransactionsTable.createdAt, range.start),
    lt(branchTransactionsTable.createdAt, range.endExclusive),
    // A refunded payment is still money that came in; its refund is an entry of its own.
    inArray(branchTransactionsTable.status, ["recorded", "partially_refunded", "refunded", "receivable"]),
    inArray(branchTransactionsTable.transactionType, ["payment", "refund", "adjustment", "corporate_credit"]),
  ));
  type FinanceTotal = { grossCollected: number; refunds: number; adjustments: number; receivables: number; netCollected: number };
  const financeByBranch = new Map<number, FinanceTotal>();
  const financeByDay = new Map<string, FinanceTotal>();
  const emptyFinance = (): FinanceTotal => ({ grossCollected: 0, refunds: 0, adjustments: 0, receivables: 0, netCollected: 0 });
  for (const transaction of transactions) {
    const amount = Number(transaction.amount);
    const branchFinance = financeByBranch.get(transaction.branchId) ?? emptyFinance();
    const day = vietnamDay(transaction.createdAt);
    const dailyFinance = financeByDay.get(day) ?? emptyFinance();
    const apply = (totals: FinanceTotal) => {
      if (transaction.transactionType === "payment" && amount > 0) totals.grossCollected += amount;
      else if (transaction.transactionType === "refund") totals.refunds += Math.abs(amount);
      else if (transaction.transactionType === "adjustment") totals.adjustments += amount;
      else if (transaction.transactionType === "corporate_credit") totals.receivables += amount;
      totals.netCollected = totals.grossCollected - totals.refunds + totals.adjustments;
    };
    apply(branchFinance);
    apply(dailyFinance);
    financeByBranch.set(transaction.branchId, branchFinance);
    financeByDay.set(day, dailyFinance);
  }

  const settlements = await db.select({
    branchId: dailySettlementsTable.branchId,
    businessDate: dailySettlementsTable.businessDate,
    payoutDue: dailySettlementsTable.payoutDue,
    grossCollected: dailySettlementsTable.grossCollected,
    refunds: dailySettlementsTable.refunds,
    netCollected: dailySettlementsTable.netCollected,
    status: dailySettlementsTable.status,
  }).from(dailySettlementsTable).where(and(
    inArray(dailySettlementsTable.branchId, branchIds),
    gte(dailySettlementsTable.businessDate, range.from),
    lt(dailySettlementsTable.businessDate, range.afterTo),
    inArray(dailySettlementsTable.status, ["closed", "paid"]),
  ));
  const settlementByBranch = new Map<number, {
    payoutDue: number;
    settlementCount: number;
    settledGrossCollected: number;
    settledRefunds: number;
    settledNetCollected: number;
  }>();
  for (const settlement of settlements) {
    const current = settlementByBranch.get(settlement.branchId) ?? {
      payoutDue: 0, settlementCount: 0, settledGrossCollected: 0, settledRefunds: 0, settledNetCollected: 0,
    };
    if (settlement.status === "closed") current.payoutDue += Number(settlement.payoutDue);
    current.settlementCount += 1;
    current.settledGrossCollected += Number(settlement.grossCollected);
    current.settledRefunds += Number(settlement.refunds);
    current.settledNetCollected += Number(settlement.netCollected);
    settlementByBranch.set(settlement.branchId, current);
  }
  const payoutDue = [...settlementByBranch.values()].reduce((sum, item) => sum + item.payoutDue, 0);
  const settledTotals = [...settlementByBranch.values()].reduce((total, current) => {
    total.grossCollected += current.settledGrossCollected;
    total.refunds += current.settledRefunds;
    total.netCollected += current.settledNetCollected;
    total.count += current.settlementCount;
    return total;
  }, { grossCollected: 0, refunds: 0, netCollected: 0, count: 0 });
  const totalsFinance = [...financeByBranch.values()].reduce((total, current) => {
    total.grossCollected += current.grossCollected;
    total.refunds += current.refunds;
    total.adjustments += current.adjustments;
    total.receivables += current.receivables;
    total.netCollected += current.netCollected;
    return total;
  }, emptyFinance());
  const settlementCount = settledTotals.count;

  const totalsByBranch = new Map<number, {
    revenue: number;
    washes: number;
    customers: Set<number>;
    ratings: number[];
  }>();
  const daily = new Map<string, { revenue: number; washes: number }>();
  const totalsByMode = new Map<string, { revenue: number; washes: number }>();
  const customerWashCounts = new Map<number, number>();
  for (const session of completed) {
    const day = vietnamDay(session.startTime);
    const dayTotal = daily.get(day) ?? { revenue: 0, washes: 0 };
    dayTotal.revenue += Number(session.revenue);
    dayTotal.washes += 1;
    daily.set(day, dayTotal);

    const mode = session.mode || "unclassified";
    const modeTotal = totalsByMode.get(mode) ?? { revenue: 0, washes: 0 };
    modeTotal.revenue += Number(session.revenue);
    modeTotal.washes += 1;
    totalsByMode.set(mode, modeTotal);

    const total = totalsByBranch.get(session.branchId) ?? { revenue: 0, washes: 0, customers: new Set<number>(), ratings: [] };
    total.revenue += Number(session.revenue);
    total.washes += 1;
    if (session.userId != null) {
      total.customers.add(session.userId);
      customerWashCounts.set(session.userId, (customerWashCounts.get(session.userId) ?? 0) + 1);
    }
    if (session.rating) total.ratings.push(session.rating);
    totalsByBranch.set(session.branchId, total);
  }

  const trend: Array<{ date: string; revenue: number; grossCollected: number; refunds: number; netCollected: number; washes: number }> = [];
  for (let day = new Date(range.start); day < range.endExclusive; day.setUTCDate(day.getUTCDate() + 1)) {
    const key = vietnamDay(day);
    const total = daily.get(key) ?? { revenue: 0, washes: 0 };
    const finance = financeByDay.get(key) ?? emptyFinance();
    trend.push({
      date: key,
      revenue: Math.round(total.revenue * 100) / 100,
      grossCollected: Math.round(finance.grossCollected * 100) / 100,
      refunds: Math.round(finance.refunds * 100) / 100,
      netCollected: Math.round(finance.netCollected * 100) / 100,
      washes: total.washes,
    });
  }
  const branchReport = branches.map((branch) => {
    const activity = totalsByBranch.get(branch.branchId) ?? { revenue: 0, washes: 0, customers: new Set<number>(), ratings: [] };
    const hardware = deviceStats.get(branch.branchId) ?? { total: 0, online: 0 };
    const finance = financeByBranch.get(branch.branchId) ?? emptyFinance();
    const settlement = settlementByBranch.get(branch.branchId) ?? {
      payoutDue: 0, settlementCount: 0, settledGrossCollected: 0, settledRefunds: 0, settledNetCollected: 0,
    };
    return {
      ...branch,
      revenue: Math.round(activity.revenue * 100) / 100,
      grossCollected: Math.round(finance.grossCollected * 100) / 100,
      refunds: Math.round(finance.refunds * 100) / 100,
      adjustments: Math.round(finance.adjustments * 100) / 100,
      receivables: Math.round(finance.receivables * 100) / 100,
      netCollected: Math.round(finance.netCollected * 100) / 100,
      settledGrossCollected: Math.round(settlement.settledGrossCollected * 100) / 100,
      settledRefunds: Math.round(settlement.settledRefunds * 100) / 100,
      settledNetCollected: Math.round(settlement.settledNetCollected * 100) / 100,
      settlementVariance: Math.round((finance.netCollected - settlement.settledNetCollected) * 100) / 100,
      payoutDue: Math.round(settlement.payoutDue * 100) / 100,
      settlementCount: settlement.settlementCount,
      washes: activity.washes,
      uniqueCustomers: activity.customers.size,
      activeSessions: activeByBranch.get(branch.branchId) ?? 0,
      packageRedemptions: redemptionByBranch.get(branch.branchId) ?? 0,
      packageExchanges: exchangeByBranch.get(branch.branchId) ?? 0,
      onlineDevices: hardware.online,
      totalDevices: hardware.total,
      uptimePercent: hardware.total ? Math.round((hardware.online / hardware.total) * 1000) / 10 : 0,
    };
  });
  const uniqueCustomers = customerWashCounts.size;
  const repeatCustomers = [...customerWashCounts.values()].filter((count) => count > 1).length;
  const activeDevices = devices.filter((device) => device.status === "online").length;
  const totalDevices = devices.length;
  const report = {
    from: range.from,
    to: range.to,
    summary: {
      revenue: Math.round(completed.reduce((sum, session) => sum + Number(session.revenue), 0) * 100) / 100,
      grossCollected: Math.round(totalsFinance.grossCollected * 100) / 100,
      refunds: Math.round(totalsFinance.refunds * 100) / 100,
      adjustments: Math.round(totalsFinance.adjustments * 100) / 100,
      receivables: Math.round(totalsFinance.receivables * 100) / 100,
      netCollected: Math.round(totalsFinance.netCollected * 100) / 100,
      settledGrossCollected: Math.round(settledTotals.grossCollected * 100) / 100,
      settledRefunds: Math.round(settledTotals.refunds * 100) / 100,
      settledNetCollected: Math.round(settledTotals.netCollected * 100) / 100,
      settlementVariance: Math.round((totalsFinance.netCollected - settledTotals.netCollected) * 100) / 100,
      completedWashes: completed.length,
      uniqueCustomers,
      repeatCustomers,
      repeatCustomerRate: uniqueCustomers ? Math.round((repeatCustomers / uniqueCustomers) * 1000) / 10 : 0,
      packageRedemptions: redemptions.reduce((sum, item) => sum + item.count, 0),
      packageExchanges: exchanges.reduce((sum, item) => sum + item.count, 0),
      activeDevices,
      totalDevices,
      deviceUptimePercent: totalDevices ? Math.round((activeDevices / totalDevices) * 1000) / 10 : 0,
      payoutDue: Math.round(payoutDue * 100) / 100,
      settlementCount,
    },
    trend,
    byMode: [...totalsByMode.entries()]
      .map(([mode, total]) => ({
        mode,
        revenue: Math.round(total.revenue * 100) / 100,
        washes: total.washes,
      }))
      .sort((a, b) => b.revenue - a.revenue),
    branches: branchReport.sort((a, b) => b.revenue - a.revenue),
  };
  return {
    ...GetNationwideBiResponse.parse(report),
    ratings: new Map([...totalsByBranch].map(([id, { ratings }]) => [id, ratings.length ? Math.round(ratings.reduce((sum, value) => sum + value, 0) / ratings.length * 10) / 10 : null])),
  };
}

function previousDate(daysAgo: number) {
  return vietnamDay(new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000));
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
  const monthQuery = toReportQuery({ from: `${today.slice(0, 7)}-01`, to: today });
  const monthReport = "error" in monthQuery
    ? report
    : await buildBi(accessContext(res), monthQuery.value);
  const branchIds = report.branches.map((branch) => branch.branchId);
  const inRange = (column: typeof washSessionsTable.startTime | typeof machineSessionsTable.endedAt) =>
    and(gte(column, parsed.value.start), lt(column, parsed.value.endExclusive));
  const durations = branchIds.length ? [
    ...await db.select({ seconds: washSessionsTable.durationSeconds }).from(washSessionsTable)
      .innerJoin(washBoxesTable, eq(washBoxesTable.id, washSessionsTable.boxId))
      .where(and(eq(washSessionsTable.status, "completed"), inRange(washSessionsTable.startTime), inArray(washBoxesTable.branchId, branchIds))),
    ...await db.select({ seconds: sql<number>`extract(epoch from ${machineSessionsTable.endedAt} - ${machineSessionsTable.startedAt})::int` }).from(machineSessionsTable)
      .where(and(eq(machineSessionsTable.status, "completed"), isNotNull(machineSessionsTable.startedAt), inRange(machineSessionsTable.endedAt), inArray(machineSessionsTable.branchId, branchIds))),
  ] : [];
  const activeSessions = report.branches.reduce((sum, branch) => sum + branch.activeSessions, 0);
  res.json(GetDashboardStatsResponse.parse({
    revenueToday: report.summary.revenue,
    revenueThisMonth: monthReport.summary.revenue,
    activeSessions,
    onlineDevicesPercent: report.summary.deviceUptimePercent,
    totalCustomers: report.summary.uniqueCustomers,
    totalBranches: report.branches.length,
    sessionsToday: report.summary.completedWashes + activeSessions,
    avgSessionDurationMinutes: durations.length ? durations.reduce((sum, row) => sum + row.seconds, 0) / durations.length / 60 : 0,
  }));
});

/** What needs a person at each station now, from the same records the W-station page settles. */
async function stationAlerts(context: AccessContext) {
  const branches = await visibleBranches(context);
  const branchIds = branches.map((branch) => branch.branchId);
  if (!branchIds.length) return [];
  const since = new Date(Date.now() - 12 * 60 * 60 * 1000);
  const [locations, credits, exits, devices] = await Promise.all([
    db.select().from(locationsTable).where(inArray(locationsTable.legacyBranchId, branchIds)),
    db.select({ branchId: kioskCreditsTable.branchId, total: sql<string>`sum(${kioskCreditsTable.amount})`, count: sql<number>`count(*)::int`, at: sql<string>`min(${kioskCreditsTable.createdAt})` })
      .from(kioskCreditsTable).where(and(inArray(kioskCreditsTable.branchId, branchIds), eq(kioskCreditsTable.status, "open"))).groupBy(kioskCreditsTable.branchId),
    db.select({ branchId: deviceEventsTable.branchId, count: sql<number>`count(*)::int`, at: sql<string>`max(${deviceEventsTable.createdAt})` })
      .from(deviceEventsTable).where(and(inArray(deviceEventsTable.branchId, branchIds), eq(deviceEventsTable.eventType, EXIT_UNEXPECTED), gte(deviceEventsTable.createdAt, since))).groupBy(deviceEventsTable.branchId),
    db.select().from(devicesTable).where(inArray(devicesTable.branchId, branchIds)).then((rows) => withConnection(db, rows)),
  ]);
  const alerts: Array<{ level: "warning" | "error"; message: string; branchName: string; deviceType: null; locationId: string | null; createdAt: string }> = [];
  for (const branch of branches) {
    const location = locations.find((item) => item.legacyBranchId === branch.branchId) ?? null;
    const add = (level: "warning" | "error", message: string, at: string | Date) =>
      alerts.push({ level, message, branchName: branch.branchName, deviceType: null, locationId: location?.id ?? null, createdAt: new Date(at).toISOString() });
    // One line per station, or a site without power would bury everything else.
    for (const [status, words] of [["error", "báo lỗi"], ["offline", "mất kết nối"]] as const) {
      const down = devices.filter((item) => item.branchId === branch.branchId && item.status === status);
      if (!down.length) continue;
      const names = down.slice(0, 3).map((device) => [device.manufacturer, device.model].filter(Boolean).join(" ") || `${DEVICE_NAMES[device.deviceType] ?? device.deviceType} #${device.id}`);
      const since = down.map((device) => device.lastOnline ?? device.updatedAt).reduce((latest, at) => (at > latest ? at : latest));
      add("error", `${names.join(", ")}${down.length > 3 ? ` và ${down.length - 3} thiết bị khác` : ""} ${words}`, since);
    }
    const behind = devices.filter((item) => item.branchId === branch.branchId && item.status !== "offline" && item.syncState?.behindSince && Date.now() - new Date(item.syncState.behindSince).getTime() > 10 * 60_000);
    if (behind.length) add("warning", `${behind.length} thiết bị chưa dùng cấu hình mới nhất`, behind[0]!.syncState!.behindSince!);
    for (const row of credits.filter((item) => item.branchId === branch.branchId)) {
      add("warning", `${row.count} khoản tiền của khách chờ trả lại hoặc rửa bù, tổng ${Math.round(Number(row.total)).toLocaleString("vi-VN")} đ`, row.at);
    }
    if (location) {
      const [row] = await db.select({ count: sql<number>`count(*)::int`, at: sql<string>`max(${paymentWebhookEventsTable.createdAt})` })
        .from(paymentWebhookEventsTable).where(stationTransfers(location, branch.branchId));
      if (row?.count) add("warning", `${row.count} khoản chuyển khoản chưa rõ của lượt nào`, row.at);
    }
    for (const row of exits.filter((item) => item.branchId === branch.branchId)) add("warning", `${row.count} xe rời trạm khi chưa rửa xong trong 12 giờ qua`, row.at);
  }
  return alerts.sort((a, b) => Number(b.level === "error") - Number(a.level === "error") || b.createdAt.localeCompare(a.createdAt)).slice(0, 200);
}

const DEVICE_NAMES: Record<string, string> = { kiosk: "Kiosk", wash_machine: "Máy rửa", camera: "Camera" };

router.get("/dashboard/alerts", async (_req, res): Promise<void> => {
  const context = accessContext(res);
  const stored = context.isPlatformAdmin
    ? await db.select().from(alertsTable).where(eq(alertsTable.resolved, false)).orderBy(desc(alertsTable.createdAt)).limit(20)
    : [];
  res.json(GetDashboardAlertsResponse.parse([
    // Live alerts have no row of their own; negative ids keep them apart from stored ones.
    ...(await stationAlerts(context)).map((alert, index) => ({ id: -1 - index, resolved: false, ...alert })),
    ...stored.map((alert) => ({ ...alert, createdAt: alert.createdAt.toISOString() })),
  ]));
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
    avgRating: report.ratings.get(branch.branchId) ?? null,
    deviceUptime: branch.uptimePercent,
  }))));
});

router.get("/dashboard/device-health", async (_req, res): Promise<void> => {
  const context = accessContext(res);
  const branches = await visibleBranches(context);
  const branchIds = branches.map((branch) => branch.branchId);
  const devices = branchIds.length
    ? await withConnection(db, await db.select().from(devicesTable).where(inArray(devicesTable.branchId, branchIds)))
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
