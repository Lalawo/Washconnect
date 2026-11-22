import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { eq, inArray } from "drizzle-orm";
import {
  auditLogsTable,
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
  vehiclesTable,
} from "@workspace/db";
import dashboardRouter from "../src/routes/dashboard";
import devicesRouter from "../src/routes/devices";
import adminAuditRouter from "../src/routes/adminAudit";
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
let testVehicleIds: number[] = [];
let testAuditId: string | undefined;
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
    { name: `BI repeat ${runId}`, phone: `+843${runId.slice(0, 9)}`, passwordHash: "integration-test", customerType: "individual" },
    { name: `BI outside ${runId}`, phone: `+844${runId.slice(0, 9)}`, passwordHash: "integration-test", customerType: "business" },
  ]).returning({ id: usersTable.id });
  testUserIds = users.map((user) => user.id);
  const [vehicle] = await db.insert(vehiclesTable).values({
    customerId: users[0]!.id,
    plateNumber: `BI-${runId}`,
    vehicleType: "car",
    model: "Test sedan",
  }).returning({ id: vehiclesTable.id });
  testVehicleIds = [vehicle.id];

  const startedAt = new Date(Date.now() - 60 * 60 * 1000);
  await db.insert(washSessionsTable).values([
    { boxId: scopedBox.id, boxCode: `BI-S-${runId}`, userId: users[0]!.id, plateNumber: `BI-${runId}`, status: "completed", currentMode: "foam", startTime: startedAt, endTime: new Date(startedAt.getTime() + 20 * 60 * 1000), durationSeconds: 1200, totalAmount: "1200.00" },
    { boxId: scopedBox.id, boxCode: `BI-S-${runId}`, userId: users[0]!.id, plateNumber: `BI-${runId}`, status: "completed", currentMode: "high_pressure", startTime: new Date(startedAt.getTime() + 25 * 60 * 1000), endTime: new Date(startedAt.getTime() + 45 * 60 * 1000), durationSeconds: 1200, totalAmount: "2300.00" },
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
    },
    {
      entitlementId: entitlements[1]!.id,
      action: "redeem",
      remainingDelta: -1,
      remainingAfter: 9,
      reservedAfter: 0,
      branchId: outsideBranchId!,
      idempotencyKey: `BI-O-${runId}`,
    },
  ]);

  const today = new Date().toISOString().slice(0, 10);
  await db.insert(dailySettlementsTable).values([
    {
      branchId: scopedBranchId!,
      businessDate: today,
      platformFeePercent: "10",
      partnerSharePercent: "90",
      grossCollected: "1000",
      refunds: "0",
      adjustments: "0",
      receivables: "0",
      netCollected: "1000",
      platformFee: "100",
      partnerShare: "900",
      payoutDue: "900",
      status: "closed",
    },
    {
      branchId: outsideBranchId!,
      businessDate: today,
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
  app.use("/api", adminAuditRouter);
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
  if (testAuditId) await db.delete(auditLogsTable).where(eq(auditLogsTable.id, testAuditId));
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
  if (testVehicleIds.length) await db.delete(vehiclesTable).where(inArray(vehiclesTable.id, testVehicleIds));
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
  const scopedReport = await request("partner", `/api/dashboard/bi?branchId=${scopedBranchId}`);
  assert.equal(scopedReport.response.status, 200);
  const scopedBi = scopedReport.body as {
    summary: {
      revenue: number;
      completedWashes: number;
      uniqueCustomers: number;
      uniqueVehicles: number;
      repeatCustomers: number;
      packageRedemptions: number;
      payoutDue: number;
    };
    byMode: Array<{ mode: string; washes: number; revenue: number }>;
    branches: Array<{ branchId: number; activeSessions: number }>;
  };
  assert.equal(scopedBi.summary.revenue, 3500);
  assert.equal(scopedBi.summary.completedWashes, 2);
  assert.equal(scopedBi.summary.uniqueCustomers, 1);
  assert.equal(scopedBi.summary.uniqueVehicles, 1);
  assert.equal(scopedBi.summary.repeatCustomers, 1);
  assert.equal(scopedBi.summary.packageRedemptions, 1);
  assert.equal(scopedBi.summary.payoutDue, 900);
  assert.deepEqual(scopedBi.byMode.map((item) => item.mode).sort(), ["foam", "high_pressure"]);
  assert.equal(scopedBi.branches[0]?.activeSessions, 1);
  const invisibleBranchReport = await request("partner", `/api/dashboard/bi?branchId=${outsideBranchId}`);
  assert.equal(invisibleBranchReport.response.status, 200);
  assert.equal((invisibleBranchReport.body as { summary: { revenue: number } }).summary.revenue, 0);

  const filteredReport = await request("partner", `/api/dashboard/bi?branchId=${scopedBranchId}&model=foam&vehicleType=car&customerType=individual`);
  assert.equal(filteredReport.response.status, 200);
  const filteredBody = filteredReport.body as {
    summary: { completedWashes: number; uniqueVehicles: number };
    byVehicleType: Array<{ vehicleType: string; washes: number }>;
    byCustomerType: Array<{ customerType: string; washes: number }>;
  };
  assert.equal(filteredBody.summary.completedWashes, 1);
  assert.equal(filteredBody.summary.uniqueVehicles, 1);
  assert.deepEqual(filteredBody.byVehicleType, [{ vehicleType: "car", washes: 1 }]);
  assert.deepEqual(filteredBody.byCustomerType, [{ customerType: "individual", washes: 1 }]);

  const auditFixture = await db.insert(auditLogsTable).values({
    userId: null,
    portalType: "super_admin",
    action: `redaction_test_${runId}`,
    module: `audit_test_${runId}`,
    entityType: "test_entity",
    entityId: `entity-${runId}`,
    beforeData: { apiKey: "must-not-be-returned", label: "before" },
    afterData: { accessToken: "must-not-be-returned", label: "after" },
  }).returning({ id: auditLogsTable.id });
  testAuditId = auditFixture[0]!.id;
  const auditRead = await request("super_admin", `/api/admin/audit-logs?module=audit_test_${runId}&action=redaction_test_${runId}`);
  assert.equal(auditRead.response.status, 200, JSON.stringify(auditRead.body));
  const auditItem = (auditRead.body as { items: Array<{ beforeData: Record<string, unknown>; afterData: Record<string, unknown> }> }).items[0]!;
  assert.equal(auditItem.beforeData.apiKey, "[REDACTED]");
  assert.equal(auditItem.beforeData.label, "before");
  assert.equal(auditItem.afterData.accessToken, "[REDACTED]");
  const partnerAuditRead = await request("partner", "/api/admin/audit-logs");
  assert.equal(partnerAuditRead.response.status, 403);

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
