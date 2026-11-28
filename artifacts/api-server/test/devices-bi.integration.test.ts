import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { and, eq, inArray } from "drizzle-orm";
import {
  alertsTable,
  branchTransactionsTable,
  branchesTable,
  customerPackageEntitlementsTable,
  dailySettlementsTable,
  db,
  deviceEventsTable,
  deviceMaintenanceTable,
  devicesTable,
  locationsTable,
  organizationsTable,
  packageLedgerTable,
  partnersTable,
  servicePackagesTable,
  usersTable,
  washBoxesTable,
  washSessionsTable,
} from "@workspace/db";
import dashboardRouter from "../src/routes/dashboard";
import devicesRouter from "../src/routes/devices";
import { syncBuiltInAccessControl } from "../src/routes/auth";

let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
let baseUrl = "";
let originalNodeEnv: string | undefined;
let scopedBranchId: number | undefined;
let outsideBranchId: number | undefined;
let scopedLocationId: string | undefined;
let partnerId: string | undefined;
let createdPartnerId: string | undefined;
let createdOrganizationId: string | undefined;
let scopedDeviceId: number | undefined;
let outsideDeviceId: number | undefined;
let scopedMaintenanceId: number | undefined;
let outsideMaintenanceId: number | undefined;
let scopedBoxId: number | undefined;
let outsideBoxId: number | undefined;
let testUserIds: number[] = [];
let testEntitlementIds: number[] = [];
let testPackageId: number | undefined;
let testSettlementBranchIds: number[] = [];
let testTransactionBranchIds: number[] = [];
let testAlertIds: number[] = [];
const runId = randomUUID().replaceAll("-", "").slice(0, 12);

async function request(
  portal: "partner" | "super_admin",
  path: string,
  method = "GET",
  body?: unknown,
) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      "x-washconnect-dev-portal": portal,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return {
    response,
    body: text ? JSON.parse(text) as Record<string, any> | Array<Record<string, any>> : null,
  };
}

async function createDevice(branchId: number, serialNumber: string) {
  const result = await request("super_admin", "/api/devices", "POST", {
    branchId,
    deviceType: "Test pressure controller",
    iotTopic: `washconnect/test/${runId}/${serialNumber}`,
    serialNumber,
    manufacturer: "Test fixture",
    model: "QA-1",
  });
  assert.equal(result.response.status, 201, JSON.stringify(result.body));
  return result.body as { id: number; status: string; lastOnline: string | null };
}

async function scheduleMaintenance(deviceId: number, suffix: string) {
  const result = await request("super_admin", `/api/devices/${deviceId}/maintenance`, "POST", {
    maintenanceType: "preventive",
    title: `Test maintenance ${suffix}`,
    description: "Integration-test schedule",
    scheduledAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  });
  assert.equal(result.response.status, 201, JSON.stringify(result.body));
  return result.body as { id: number; status: string };
}

