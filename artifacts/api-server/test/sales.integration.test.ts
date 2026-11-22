import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { eq, inArray } from "drizzle-orm";
import {
  auditLogsTable,
  appUsersTable,
  branchTransactionsTable,
  branchesTable,
  commercialOrderLinesTable,
  commercialOrdersTable,
  customerPackageEntitlementsTable,
  db,
  loyaltyProgramEventsTable,
  loyaltyProgramVersionsTable,
  loyaltyProgramsTable,
  packageLedgerTable,
  paymentAllocationsTable,
  paymentLedgerTable,
  paymentReceiptsTable,
  refundRequestsTable,
  rolesTable,
  servicePackagesTable,
  userDataScopesTable,
  userRoleAssignmentsTable,
  usersTable,
  washServicesTable,
} from "@workspace/db";
import packagesRouter from "../src/routes/packages";
import salesRouter from "../src/routes/sales";
import { syncBuiltInAccessControl } from "../src/routes/auth";

let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
let baseUrl = "";
let previousNodeEnv: string | undefined;
let reviewer: typeof appUsersTable.$inferSelect | undefined;
let customerId: number | undefined;
let branchId: number | undefined;
let packageId: number | undefined;
let serviceId: number | undefined;
let programId: number | undefined;
let ledgerExportBatchGate: { reached: () => void; resume?: () => void } | undefined;
const orderIds: number[] = [];
const paymentIds: number[] = [];
const refundIds: number[] = [];
const entitlementIds: number[] = [];
const exportAuditIds: string[] = [];
const runId = randomUUID().replaceAll("-", "").slice(0, 12);

async function request(
  path: string,
  method = "GET",
  body?: unknown,
  role: "super_admin" | "reviewer" = "super_admin",
) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      "x-washconnect-dev-portal": "super_admin",
      ...(role === "reviewer" ? { "x-sales-reviewer": "true" } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return {
    response,
    body: text ? JSON.parse(text) as Record<string, any> : null,
  };
}