async function seedBiFacts() {
  const [scopedBox] = await db.insert(washBoxesTable).values({
    boxCode: `BI-S-${runId}`,
    branchId: scopedBranchId!,
    boxType: "self_service",
  }).returning({ id: washBoxesTable.id });
  scopedBoxId = scopedBox.id;
  const [outsideBox] = await db.insert(washBoxesTable).values({
    boxCode: `BI-O-${runId}`,
    branchId: outsideBranchId!,
    boxType: "automatic",
  }).returning({ id: washBoxesTable.id });
  outsideBoxId = outsideBox.id;

  const users = await db.insert(usersTable).values([
    { name: `BI repeat ${runId}`, phone: `+843${runId.slice(0, 9)}`, passwordHash: "integration-test" },
    { name: `BI outside ${runId}`, phone: `+844${runId.slice(0, 9)}`, passwordHash: "integration-test" },
  ]).returning({ id: usersTable.id });
  testUserIds = users.map((user) => user.id);

  const startedAt = new Date(Date.now() - 60 * 60 * 1000);
  const businessDate = startedAt.toISOString().slice(0, 10);
  await db.insert(washSessionsTable).values([
    { boxId: scopedBox.id, boxCode: `BI-S-${runId}`, userId: users[0]!.id, status: "completed", currentMode: "foam", startTime: startedAt, endTime: new Date(startedAt.getTime() + 20 * 60 * 1000), durationSeconds: 1200, totalAmount: "1200.00" },
    { boxId: scopedBox.id, boxCode: `BI-S-${runId}`, userId: users[0]!.id, status: "completed", currentMode: "high_pressure", startTime: new Date(startedAt.getTime() + 25 * 60 * 1000), endTime: new Date(startedAt.getTime() + 45 * 60 * 1000), durationSeconds: 1200, totalAmount: "2300.00" },
    { boxId: outsideBox.id, boxCode: `BI-O-${runId}`, userId: users[1]!.id, status: "completed", currentMode: "automatic", startTime: startedAt, endTime: new Date(startedAt.getTime() + 30 * 60 * 1000), durationSeconds: 1800, totalAmount: "99999.00" },
    { boxId: scopedBox.id, boxCode: `BI-S-${runId}`, status: "active", currentMode: "foam", startTime: new Date(), durationSeconds: 60, totalAmount: "0.00" },
  ]);

  const [servicePackage] = await db.insert(servicePackagesTable).values({
    packageCode: `BI-${runId}`,
    packageName: `BI test package ${runId}`,
    includedUses: 10,
    status: "active",
  }).returning({ id: servicePackagesTable.id });
  testPackageId = servicePackage.id;
  const entitlements = await db.insert(customerPackageEntitlementsTable).values([
    {
      customerId: users[0]!.id,
      packageId: servicePackage.id,
      totalUses: 10,
      remainingUses: 9,
      issueKey: `BI-S-${runId}`,
      branchIds: [scopedBranchId!],
    },
    {
      customerId: users[1]!.id,
      packageId: servicePackage.id,
      totalUses: 10,
      remainingUses: 9,
      issueKey: `BI-O-${runId}`,
      branchIds: [outsideBranchId!],
    },
  ]).returning({ id: customerPackageEntitlementsTable.id });
  testEntitlementIds = entitlements.map((item) => item.id);
  await db.insert(packageLedgerTable).values([
    {
      entitlementId: entitlements[0]!.id,
      action: "redeem",
      remainingDelta: -1,
      remainingAfter: 9,
      reservedAfter: 0,
      branchId: scopedBranchId!,
      idempotencyKey: `BI-S-${runId}`,
      createdAt: startedAt,
    },
    {
      entitlementId: entitlements[1]!.id,
      action: "redeem",
      remainingDelta: -1,
      remainingAfter: 9,
      reservedAfter: 0,
      branchId: outsideBranchId!,
      idempotencyKey: `BI-O-${runId}`,
      createdAt: startedAt,
    },
    {
      entitlementId: entitlements[0]!.id,
      action: "exchange",
      remainingDelta: 0,
      remainingAfter: 9,
      reservedAfter: 0,
      branchId: scopedBranchId!,
      idempotencyKey: `BI-EXCHANGE-${runId}`,
      reason: "Integration report fixture",
      createdAt: startedAt,
    },
  ]);

  await db.insert(branchTransactionsTable).values([
    {
      publicId: `BI-PAY-${runId}`,
      branchId: scopedBranchId!,
      transactionType: "payment",
      paymentMethod: "cash",
      amount: "3500",
      status: "recorded",
      idempotencyKey: `BI-TX-CASH-${runId}`,
      createdAt: startedAt,
    },
    {
      publicId: `BI-PACKAGE-PAY-${runId}`,
      branchId: scopedBranchId!,
      transactionType: "payment",
      paymentMethod: "qr",
      amount: "500",
      status: "recorded",
      idempotencyKey: `BI-TX-PACKAGE-${runId}`,
      createdAt: startedAt,
    },
    {
      publicId: `BI-REFUND-${runId}`,
      branchId: scopedBranchId!,
      transactionType: "refund",
      paymentMethod: "cash",
      amount: "300",
      status: "recorded",
      idempotencyKey: `BI-TX-REFUND-${runId}`,
      createdAt: startedAt,
    },
    {
      publicId: `BI-REFUND-REQUEST-${runId}`,
      branchId: scopedBranchId!,
      transactionType: "refund_request",
      paymentMethod: "cash",
      amount: "700",
      status: "requested",
      idempotencyKey: `BI-TX-REFUND-REQUEST-${runId}`,
      createdAt: startedAt,
    },
    {
      publicId: `BI-ADJUSTMENT-${runId}`,
      branchId: scopedBranchId!,
      transactionType: "adjustment",
      paymentMethod: "cash",
      amount: "50",
      status: "recorded",
      idempotencyKey: `BI-TX-ADJUSTMENT-${runId}`,
      createdAt: startedAt,
    },
    {
      publicId: `BI-RECEIVABLE-${runId}`,
      branchId: scopedBranchId!,
      transactionType: "corporate_credit",
      paymentMethod: "invoice",
      amount: "200",
      status: "recorded",
      idempotencyKey: `BI-TX-RECEIVABLE-${runId}`,
      createdAt: startedAt,
    },
  ]);
  testTransactionBranchIds = [scopedBranchId!];

  await db.insert(dailySettlementsTable).values([
    {
      branchId: scopedBranchId!,
      businessDate,
      platformFeePercent: "10",
      partnerSharePercent: "90",
      grossCollected: "4000",
      refunds: "300",
      adjustments: "50",
      receivables: "200",
      netCollected: "3750",
      platformFee: "375",
      partnerShare: "3375",
      payoutDue: "3375",
      status: "closed",
    },
    {
      branchId: outsideBranchId!,
      businessDate,
      platformFeePercent: "10",
      partnerSharePercent: "90",
      grossCollected: "99999",
      refunds: "0",
      adjustments: "0",
      receivables: "0",
      netCollected: "99999",
      platformFee: "9999",
      partnerShare: "90000",
      payoutDue: "90000",
      status: "closed",
    },
  ]);
  testSettlementBranchIds = [scopedBranchId!, outsideBranchId!];
}