before(async () => {
  previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  await syncBuiltInAccessControl();

  const [platformRole] = await db.select().from(rolesTable)
    .where(eq(rolesTable.roleCode, "platform_super_admin")).limit(1);
  assert.ok(platformRole, "built-in platform role should exist");
  const [reviewerRow] = await db.insert(appUsersTable).values({
    clerkUserId: `sales-reviewer-${runId}`,
    email: `sales-reviewer-${runId}@example.test`,
    displayName: "Sales integration reviewer",
    status: "active",
  }).returning();
  reviewer = reviewerRow;
  await db.insert(userRoleAssignmentsTable).values({
    userId: reviewer.id,
    roleId: platformRole.id,
    status: "active",
  });
  await db.insert(userDataScopesTable).values({
    userId: reviewer.id,
    scopeType: "PLATFORM",
    scopeId: null,
    accessLevel: "ADMIN",
    status: "active",
  });

  const [customer] = await db.insert(usersTable).values({
    name: `Sales integration customer ${runId}`,
    phone: `+843${runId.slice(0, 9)}`,
    passwordHash: "integration-test-only",
    role: "customer",
  }).returning({ id: usersTable.id });
  customerId = customer.id;
  const [branch] = await db.insert(branchesTable).values({
    name: `Sales integration branch ${runId}`,
    address: "Test-only branch",
    status: "open",
  }).returning({ id: branchesTable.id });
  branchId = branch.id;
  const [servicePackage] = await db.insert(servicePackagesTable).values({
    packageCode: `SALE-${runId}`,
    packageName: "Two-use integration package",
    description: "Test package with immutable order terms",
    price: "10000.00",
    includedUses: 2,
    validDays: 60,
    coveredVehicleTypes: ["car"],
    coveredModes: ["manual"],
    targetAudience: ["individual"],
    salesChannels: ["admin"],
    benefits: [],
    status: "active",
  }).returning({ id: servicePackagesTable.id });
  packageId = servicePackage.id;
  const [service] = await db.insert(washServicesTable).values({
    branchId,
    code: `SALE-SVC-${runId}`,
    name: "Integration express wash",
    price: "1234.50",
    isActive: true,
  }).returning({ id: washServicesTable.id });
  serviceId = service.id;

  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    if (req.header("x-sales-reviewer") === "true" && reviewer) res.locals.appUser = reviewer;
    next();
  });
  app.use((req, res, next) => {
    const gate = ledgerExportBatchGate;
    if (
      gate &&
      req.path === "/api/sales/ledger/export" &&
      req.header("x-test-pause-export-after-first-batch") === "true"
    ) {
      const originalWrite = res.write.bind(res);
      let writes = 0;
      let pausedArgs: unknown[] | undefined;
      (res as any).write = (...args: unknown[]) => {
        writes += 1;
        if (writes === 501) {
          pausedArgs = args;
          gate.reached();
          return false;
        }
        return (originalWrite as (...writeArgs: unknown[]) => boolean)(...args);
      };
      gate.resume = () => {
        (res as any).write = originalWrite;
        if (!pausedArgs) return;
        (originalWrite as (...writeArgs: unknown[]) => boolean)(...pausedArgs);
        pausedArgs = undefined;
        setImmediate(() => res.emit("drain"));
      };
    }
    next();
  });
  app.use("/api", packagesRouter);
  app.use("/api/sales", salesRouter);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  if (server?.listening) {
    server.close();
    await once(server, "close");
  }
  if (orderIds.length) {
    await db.delete(paymentLedgerTable).where(inArray(paymentLedgerTable.orderId, orderIds));
    await db.delete(paymentAllocationsTable).where(inArray(paymentAllocationsTable.orderId, orderIds));
    await db.delete(refundRequestsTable).where(inArray(refundRequestsTable.orderId, orderIds));
    await db.delete(paymentReceiptsTable).where(inArray(paymentReceiptsTable.orderId, orderIds));
    await db.delete(commercialOrderLinesTable).where(inArray(commercialOrderLinesTable.orderId, orderIds));
    await db.delete(commercialOrdersTable).where(inArray(commercialOrdersTable.id, orderIds));
  }
  if (exportAuditIds.length) {
    await db.delete(auditLogsTable).where(inArray(auditLogsTable.id, exportAuditIds));
  }
  if (entitlementIds.length) {
    await db.delete(packageLedgerTable).where(inArray(packageLedgerTable.entitlementId, entitlementIds));
    await db.delete(customerPackageEntitlementsTable).where(inArray(customerPackageEntitlementsTable.id, entitlementIds));
  }
  if (refundIds.length) await db.delete(refundRequestsTable).where(inArray(refundRequestsTable.id, refundIds));
  if (paymentIds.length) {
    await db.delete(paymentLedgerTable).where(inArray(paymentLedgerTable.paymentReceiptId, paymentIds));
    await db.delete(paymentAllocationsTable).where(inArray(paymentAllocationsTable.paymentReceiptId, paymentIds));
    await db.delete(paymentReceiptsTable).where(inArray(paymentReceiptsTable.id, paymentIds));
  }
  if (branchId) await db.delete(branchTransactionsTable).where(eq(branchTransactionsTable.branchId, branchId));
  if (serviceId) await db.delete(washServicesTable).where(eq(washServicesTable.id, serviceId));
  if (packageId) await db.delete(servicePackagesTable).where(eq(servicePackagesTable.id, packageId));
  if (programId) {
    await db.delete(loyaltyProgramEventsTable).where(eq(loyaltyProgramEventsTable.programId, programId));
    await db.delete(loyaltyProgramVersionsTable).where(eq(loyaltyProgramVersionsTable.programId, programId));
    await db.delete(loyaltyProgramsTable).where(eq(loyaltyProgramsTable.id, programId));
  }
  if (customerId) await db.delete(usersTable).where(eq(usersTable.id, customerId));
  if (branchId) await db.delete(branchesTable).where(eq(branchesTable.id, branchId));
  if (reviewer) {
    await db.delete(userDataScopesTable).where(eq(userDataScopesTable.userId, reviewer.id));
    await db.delete(userRoleAssignmentsTable).where(eq(userRoleAssignmentsTable.userId, reviewer.id));
    await db.delete(appUsersTable).where(eq(appUsersTable.id, reviewer.id));
  }
  if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = previousNodeEnv;
});