before(async () => {
  originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  await syncBuiltInAccessControl();

  const [existingPartner] = await db.select({ id: partnersTable.id })
    .from(partnersTable)
    .where(eq(partnersTable.status, "active"))
    .orderBy(partnersTable.createdAt)
    .limit(1);
  partnerId = existingPartner?.id;
  if (!partnerId) {
    const [organization] = await db.insert(organizationsTable).values({
      organizationCode: `DEV-BI-${runId}`,
      organizationName: `Device BI integration ${runId}`,
    }).returning({ id: organizationsTable.id });
    createdOrganizationId = organization.id;
    const [partner] = await db.insert(partnersTable).values({
      organizationId: organization.id,
      partnerCode: `DEV-BI-${runId}`,
      partnerName: `Device BI integration ${runId}`,
    }).returning({ id: partnersTable.id });
    partnerId = partner.id;
    createdPartnerId = partner.id;
  }

  const [scopedBranch] = await db.insert(branchesTable).values({
    name: `Device BI scoped ${runId}`,
    address: "Integration test location",
    status: "open",
  }).returning({ id: branchesTable.id });
  scopedBranchId = scopedBranch.id;
  const [outsideBranch] = await db.insert(branchesTable).values({
    name: `Device BI outside ${runId}`,
    address: "Integration test outside location",
    status: "open",
  }).returning({ id: branchesTable.id });
  outsideBranchId = outsideBranch.id;
  const [location] = await db.insert(locationsTable).values({
    partnerId,
    legacyBranchId: scopedBranch.id,
    locationCode: `DEV-BI-${runId}`,
    locationName: `Scoped BI test ${runId}`,
    address: "Integration test location",
    status: "active",
  }).returning({ id: locationsTable.id });
  scopedLocationId = location.id;

  const app = express();
  app.use(express.json());
  app.use("/api", devicesRouter);
  app.use("/api", dashboardRouter);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  if (server?.listening) {
    server.close();
    await once(server, "close");
  }
  const deviceIds = [scopedDeviceId, outsideDeviceId].filter((id): id is number => id !== undefined);
  if (deviceIds.length) {
    await db.delete(deviceMaintenanceTable).where(inArray(deviceMaintenanceTable.deviceId, deviceIds));
    await db.delete(deviceEventsTable).where(inArray(deviceEventsTable.deviceId, deviceIds));
    await db.delete(devicesTable).where(inArray(devicesTable.id, deviceIds));
  }
  if (testSettlementBranchIds.length) {
    await db.delete(dailySettlementsTable).where(inArray(dailySettlementsTable.branchId, testSettlementBranchIds));
  }
  if (testTransactionBranchIds.length) {
    await db.delete(branchTransactionsTable).where(inArray(branchTransactionsTable.branchId, testTransactionBranchIds));
  }
  if (testAlertIds.length) await db.delete(alertsTable).where(inArray(alertsTable.id, testAlertIds));
  if (testEntitlementIds.length) {
    await db.delete(packageLedgerTable).where(inArray(packageLedgerTable.entitlementId, testEntitlementIds));
    await db.delete(customerPackageEntitlementsTable).where(inArray(customerPackageEntitlementsTable.id, testEntitlementIds));
  }
  if (testPackageId) await db.delete(servicePackagesTable).where(eq(servicePackagesTable.id, testPackageId));
  if (scopedBoxId || outsideBoxId) {
    const boxIds = [scopedBoxId, outsideBoxId].filter((id): id is number => id !== undefined);
    await db.delete(washSessionsTable).where(inArray(washSessionsTable.boxId, boxIds));
    await db.delete(washBoxesTable).where(inArray(washBoxesTable.id, boxIds));
  }
  if (scopedLocationId) {
    await db.delete(locationsTable).where(eq(locationsTable.id, scopedLocationId));
  }
  const branchIds = [scopedBranchId, outsideBranchId].filter((id): id is number => id !== undefined);
  if (branchIds.length) {
    await db.delete(branchesTable).where(inArray(branchesTable.id, branchIds));
  }
  if (testUserIds.length) await db.delete(usersTable).where(inArray(usersTable.id, testUserIds));
  if (createdPartnerId) await db.delete(partnersTable).where(eq(partnersTable.id, createdPartnerId));
  if (createdOrganizationId) await db.delete(organizationsTable).where(eq(organizationsTable.id, createdOrganizationId));
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
});

test("device inventory, BI, commands, and maintenance remain in the assigned branch scope", async () => {
  assert.ok(scopedBranchId);
  assert.ok(outsideBranchId);
  const scopedDevice = await createDevice(scopedBranchId, `S-${runId}`);
  const outsideDevice = await createDevice(outsideBranchId, `O-${runId}`);
  scopedDeviceId = scopedDevice.id;
  outsideDeviceId = outsideDevice.id;
  await seedBiFacts();

  const partnerDevices = await request("partner", "/api/devices");
  assert.equal(partnerDevices.response.status, 200);
  const partnerDeviceIds = (partnerDevices.body as Array<{ id: number }>).map((device) => device.id);
  assert.ok(partnerDeviceIds.includes(scopedDevice.id));
  assert.ok(!partnerDeviceIds.includes(outsideDevice.id));
  const hiddenDevice = await request("partner", `/api/devices/${outsideDevice.id}`);
  assert.equal(hiddenDevice.response.status, 404);
  const forbiddenRegistration = await request("partner", "/api/devices", "POST", {
    branchId: outsideBranchId,
    deviceType: "Must not be created",
    iotTopic: `washconnect/outside/${runId}`,
  });
  assert.equal(forbiddenRegistration.response.status, 404);

  const report = await request("partner", "/api/dashboard/bi");
  assert.equal(report.response.status, 200);
  const reportBody = report.body as {
    branches: Array<{ branchId: number }>;
    summary: { totalDevices: number };
  };
  const partnerBranchIds = reportBody.branches.map((branch) => branch.branchId);
  assert.ok(partnerBranchIds.includes(scopedBranchId));
  assert.ok(!partnerBranchIds.includes(outsideBranchId));
  assert.equal(reportBody.summary.totalDevices, partnerDeviceIds.length);
  const reportFrom = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const reportTo = new Date().toISOString().slice(0, 10);
  const scopedReport = await request("partner", `/api/dashboard/bi?branchId=${scopedBranchId}&from=${reportFrom}&to=${reportTo}`);
  assert.equal(scopedReport.response.status, 200);
  const scopedBi = scopedReport.body as {
    summary: {
      revenue: number;
      grossCollected: number;
      refunds: number;
      adjustments: number;
      receivables: number;
      netCollected: number;
      settledGrossCollected: number;
      settledRefunds: number;
      settledNetCollected: number;
      settlementVariance: number;
      completedWashes: number;
      uniqueCustomers: number;
      repeatCustomers: number;
      packageRedemptions: number;
      packageExchanges: number;
      payoutDue: number;
      settlementCount: number;
    };
    byMode: Array<{ mode: string; washes: number; revenue: number }>;
    trend: Array<{ date: string; grossCollected: number; refunds: number; netCollected: number }>;
    branches: Array<{
      branchId: number;
      activeSessions: number;
      grossCollected: number;
      refunds: number;
      adjustments: number;
      receivables: number;
      netCollected: number;
      settledGrossCollected: number;
      settledRefunds: number;
      settledNetCollected: number;
      settlementVariance: number;
      payoutDue: number;
      settlementCount: number;
      packageExchanges: number;
    }>;
  };
  assert.equal(scopedBi.summary.revenue, 3500);
  assert.equal(scopedBi.summary.completedWashes, 2);
  assert.equal(scopedBi.summary.uniqueCustomers, 1);
  assert.equal(scopedBi.summary.repeatCustomers, 1);
  assert.equal(scopedBi.summary.packageRedemptions, 1);
  assert.equal(scopedBi.summary.payoutDue, 3375);
  assert.equal(scopedBi.summary.grossCollected, 4000);
  assert.equal(scopedBi.summary.refunds, 300, "pending refund requests must not be counted as refunds");
  assert.equal(scopedBi.summary.adjustments, 50);
  assert.equal(scopedBi.summary.receivables, 200);
  assert.equal(scopedBi.summary.netCollected, 3750);
  assert.equal(scopedBi.summary.settledGrossCollected, 4000);
  assert.equal(scopedBi.summary.settledRefunds, 300);
  assert.equal(scopedBi.summary.settledNetCollected, 3750);
  assert.equal(scopedBi.summary.settlementVariance, 0);
  assert.equal(scopedBi.summary.packageExchanges, 1);
  assert.equal(scopedBi.summary.settlementCount, 1);
  assert.equal(scopedBi.branches[0]?.grossCollected, 4000);
  assert.equal(scopedBi.branches[0]?.refunds, 300);
  assert.equal(scopedBi.branches[0]?.adjustments, 50);
  assert.equal(scopedBi.branches[0]?.receivables, 200);
  assert.equal(scopedBi.branches[0]?.netCollected, 3750);
  assert.equal(scopedBi.branches[0]?.settledGrossCollected, 4000);
  assert.equal(scopedBi.branches[0]?.settledRefunds, 300);
  assert.equal(scopedBi.branches[0]?.settledNetCollected, 3750);
  assert.equal(scopedBi.branches[0]?.settlementVariance, 0);
  assert.equal(scopedBi.branches[0]?.payoutDue, 3375);
  assert.equal(scopedBi.branches[0]?.settlementCount, 1);
  assert.equal(scopedBi.branches[0]?.packageExchanges, 1);
  assert.deepEqual(
    scopedBi.trend.reduce((totals, item) => [
      totals[0] + item.grossCollected,
      totals[1] + item.refunds,
      totals[2] + item.netCollected,
    ], [0, 0, 0]),
    [4000, 300, 3750],
    "daily report totals must reconcile to the transaction ledger without reserved refunds",
  );
  await db.update(dailySettlementsTable).set({
    refunds: "350",
    netCollected: "3700",
    payoutDue: "3330",
  }).where(eq(dailySettlementsTable.branchId, scopedBranchId));
  const mismatchedReport = await request("partner", `/api/dashboard/bi?branchId=${scopedBranchId}&from=${reportFrom}&to=${reportTo}`);
  assert.equal(mismatchedReport.response.status, 200);
  assert.equal((mismatchedReport.body as { summary: { settlementVariance: number } }).summary.settlementVariance, 50);
  assert.equal((mismatchedReport.body as { branches: Array<{ settlementVariance: number }> }).branches[0]?.settlementVariance, 50);
  assert.deepEqual(scopedBi.byMode.map((item) => item.mode).sort(), ["foam", "high_pressure"]);
  assert.equal(scopedBi.branches[0]?.activeSessions, 1);
  const invisibleBranchReport = await request("partner", `/api/dashboard/bi?branchId=${outsideBranchId}`);
  assert.equal(invisibleBranchReport.response.status, 200);
  assert.equal((invisibleBranchReport.body as { summary: { revenue: number } }).summary.revenue, 0);

  const scopedMaintenance = await scheduleMaintenance(scopedDevice.id, "scoped");
  scopedMaintenanceId = scopedMaintenance.id;
  const outsideMaintenance = await scheduleMaintenance(outsideDevice.id, "outside");
  outsideMaintenanceId = outsideMaintenance.id;
  const partnerMaintenance = await request("partner", "/api/device-maintenance");
  assert.equal(partnerMaintenance.response.status, 200);
  const partnerMaintenanceIds = (partnerMaintenance.body as Array<{ id: number }>).map((item) => item.id);
  assert.ok(partnerMaintenanceIds.includes(scopedMaintenance.id));
  assert.ok(!partnerMaintenanceIds.includes(outsideMaintenance.id));

  const start = await request("super_admin", `/api/device-maintenance/${scopedMaintenance.id}`, "PATCH", { status: "in_progress" });
  assert.equal(start.response.status, 200);
  assert.equal((start.body as { status: string }).status, "in_progress");
  const complete = await request("super_admin", `/api/device-maintenance/${scopedMaintenance.id}`, "PATCH", { status: "completed" });
  assert.equal(complete.response.status, 200);
  assert.equal((complete.body as { status: string }).status, "completed");

  const idempotencyKey = randomUUID();
  const command1 = await request("super_admin", `/api/devices/${scopedDevice.id}/restart`, "POST", { idempotencyKey });
  const command2 = await request("super_admin", `/api/devices/${scopedDevice.id}/restart`, "POST", { idempotencyKey });
  assert.equal(command1.response.status, 201);
  assert.equal(command2.response.status, 200);
  assert.equal((command1.body as { id: number }).id, (command2.body as { id: number }).id);
  assert.equal((command1.body as { simulated: boolean }).simulated, true);

  const [unchangedDevice] = await db.select().from(devicesTable).where(eq(devicesTable.id, scopedDevice.id));
  assert.equal(unchangedDevice.status, "offline");
  assert.equal(unchangedDevice.lastOnline, null);

  const issue = await request("partner", `/api/devices/${scopedDevice.id}/issues`, "POST", {
    severity: "critical",
    message: "Test pressure controller reports a critical fault",
  });
  assert.equal(issue.response.status, 201);
  assert.equal((issue.body as { eventType: string }).eventType, "issue_reported");
  const [faultedDevice] = await db.select().from(devicesTable).where(eq(devicesTable.id, scopedDevice.id));
  assert.equal(faultedDevice.status, "error");

  const statusKey = randomUUID();
  const simulatedStatus1 = await request("partner", `/api/devices/${scopedDevice.id}/simulate-status`, "POST", {
    status: "online",
    idempotencyKey: statusKey,
  });
  const simulatedStatus2 = await request("partner", `/api/devices/${scopedDevice.id}/simulate-status`, "POST", {
    status: "online",
    idempotencyKey: statusKey,
  });
  assert.equal(simulatedStatus1.response.status, 201);
  assert.equal(simulatedStatus2.response.status, 200);
  assert.equal((simulatedStatus1.body as { simulated: boolean }).simulated, true);
  const [simulatedDevice] = await db.select().from(devicesTable).where(eq(devicesTable.id, scopedDevice.id));
  assert.equal(simulatedDevice.status, "online");
  assert.ok(simulatedDevice.lastOnline instanceof Date);

  const adminReport = await request("super_admin", "/api/dashboard/bi");
  assert.equal(adminReport.response.status, 200);
  const adminBranches = (adminReport.body as { branches: Array<{ branchId: number }> }).branches;
  assert.ok(adminBranches.some((branch) => branch.branchId === scopedBranchId));
  assert.ok(adminBranches.some((branch) => branch.branchId === outsideBranchId));
});

test("dashboard alerts exclude resolved records", async () => {
  const alertToken = `alert-${runId}`;
  const alerts = await db.insert(alertsTable).values([
    { level: "warning", message: `${alertToken}-open`, resolved: false },
    { level: "warning", message: `${alertToken}-resolved`, resolved: true },
  ]).returning({ id: alertsTable.id });
  testAlertIds = alerts.map((alert) => alert.id);
  const alertResponse = await request("super_admin", "/api/dashboard/alerts");
  assert.equal(alertResponse.response.status, 200);
  const alertMessages = (alertResponse.body as Array<{ message: string; resolved: boolean }>).map((alert) => alert.message);
  assert.ok(alertMessages.includes(`${alertToken}-open`));
  assert.ok(!alertMessages.includes(`${alertToken}-resolved`));
});