test("programs require a second administrator and preserve version history", async () => {
  const created = await request("/api/programs", "POST", {
    programCode: `PROMO-${runId}`,
    programName: "Reviewable package program",
    description: "Integration test",
    programType: "promotion",
    startsAt: null,
    endsAt: null,
    targetAudience: ["individual"],
    coveredVehicleTypes: ["car"],
    serviceCodes: [],
    partnerIds: [],
    branchIds: [],
    salesChannels: ["admin"],
    conditions: { minVisits: 2 },
  });
  assert.equal(created.response.status, 201, JSON.stringify(created.body));
  programId = created.body.id;
  assert.equal(created.body.status, "draft");
  assert.equal(created.body.version, 1);

  const submitted = await request(`/api/programs/${programId}/submit`, "POST");
  assert.equal(submitted.response.status, 200, JSON.stringify(submitted.body));
  assert.equal(submitted.body.status, "pending_review");
  const selfApproval = await request(`/api/programs/${programId}/approve`, "POST");
  assert.equal(selfApproval.response.status, 409);
  const approve = await request(`/api/programs/${programId}/approve`, "POST", { note: "Independent review" }, "reviewer");
  assert.equal(approve.response.status, 200, JSON.stringify(approve.body));
  assert.equal(approve.body.status, "approved");
  const publish = await request(`/api/programs/${programId}/publish`, "POST", {}, "reviewer");
  assert.equal(publish.response.status, 200, JSON.stringify(publish.body));
  assert.equal(publish.body.status, "active");

  const history = await request(`/api/programs/${programId}/history`);
  assert.equal(history.response.status, 200, JSON.stringify(history.body));
  assert.equal(history.body.versions.length, 1);
  assert.deepEqual(
    history.body.events.map((event: Record<string, unknown>) => event.eventType).sort(),
    ["approved", "created", "published", "submitted"],
  );
});

test("payment evidence upload rejects unsupported file types before signing", async () => {
  const unsupported = await request("/api/sales/payment-attachments/upload-url", "POST", {
    name: "transfer.txt",
    size: 32,
    contentType: "text/plain",
  });
  assert.equal(unsupported.response.status, 400);
});

test("review alerts surface only pending receipts and undecided refunds to platform reviewers", async () => {
  const [order] = await db.insert(commercialOrdersTable).values({
    publicId: `ALERT-${runId}`,
    orderType: "service",
    customerId: customerId!,
    branchId: branchId!,
    subtotal: "2000.00",
    totalAmount: "2000.00",
    dueAmount: "2000.00",
    termsSnapshot: {},
    idempotencyKey: `review-alert-order-${runId}`,
  }).returning({ id: commercialOrdersTable.id });
  orderIds.push(order.id);
  const [receipt] = await db.insert(paymentReceiptsTable).values({
    publicId: `ALERT-PMT-${runId}`,
    orderId: order.id,
    amount: "1000.00",
    paymentMethod: "bank_transfer",
    status: "pending_verification",
    idempotencyKey: `review-alert-receipt-${runId}`,
  }).returning({ id: paymentReceiptsTable.id });
  paymentIds.push(receipt.id);
  const [refund] = await db.insert(refundRequestsTable).values({
    publicId: `ALERT-RF-${runId}`,
    orderId: order.id,
    paymentReceiptId: receipt.id,
    amount: "500.00",
    status: "requested",
    reason: "Review alert integration check",
    idempotencyKey: `review-alert-refund-${runId}`,
  }).returning({ id: refundRequestsTable.id });
  refundIds.push(refund.id);

  const alerts = await request("/api/sales/review-alerts");
  assert.equal(alerts.response.status, 200, JSON.stringify(alerts.body));
  assert.ok(alerts.body.receiptCount >= 1);
  assert.ok(alerts.body.refundCount >= 1);
  assert.ok(alerts.body.items.some((item: Record<string, any>) =>
    item.kind === "receipt" && item.recordId === receipt.id && item.orderId === order.id,
  ));
  assert.ok(alerts.body.items.some((item: Record<string, any>) =>
    item.kind === "refund" && item.recordId === refund.id && item.orderId === order.id,
  ));
  const partnerResponse = await fetch(`${baseUrl}/api/sales/review-alerts`, {
    headers: { "x-washconnect-dev-portal": "partner" },
  });
  assert.equal(partnerResponse.status, 403);

  await db.update(paymentReceiptsTable).set({ status: "verified" })
    .where(eq(paymentReceiptsTable.id, receipt.id));
  await db.update(refundRequestsTable).set({ status: "rejected" })
    .where(eq(refundRequestsTable.id, refund.id));
  const clearedAlerts = await request("/api/sales/review-alerts");
  assert.ok(!clearedAlerts.body.items.some((item: Record<string, any>) =>
    item.recordId === receipt.id || item.recordId === refund.id,
  ));
});

test("manual installments issue package rights once and refunds revoke unused uses", async () => {
  const orderKey = `sales-order-${runId}`;
  const orderResult = await request("/api/sales/orders", "POST", {
    orderType: "package",
    customerId,
    branchId: null,
    packageId,
    serviceLines: [],
    discountAmount: 0,
    discountReason: "",
    channel: "admin",
    idempotencyKey: orderKey,
  });
  assert.equal(orderResult.response.status, 201, JSON.stringify(orderResult.body));
  const orderId = orderResult.body.id as number;
  orderIds.push(orderId);
  assert.equal(orderResult.body.status, "pending_payment");
  assert.equal(orderResult.body.packageEntitlementId, null);

  const replayedOrder = await request("/api/sales/orders", "POST", {
    orderType: "package",
    customerId,
    branchId: null,
    packageId,
    serviceLines: [],
    discountAmount: 0,
    discountReason: "",
    channel: "admin",
    idempotencyKey: orderKey,
  });
  assert.equal(replayedOrder.response.status, 200);
  assert.equal(replayedOrder.body.id, orderId);

  const firstReceipt = await request(`/api/sales/orders/${orderId}/payments`, "POST", {
    amount: 5000,
    paymentMethod: "bank_transfer",
    reference: "TEST-TRANSFER-1",
    idempotencyKey: `sales-payment-${runId}-1`,
  });
  assert.equal(firstReceipt.response.status, 201, JSON.stringify(firstReceipt.body));
  paymentIds.push(firstReceipt.body.id);
  const firstVerify = await request(`/api/sales/payments/${firstReceipt.body.id}/verify`, "POST", { verificationNote: "Checked manually" });
  assert.equal(firstVerify.response.status, 200, JSON.stringify(firstVerify.body));
  assert.equal(firstVerify.body.status, "partially_paid");
  assert.equal(firstVerify.body.packageEntitlementId, null, "partial payment must not issue benefits");
  const [beforeFullPayment] = await db.select().from(customerPackageEntitlementsTable)
    .where(eq(customerPackageEntitlementsTable.customerId, customerId!));
  assert.equal(beforeFullPayment, undefined);

  const secondReceipt = await request(`/api/sales/orders/${orderId}/payments`, "POST", {
    amount: 5000,
    paymentMethod: "bank_transfer",
    reference: "TEST-TRANSFER-2",
    idempotencyKey: `sales-payment-${runId}-2`,
  });
  assert.equal(secondReceipt.response.status, 201, JSON.stringify(secondReceipt.body));
  paymentIds.push(secondReceipt.body.id);
  const verified = await request(`/api/sales/payments/${secondReceipt.body.id}/verify`, "POST");
  assert.equal(verified.response.status, 200, JSON.stringify(verified.body));
  assert.equal(verified.body.status, "fulfilled");
  assert.ok(verified.body.packageEntitlementId);
  const entitlementId = verified.body.packageEntitlementId as number;
  entitlementIds.push(entitlementId);
  const verifyRetry = await request(`/api/sales/payments/${secondReceipt.body.id}/verify`, "POST");
  assert.equal(verifyRetry.response.status, 200);
  assert.equal(verifyRetry.body.packageEntitlementId, entitlementId);

  const receiptPageOne = await request(`/api/sales/receipts?order=${orderId}&status=verified&limit=1`);
  assert.equal(receiptPageOne.response.status, 200, JSON.stringify(receiptPageOne.body));
  assert.equal(receiptPageOne.body.total, 2);
  assert.equal(receiptPageOne.body.items.length, 1);
  assert.equal(receiptPageOne.body.items[0].orderId, orderId);
  assert.equal(receiptPageOne.body.items[0].orderPublicId, orderResult.body.publicId);
  assert.equal(receiptPageOne.body.items[0].status, "verified");
  const receiptPageTwo = await request(`/api/sales/receipts?order=${orderId}&status=verified&limit=1&offset=1`);
  assert.equal(receiptPageTwo.response.status, 200, JSON.stringify(receiptPageTwo.body));
  assert.equal(receiptPageTwo.body.total, 2);
  assert.notEqual(receiptPageTwo.body.items[0].id, receiptPageOne.body.items[0].id);
  const noPendingReceipts = await request(`/api/sales/receipts?order=${orderId}&status=pending_verification`);
  assert.equal(noPendingReceipts.response.status, 200);
  assert.equal(noPendingReceipts.body.total, 0);

  const refundRequest = await request(`/api/sales/orders/${orderId}/refund-requests`, "POST", {
    amount: 5000,
    reason: "One unused wash is being returned",
    idempotencyKey: `sales-refund-${runId}`,
  });
  assert.equal(refundRequest.response.status, 201, JSON.stringify(refundRequest.body));
  refundIds.push(refundRequest.body.id);
  const requestedRefunds = await request(`/api/sales/refunds?order=${orderId}&status=requested`);
  assert.equal(requestedRefunds.response.status, 200, JSON.stringify(requestedRefunds.body));
  assert.equal(requestedRefunds.body.total, 1);
  assert.equal(requestedRefunds.body.items[0].id, refundRequest.body.id);
  assert.equal(requestedRefunds.body.items[0].reason, "One unused wash is being returned");
  assert.equal(requestedRefunds.body.items[0].orderPublicId, orderResult.body.publicId);
  const refundAlerts = await request("/api/sales/review-alerts");
  assert.ok(refundAlerts.body.refundCount >= 1);
  assert.ok(refundAlerts.body.items.some((item: Record<string, any>) =>
    item.kind === "refund" && item.recordId === refundRequest.body.id && item.orderId === orderId,
  ));
  const approved = await request(`/api/sales/refunds/${refundRequest.body.id}/approve`, "POST", { note: "Verified unused right" }, "reviewer");
  assert.equal(approved.response.status, 200, JSON.stringify(approved.body));
  const alertsAfterDecision = await request("/api/sales/review-alerts");
  assert.ok(!alertsAfterDecision.body.items.some((item: Record<string, any>) =>
    item.kind === "refund" && item.recordId === refundRequest.body.id,
  ), "refund requests should leave the decision alert feed once decided");
  const processed = await request(`/api/sales/refunds/${refundRequest.body.id}/process`, "POST", {
    manualReference: "MANUAL-REFUND-1",
  });
  assert.equal(processed.response.status, 200, JSON.stringify(processed.body));
  assert.equal(processed.body.status, "partially_refunded");
  const processedRefunds = await request(`/api/sales/refunds?order=${orderId}&status=processed`);
  assert.equal(processedRefunds.response.status, 200, JSON.stringify(processedRefunds.body));
  assert.equal(processedRefunds.body.total, 1);
  assert.equal(processedRefunds.body.items[0].id, refundRequest.body.id);
  const [entitlement] = await db.select().from(customerPackageEntitlementsTable)
    .where(eq(customerPackageEntitlementsTable.id, entitlementId));
  assert.equal(entitlement?.remainingUses, 1);
  const packageLedger = await db.select().from(packageLedgerTable)
    .where(eq(packageLedgerTable.entitlementId, entitlementId));
  assert.equal(packageLedger.filter((entry) => entry.action === "issue").length, 1);
  assert.equal(packageLedger.filter((entry) => entry.action === "refund").length, 1);
  const paymentEvents = await db.select().from(paymentLedgerTable)
    .where(eq(paymentLedgerTable.orderId, orderId));
  assert.equal(paymentEvents.filter((entry) => entry.action === "payment_verified").length, 2);
  assert.equal(paymentEvents.filter((entry) => entry.action === "refund_processed").length, 1);
  const ledgerSearch = await request(`/api/sales/ledger?order=${orderId}&paymentMethod=bank_transfer&status=verified&limit=1`);
  assert.equal(ledgerSearch.response.status, 200, JSON.stringify(ledgerSearch.body));
  assert.equal(ledgerSearch.body.total, 2);
  assert.equal(ledgerSearch.body.items.length, 1);
  assert.equal(ledgerSearch.body.items[0].orderId, orderId);
  assert.equal(ledgerSearch.body.items[0].status, "verified");
  assert.ok(ledgerSearch.body.items[0].paymentReceiptPublicId);
  const nextLedgerPage = await request(`/api/sales/ledger?order=${orderId}&paymentMethod=bank_transfer&status=verified&limit=1&offset=1`);
  assert.equal(nextLedgerPage.response.status, 200);
  assert.notEqual(nextLedgerPage.body.items[0].id, ledgerSearch.body.items[0].id);
  const ledgerCsv = await fetch(`${baseUrl}/api/sales/ledger/export?order=${orderId}&paymentMethod=bank_transfer&status=verified`, {
    headers: { "x-washconnect-dev-portal": "super_admin" },
  });
  assert.equal(ledgerCsv.status, 200);
  assert.match(ledgerCsv.headers.get("content-type") ?? "", /^text\/csv/);
  assert.match(ledgerCsv.headers.get("content-disposition") ?? "", /attachment; filename="washconnect-payment-ledger-/);
  const csvText = Buffer.from(await ledgerCsv.arrayBuffer()).toString("utf8");
  assert.ok(csvText.startsWith("\uFEFF"));
  assert.match(csvText, /"Thời gian giao dịch","Đơn hàng","Cơ sở","Hành động","Số tiền","Tiền tệ","Phương thức","Trạng thái","Người thao tác"/);
  assert.equal(csvText.trim().split(/\r?\n/).length, 3, "export includes all matching rows, not only one page");
  assert.match(csvText, /"Đã xác minh thanh toán"/);
  assert.match(csvText, /"Chuyển khoản ngân hàng"/);
  const exportHistory = await request("/api/sales/ledger/exports");
  assert.equal(exportHistory.response.status, 200, JSON.stringify(exportHistory.body));
  const matchingExport = exportHistory.body.find((entry: Record<string, any>) => entry.filters?.order === String(orderId));
  assert.ok(matchingExport, "the export should be recorded with its applied filters");
  exportAuditIds.push(matchingExport.id);
  const [exportAdmin] = await db.select({ id: appUsersTable.id, displayName: appUsersTable.displayName }).from(appUsersTable)
    .where(eq(appUsersTable.clerkUserId, "dev:smartwash-portal:super_admin")).limit(1);
  assert.ok(exportAdmin);
  assert.equal(matchingExport.actorId, exportAdmin.id);
  assert.equal(matchingExport.actorName, exportAdmin.displayName);
  assert.equal(matchingExport.filters.paymentMethod, "bank_transfer");
  assert.equal(matchingExport.filters.status, "verified");
  assert.deepEqual(
    Object.keys(matchingExport).sort(),
    ["actorId", "actorName", "createdAt", "filters", "id"],
    "the activity response must not expose exported payment records",
  );
  await db.update(auditLogsTable).set({ userId: null }).where(eq(auditLogsTable.id, matchingExport.id));
  const activityAfterAccountRemoval = await request("/api/sales/ledger/exports");
  const preservedExport = activityAfterAccountRemoval.body.find((entry: Record<string, any>) => entry.id === matchingExport.id);
  assert.equal(preservedExport.actorId, exportAdmin.id, "the actor ID should remain after the audit user link is cleared");
  assert.equal(preservedExport.actorName, exportAdmin.displayName, "the actor name should remain after the audit user link is cleared");
  const unauthorizedExportHistory = await fetch(`${baseUrl}/api/sales/ledger/exports`, {
    headers: { "x-washconnect-dev-portal": "partner" },
  });
  assert.equal(unauthorizedExportHistory.status, 403);

  const invalidLedgerRange = await request("/api/sales/ledger?fromDate=2026-12-31&toDate=2026-01-01");
  assert.equal(invalidLedgerRange.response.status, 400);
});

test("ledger CSV export keeps one point-in-time snapshot across batches", async () => {
  const orderResult = await request("/api/sales/orders", "POST", {
    orderType: "package",
    customerId,
    branchId: null,
    packageId,
    serviceLines: [],
    discountAmount: 0,
    discountReason: "",
    channel: "admin",
    idempotencyKey: `sales-export-snapshot-order-${runId}`,
  });
  assert.equal(orderResult.response.status, 201, JSON.stringify(orderResult.body));
  const orderId = orderResult.body.id as number;
  orderIds.push(orderId);

  const largeExportRowCount = 1205;
  const priorLedgerRows = await db.select({ id: paymentLedgerTable.id }).from(paymentLedgerTable)
    .where(eq(paymentLedgerTable.orderId, orderId));
  const mutableSnapshotProbeKey = `sales-export-snapshot-probe-${runId}`;
  await db.insert(paymentLedgerTable).values(Array.from({ length: largeExportRowCount }, (_, index) => ({
    orderId,
    action: index === 600 ? '=2+3,"Late batch"' : index === 650 ? "snapshot_probe_before_change" : "export_batch_probe",
    amount: "1.00",
    idempotencyKey: index === 650 ? mutableSnapshotProbeKey : `sales-export-batch-${runId}-${index}`,
    createdAt: new Date(Date.UTC(2027, 0, 1) + index * 1000),
  })));

  let signalFirstBatch!: () => void;
  const firstBatchReady = new Promise<void>((resolve) => {
    signalFirstBatch = resolve;
  });
  ledgerExportBatchGate = { reached: signalFirstBatch };
  const largeLedgerCsvPromise = fetch(`${baseUrl}/api/sales/ledger/export?order=${orderId}`, {
    headers: {
      "x-washconnect-dev-portal": "super_admin",
      "x-test-pause-export-after-first-batch": "true",
    },
  });
  try {
    await firstBatchReady;
    await db.update(paymentLedgerTable).set({ action: "snapshot_probe_after_change" })
      .where(eq(paymentLedgerTable.idempotencyKey, mutableSnapshotProbeKey));
    await db.insert(paymentLedgerTable).values({
      orderId,
      action: "inserted_during_export",
      amount: "2.00",
      idempotencyKey: `sales-export-snapshot-insert-${runId}`,
      createdAt: new Date(Date.UTC(2027, 0, 1, 0, 10, 50, 500)),
    });
  } finally {
    ledgerExportBatchGate?.resume?.();
    ledgerExportBatchGate = undefined;
  }

  const largeLedgerCsv = await largeLedgerCsvPromise;
  assert.equal(largeLedgerCsv.status, 200);
  const largeCsvText = await largeLedgerCsv.text();
  const largeCsvLines = largeCsvText.split("\r\n");
  assert.equal(largeCsvLines.length, priorLedgerRows.length + largeExportRowCount + 1);
  assert.ok(largeCsvText.includes('"snapshot_probe_before_change"'), "later batches retain values from the export snapshot");
  assert.ok(!largeCsvText.includes('"snapshot_probe_after_change"'), "updates after the snapshot do not rewrite later batches");
  assert.ok(!largeCsvText.includes('"inserted_during_export"'), "rows inserted after the snapshot do not appear in later batches");
  assert.ok(
    largeCsvLines[1]?.startsWith('"2027-01-01T00:20:04.000Z"'),
    "the first streamed record should retain descending timestamp order",
  );
  assert.ok(largeCsvText.includes('"2027-01-01T00:00:00.000Z"'));
  assert.equal(largeCsvLines[largeExportRowCount]?.split(",")[3], '"export_batch_probe"');
  const lateFormulaLineIndex = largeCsvLines.findIndex((line) => line.startsWith('"2027-01-01T00:10:00.000Z"'));
  assert.ok(lateFormulaLineIndex > 500, "the formula-like value should appear after the first streamed batch");
  assert.ok(
    largeCsvLines[lateFormulaLineIndex]?.includes(`"'=2+3,""Late batch"""`),
    "late-batch formula-like text should remain quoted, quote-escaped, and prefixed",
  );

  const exportHistory = await request("/api/sales/ledger/exports");
  const exportRecord = exportHistory.body.find((entry: Record<string, any>) => entry.filters?.order === String(orderId));
  assert.ok(exportRecord, "the point-in-time export should be recorded");
  exportAuditIds.push(exportRecord.id);
});

test("service sales use catalog prices and enter only verified branch receipts", async () => {
  const orderResult = await request("/api/sales/orders", "POST", {
    orderType: "service",
    customerId,
    branchId,
    packageId: null,
    serviceLines: [{ serviceCode: `SALE-SVC-${runId}`, quantity: 2 }],
    discountAmount: 0,
    discountReason: "",
    channel: "admin",
    idempotencyKey: `service-order-${runId}`,
  });
  assert.equal(orderResult.response.status, 201, JSON.stringify(orderResult.body));
  const orderId = orderResult.body.id as number;
  orderIds.push(orderId);
  assert.equal(orderResult.body.totalAmount, 2469);
  assert.equal(orderResult.body.status, "pending_payment");
  const pending = await request(`/api/sales/orders/${orderId}/payments`, "POST", {
    amount: 2469,
    paymentMethod: "bank_transfer",
    reference: "SERVICE-TRANSFER",
    idempotencyKey: `service-payment-${runId}`,
  });
  assert.equal(pending.response.status, 201, JSON.stringify(pending.body));
  paymentIds.push(pending.body.id);
  assert.equal(pending.body.status, "pending_verification");
  const reviewerAlerts = await request("/api/sales/review-alerts");
  assert.equal(reviewerAlerts.response.status, 200, JSON.stringify(reviewerAlerts.body));
  assert.ok(reviewerAlerts.body.receiptCount >= 1);
  assert.ok(reviewerAlerts.body.items.some((item: Record<string, any>) =>
    item.kind === "receipt" && item.recordId === pending.body.id && item.orderId === orderId,
  ));
  const partnerAlerts = await fetch(`${baseUrl}/api/sales/review-alerts`, {
    headers: { "x-washconnect-dev-portal": "partner" },
  });
  assert.equal(partnerAlerts.status, 403, "partner accounts cannot read platform review alerts");
  assert.deepEqual(pending.body.attachments, []);
  const verified = await request(`/api/sales/payments/${pending.body.id}/verify`, "POST");
  assert.equal(verified.response.status, 200, JSON.stringify(verified.body));
  assert.equal(verified.body.paidAmount, 2469);
  const alertsAfterVerification = await request("/api/sales/review-alerts");
  assert.ok(!alertsAfterVerification.body.items.some((item: Record<string, any>) =>
    item.kind === "receipt" && item.recordId === pending.body.id,
  ), "verified receipts should leave the action alert feed");
  const [branchEntry] = await db.select().from(branchTransactionsTable)
    .where(eq(branchTransactionsTable.idempotencyKey, `sales-payment:${pending.body.id}`));
  assert.equal(branchEntry?.transactionType, "payment");
  assert.equal(Number(branchEntry?.amount), 2469);
  const ledgerByBranch = await request(`/api/sales/ledger?branchId=${branchId}&order=${orderId}`);
  assert.equal(ledgerByBranch.response.status, 200, JSON.stringify(ledgerByBranch.body));
  assert.equal(ledgerByBranch.body.total, 3);
  assert.ok(ledgerByBranch.body.items.every((entry: Record<string, any>) => entry.branchId === branchId));
  assert.ok(ledgerByBranch.body.items.every((entry: Record<string, any>) => entry.branchName === `Sales integration branch ${runId}`));
  const receiptsByBranch = await request(`/api/sales/receipts?branchId=${branchId}&order=${orderId}`);
  assert.equal(receiptsByBranch.response.status, 200, JSON.stringify(receiptsByBranch.body));
  assert.equal(receiptsByBranch.body.total, 1);
  assert.equal(receiptsByBranch.body.items[0].branchId, branchId);
  assert.equal(receiptsByBranch.body.items[0].branchName, `Sales integration branch ${runId}`);
  assert.deepEqual(receiptsByBranch.body.items[0].attachments, []);
  const originalBranchName = `Sales integration branch ${runId}`;
  await db.update(branchesTable).set({ name: '=2+3,"North"' }).where(eq(branchesTable.id, branchId!));
  const unsafeTextCsvResponse = await fetch(`${baseUrl}/api/sales/ledger/export?order=${orderId}`, {
    headers: { "x-washconnect-dev-portal": "super_admin" },
  });
  assert.equal(unsafeTextCsvResponse.status, 200);
  const unsafeTextCsv = await unsafeTextCsvResponse.text();
  assert.ok(unsafeTextCsv.includes(`"'=2+3,""North"""`), "text values should be quoted, escaped, and protected from spreadsheet formulas");
  const completedExportHistory = await request("/api/sales/ledger/exports");
  for (const entry of completedExportHistory.body.filter((item: Record<string, any>) => item.filters?.order === String(orderId))) {
    exportAuditIds.push(entry.id);
  }
  await db.update(branchesTable).set({ name: originalBranchName }).where(eq(branchesTable.id, branchId!));
  const branchRefund = await request(`/api/sales/orders/${orderId}/refund-requests`, "POST", {
    amount: 1000,
    reason: "Branch queue filter test",
    idempotencyKey: `service-refund-${runId}`,
  });
  assert.equal(branchRefund.response.status, 201, JSON.stringify(branchRefund.body));
  refundIds.push(branchRefund.body.id);
  const refundsByBranch = await request(`/api/sales/refunds?branchId=${branchId}&order=${orderId}`);
  assert.equal(refundsByBranch.response.status, 200, JSON.stringify(refundsByBranch.body));
  assert.equal(refundsByBranch.body.total, 1);
  assert.equal(refundsByBranch.body.items[0].branchId, branchId);
  assert.equal(refundsByBranch.body.items[0].branchName, originalBranchName);
});
