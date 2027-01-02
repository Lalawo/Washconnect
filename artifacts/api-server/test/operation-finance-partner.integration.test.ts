import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { and, eq, inArray, like } from "drizzle-orm";
import {
  appUsersTable,
  auditLogsTable,
  branchTransactionsTable,
  branchesTable,
  db,
  locationPaymentMethodsTable,
  locationsTable,
  organizationsTable,
  operationShiftsTable,
  partnerPaymentMethodsTable,
  partnersTable,
  paymentMethodsTable,
  rolesTable,
  transactionsTable,
  usersTable,
  userDataScopesTable,
  userRoleAssignmentsTable,
} from "@workspace/db";
import operationFinanceRouter from "../src/routes/operationFinance";
import paymentConfigurationRouter from "../src/routes/paymentConfiguration";
import { requirePermission } from "../src/lib/access-control";
import { syncBuiltInAccessControl } from "../src/routes/auth";

let server: ReturnType<typeof app.listen> | undefined;
let baseUrl = "";
let organizationId: string | undefined;
let partnerId: string | undefined;
let branchId: number | undefined;
let locationId: string | undefined;
let outsideLocationId: string | undefined;
let requester: typeof appUsersTable.$inferSelect | undefined;
let admin: typeof appUsersTable.$inferSelect | undefined;
let cashier: typeof appUsersTable.$inferSelect | undefined;
let locationManager: typeof appUsersTable.$inferSelect | undefined;
let walletCustomerId: number | undefined;
let originalTransactionId: number | undefined;
let walletTransactionId: number | undefined;
let openShiftId: number | undefined;
let cashMethodId: string | undefined;
const runId = crypto.randomUUID().replaceAll("-", "").slice(0, 12);

async function cleanAbandonedTestFixtures() {
  const [oldUsers, oldPartners, oldOrganizations] = await Promise.all([
    db.select({ id: appUsersTable.id }).from(appUsersTable).where(like(appUsersTable.clerkUserId, "finance-%")),
    db.select({ id: partnersTable.id }).from(partnersTable).where(like(partnersTable.partnerCode, "FIN-PARTNER-%")),
    db.select({ id: organizationsTable.id }).from(organizationsTable).where(like(organizationsTable.organizationCode, "FIN-ORG-%")),
  ]);
  const userIds = oldUsers.map((row) => row.id);
  const partnerIds = oldPartners.map((row) => row.id);
  const locations = partnerIds.length
    ? await db.select({ id: locationsTable.id, legacyBranchId: locationsTable.legacyBranchId })
      .from(locationsTable).where(inArray(locationsTable.partnerId, partnerIds))
    : [];
  const locationIds = locations.map((row) => row.id);
  const branchIds = locations.map((row) => row.legacyBranchId)
    .filter((id): id is number => id !== null);
  if (userIds.length) {
    await db.delete(userRoleAssignmentsTable).where(inArray(userRoleAssignmentsTable.userId, userIds));
    await db.delete(userDataScopesTable).where(inArray(userDataScopesTable.userId, userIds));
    await db.delete(auditLogsTable).where(inArray(auditLogsTable.userId, userIds));
  }
  if (partnerIds.length) {
    await db.delete(auditLogsTable).where(inArray(auditLogsTable.partnerId, partnerIds));
    await db.delete(partnerPaymentMethodsTable).where(inArray(partnerPaymentMethodsTable.partnerId, partnerIds));
  }
  if (locationIds.length) {
    await db.delete(auditLogsTable).where(inArray(auditLogsTable.locationId, locationIds));
    await db.delete(locationPaymentMethodsTable).where(inArray(locationPaymentMethodsTable.locationId, locationIds));
  }
  if (branchIds.length) {
    await db.delete(branchTransactionsTable).where(inArray(branchTransactionsTable.branchId, branchIds));
    await db.delete(operationShiftsTable).where(inArray(operationShiftsTable.branchId, branchIds));
  }
  if (locationIds.length) await db.delete(locationsTable).where(inArray(locationsTable.id, locationIds));
  if (branchIds.length) await db.delete(branchesTable).where(inArray(branchesTable.id, branchIds));
  if (userIds.length) await db.delete(appUsersTable).where(inArray(appUsersTable.id, userIds));
  if (partnerIds.length) await db.delete(partnersTable).where(inArray(partnersTable.id, partnerIds));
  if (oldOrganizations.length) {
    await db.delete(organizationsTable).where(inArray(organizationsTable.id, oldOrganizations.map((row) => row.id)));
  }
}

async function request(
  actor: "partner" | "admin" | "cashier" | "manager",
  path: string,
  method = "GET",
  body?: unknown,
) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      "x-test-actor": actor,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return {
    response,
    body: text ? JSON.parse(text) as Record<string, unknown> | unknown[] : null,
  };
}

before(async () => {
  await cleanAbandonedTestFixtures();
  const [organization] = await db.insert(organizationsTable).values({
    organizationCode: `FIN-ORG-${runId}`,
    organizationName: "Partner finance integration",
  }).returning();
  organizationId = organization!.id;
  const [partner] = await db.insert(partnersTable).values({
    organizationId,
    partnerCode: `FIN-PARTNER-${runId}`,
    partnerName: "Partner finance integration",
  }).returning();
  partnerId = partner!.id;

  const users = await db.insert(appUsersTable).values([
    {
      clerkUserId: `finance-partner:${runId}`,
      email: `finance-partner-${runId}@example.test`,
      displayName: "Partner Finance Tester",
      status: "active",
    },
    {
      clerkUserId: `finance-admin:${runId}`,
      email: `finance-admin-${runId}@example.test`,
      displayName: "Super Admin Reviewer",
      status: "active",
    },
    {
      clerkUserId: `finance-cashier:${runId}`,
      email: `finance-cashier-${runId}@example.test`,
      displayName: "Station Cashier",
      status: "active",
    },
    {
      clerkUserId: `finance-manager:${runId}`,
      email: `finance-manager-${runId}@example.test`,
      displayName: "Location Manager",
      status: "active",
    },
  ]).returning();
  requester = users[0]!;
  admin = users[1]!;
  cashier = users[2]!;
  locationManager = users[3]!;

  await syncBuiltInAccessControl();
  const roles = await db.select().from(rolesTable).where(inArray(rolesTable.roleCode, [
    "partner_admin",
    "platform_super_admin",
    "cashier",
    "location_manager",
  ]));
  const partnerRole = roles.find((role) => role.roleCode === "partner_admin");
  const adminRole = roles.find((role) => role.roleCode === "platform_super_admin");
  const cashierRole = roles.find((role) => role.roleCode === "cashier");
  const locationManagerRole = roles.find((role) => role.roleCode === "location_manager");
  assert.ok(partnerRole && adminRole && cashierRole && locationManagerRole, "built-in finance roles must exist");
  await db.insert(userRoleAssignmentsTable).values([
    { userId: requester.id, roleId: partnerRole.id },
    { userId: admin.id, roleId: adminRole.id },
    { userId: cashier.id, roleId: cashierRole.id },
    { userId: locationManager.id, roleId: locationManagerRole.id },
  ]);
  await db.insert(userDataScopesTable).values([
    { userId: requester.id, scopeType: "PARTNER", scopeId: partnerId, accessLevel: "MANAGE" },
    { userId: admin.id, scopeType: "PLATFORM", scopeId: null, accessLevel: "ADMIN" },
  ]);

  const [branch] = await db.insert(branchesTable).values({
    name: "Partner finance test site",
    address: "Integration test",
  }).returning({ id: branchesTable.id });
  branchId = branch!.id;

  const locations = await db.insert(locationsTable).values([
    {
      partnerId,
      legacyBranchId: branchId,
      locationCode: `FIN-SITE-${runId}`,
      locationName: "Partner finance test site",
      status: "active",
    },
    {
      locationCode: `FIN-OUTSIDE-${runId}`,
      locationName: "Unassigned test site",
      status: "active",
    },
  ]).returning({ id: locationsTable.id });
  locationId = locations[0]!.id;
  outsideLocationId = locations[1]!.id;
  await db.insert(userDataScopesTable).values([
    { userId: cashier.id, scopeType: "LOCATION", scopeId: locationId, accessLevel: "MANAGE" },
    { userId: locationManager.id, scopeType: "LOCATION", scopeId: locationId, accessLevel: "MANAGE" },
  ]);

  const [cashMethod] = await db.select({ id: paymentMethodsTable.id })
    .from(paymentMethodsTable).where(eq(paymentMethodsTable.methodCode, "cash")).limit(1);
  assert.ok(cashMethod, "cash method seed must exist");
  cashMethodId = cashMethod.id;
  await db.insert(partnerPaymentMethodsTable).values({
    partnerId,
    methodId: cashMethodId,
    enabled: true,
  });
  await db.insert(locationPaymentMethodsTable).values({
    locationId,
    methodId: cashMethodId,
    enabled: false,
    merchantReference: "leave-this-merchant-ref",
    terminalReference: "leave-this-terminal-ref",
  });

  const [payment] = await db.insert(branchTransactionsTable).values({
    publicId: `FIN-PAY-${runId}`,
    branchId,
    transactionType: "payment",
    paymentMethod: "cash",
    amount: "100.00",
    status: "recorded",
    idempotencyKey: `finance-original-${runId}`,
    actorId: requester.id,
  }).returning({ id: branchTransactionsTable.id });
  originalTransactionId = payment!.id;
  const [walletCustomer] = await db.insert(usersTable).values({
    name: "Refund wallet integration customer",
    phone: `091${runId.slice(0, 7)}`,
    passwordHash: "integration-test-only",
    walletBalance: "10.00",
  }).returning({ id: usersTable.id });
  walletCustomerId = walletCustomer!.id;
  const [walletPayment] = await db.insert(branchTransactionsTable).values({
    publicId: `FIN-WALLET-PAY-${runId}`,
    branchId,
    customerId: walletCustomerId,
    transactionType: "payment",
    paymentMethod: "wallet",
    amount: "50.00",
    status: "recorded",
    idempotencyKey: `finance-wallet-original-${runId}`,
    actorId: requester.id,
  }).returning({ id: branchTransactionsTable.id });
  walletTransactionId = walletPayment!.id;

  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const actor = req.header("x-test-actor");
    res.locals.appUser = actor === "admin"
      ? admin
      : actor === "cashier"
        ? cashier
        : actor === "manager"
          ? locationManager
          : requester;
    next();
  });
  const branchPermission = (req: express.Request, res: express.Response, next: express.NextFunction) =>
    requirePermission(req.method === "GET" ? "operations.read" : "operations.write", {
      branchDomain: "operations",
      requireBranch: true,
    })(req, res, next);
  app.use("/api/operations/transactions", branchPermission);
  app.use("/api/operations/refund-requests", branchPermission);
  app.use("/api/operations/shifts", branchPermission);
  app.use("/api", operationFinanceRouter);
  app.use("/api", paymentConfigurationRouter);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}/api`;
});

after(async () => {
  if (server?.listening) {
    server.close();
    await once(server, "close");
  }
  if (requester || admin) {
    const userIds = [requester?.id, admin?.id, cashier?.id, locationManager?.id].filter((value): value is string => Boolean(value));
    await db.delete(userRoleAssignmentsTable).where(inArray(userRoleAssignmentsTable.userId, userIds));
    await db.delete(userDataScopesTable).where(inArray(userDataScopesTable.userId, userIds));
    await db.delete(auditLogsTable).where(inArray(auditLogsTable.userId, userIds));
  }
  if (branchId !== undefined) {
    await db.delete(branchTransactionsTable).where(eq(branchTransactionsTable.branchId, branchId));
    await db.delete(operationShiftsTable).where(eq(operationShiftsTable.branchId, branchId));
  }
  if (locationId || outsideLocationId) {
    const locationIds = [locationId, outsideLocationId].filter((value): value is string => Boolean(value));
    await db.delete(locationPaymentMethodsTable).where(inArray(locationPaymentMethodsTable.locationId, locationIds));
    await db.delete(locationsTable).where(inArray(locationsTable.id, locationIds));
  }
  if (branchId !== undefined) await db.delete(branchesTable).where(eq(branchesTable.id, branchId));
  if (partnerId && cashMethodId) {
    await db.delete(partnerPaymentMethodsTable).where(and(
      eq(partnerPaymentMethodsTable.partnerId, partnerId),
      eq(partnerPaymentMethodsTable.methodId, cashMethodId),
    ));
  }
  if (requester || admin) {
    const userIds = [requester?.id, admin?.id, cashier?.id, locationManager?.id].filter((value): value is string => Boolean(value));
    if (walletCustomerId) {
      await db.delete(transactionsTable).where(eq(transactionsTable.userId, walletCustomerId));
      await db.delete(usersTable).where(eq(usersTable.id, walletCustomerId));
    }
    await db.delete(appUsersTable).where(inArray(appUsersTable.id, userIds));
  }
  if (partnerId) await db.delete(partnersTable).where(eq(partnersTable.id, partnerId));
  if (organizationId) await db.delete(organizationsTable).where(eq(organizationsTable.id, organizationId));
});

test("partner refund workflow is scoped, approved, auditable and manually processed", async () => {
  assert.ok(branchId && originalTransactionId);
  const created = await request("partner", `/operations/transactions/${originalTransactionId}/refund-requests`, "POST", {
    branchId,
    amount: 30,
    reason: "Duplicate wash charge",
    idempotencyKey: `partner-refund-${runId}`,
  });
  assert.equal(created.response.status, 201);
  const requestId = (created.body as { id: number }).id;
  const requestPublicId = (created.body as { publicId: string }).publicId;
  assert.equal((created.body as { status: string }).status, "requested");
  assert.equal((created.body as { requestedByName: string }).requestedByName, "Partner Finance Tester");
  const prematureProcess = await request("cashier", `/operations/refund-requests/${requestId}/process`, "POST", {
    branchId,
    manualReference: "CASHIER-EARLY",
  });
  assert.equal(prematureProcess.response.status, 409, "staff cannot process an unapproved refund");
  const transactionList = await request("partner", `/operations/transactions?branchId=${branchId}`);
  assert.equal(transactionList.response.status, 200);
  const payment = (transactionList.body as { id: number; refundableAmount: number; pendingRefundAmount: number }[])
    .find((row) => row.id === originalTransactionId);
  assert.equal(payment?.refundableAmount, 70);
  assert.equal(payment?.pendingRefundAmount, 30);

  const overRequest = await request("partner", `/operations/transactions/${originalTransactionId}/refund-requests`, "POST", {
    branchId,
    amount: 80,
    reason: "Amount above remaining balance",
    idempotencyKey: `partner-refund-over-${runId}`,
  });
  assert.equal(overRequest.response.status, 409);

  const unauthorizedList = await request("partner", `/operations/refund-requests?branchId=999999`);
  assert.equal(unauthorizedList.response.status, 404);
  const missingPartnerBranch = await request("partner", "/operations/refund-requests");
  assert.equal(missingPartnerBranch.response.status, 403, "partner search must always be branch-scoped");
  const bypass = await request("partner", `/operations/transactions/${originalTransactionId}/refund`, "POST", {
    branchId,
    amount: 10,
    reason: "Partner bypass attempt",
    idempotencyKey: `partner-direct-${runId}`,
  });
  assert.equal(bypass.response.status, 403);
  const partnerApproval = await request("partner", `/operations/refund-requests/${requestId}/approve`, "POST", { branchId });
  assert.equal(partnerApproval.response.status, 403);

  const approved = await request("admin", `/operations/refund-requests/${requestId}/approve`, "POST", {
    branchId,
    note: "Reviewed transaction evidence.",
  });
  assert.equal(approved.response.status, 200);
  assert.equal((approved.body as { status: string }).status, "approved");
  assert.equal((approved.body as { reviewedByName: string }).reviewedByName, "Super Admin Reviewer");
  assert.equal((approved.body as { decisionNote: string }).decisionNote, "Reviewed transaction evidence.");

  const noShift = await request("cashier", `/operations/refund-requests/${requestId}/process`, "POST", {
    branchId,
    manualReference: `CASH-${runId}`,
  });
  assert.equal(noShift.response.status, 409, "station completion requires an open personal shift");
  const outsideBranch = await request("cashier", `/operations/refund-requests/${requestId}/process`, "POST", {
    branchId: 999999,
    manualReference: `OUTSIDE-${runId}`,
  });
  assert.equal(outsideBranch.response.status, 404, "branch middleware blocks processing outside assigned scope");

  const openedCashierShift = await request("cashier", "/operations/shifts/open", "POST", {
    branchId,
    openingCash: 100,
  });
  assert.equal(openedCashierShift.response.status, 201);
  openShiftId = (openedCashierShift.body as { id: number }).id;
  const processed = await request("cashier", `/operations/refund-requests/${requestId}/process`, "POST", {
    branchId,
    manualReference: `CASH-${runId}`,
  });
  assert.equal(processed.response.status, 200);
  assert.equal((processed.body as { status: string }).status, "processed");
  assert.equal((processed.body as { processedReference: string }).processedReference, `CASH-${runId}`);
  assert.equal((processed.body as { processedByName: string }).processedByName, "Station Cashier");
  assert.equal((processed.body as { processedShiftId: number }).processedShiftId, openShiftId);
  assert.ok((processed.body as { processedAt: string }).processedAt);

  const denied = await request("partner", `/operations/refund-requests/${requestId}/process`, "POST", {
    branchId,
    manualReference: "PARTNER-MUST-NOT-PROCESS",
  });
  assert.equal(denied.response.status, 403);
  const replay = await request("cashier", `/operations/refund-requests/${requestId}/process`, "POST", {
    branchId,
    manualReference: `CASH-${runId}`,
  });
  assert.equal(replay.response.status, 200, "repeated completion with the same reference is idempotent");
  const refundTransactions = await db.select().from(branchTransactionsTable).where(and(
    eq(branchTransactionsTable.originalTransactionId, originalTransactionId!),
    eq(branchTransactionsTable.transactionType, "refund"),
  ));
  assert.equal(refundTransactions.length, 1);
  assert.equal(refundTransactions[0]?.shiftId, openShiftId);
  assert.equal(refundTransactions[0]?.actorId, cashier.id);
  const cashierShift = await request("cashier", `/operations/shifts?branchId=${branchId}`);
  assert.equal((cashierShift.body as { totals: { refunds: number; expectedCash: number } }).totals.refunds, 30);
  assert.equal((cashierShift.body as { totals: { refunds: number; expectedCash: number } }).totals.expectedCash, 70);

  const walletRequest = await request("partner", `/operations/transactions/${walletTransactionId}/refund-requests`, "POST", {
    branchId,
    amount: 20,
    reason: "Wallet refund from station",
    idempotencyKey: `wallet-refund-${runId}`,
  });
  assert.equal(walletRequest.response.status, 201);
  const walletRequestId = (walletRequest.body as { id: number }).id;
  const walletApproved = await request("admin", `/operations/refund-requests/${walletRequestId}/approve`, "POST", {
    branchId,
    note: "Wallet refund approved.",
  });
  assert.equal(walletApproved.response.status, 200);
  const managerShift = await request("manager", "/operations/shifts/open", "POST", {
    branchId,
    openingCash: 0,
  });
  assert.equal(managerShift.response.status, 201);
  const locationManagerShiftId = (managerShift.body as { id: number }).id;
  const walletProcessed = await request("manager", `/operations/refund-requests/${walletRequestId}/process`, "POST", {
    branchId,
    manualReference: `WALLET-${runId}`,
  });
  assert.equal(walletProcessed.response.status, 200);
  assert.equal((walletProcessed.body as { processedByName: string }).processedByName, "Location Manager");
  assert.equal((walletProcessed.body as { processedShiftId: number }).processedShiftId, locationManagerShiftId);
  const [walletAfterRefund] = await db.select().from(usersTable).where(eq(usersTable.id, walletCustomerId!));
  assert.equal(Number(walletAfterRefund?.walletBalance), 30);
  const walletLedger = await db.select().from(transactionsTable).where(eq(transactionsTable.userId, walletCustomerId!));
  assert.equal(walletLedger.length, 1);

  const rejectedRequest = await request("partner", `/operations/transactions/${originalTransactionId}/refund-requests`, "POST", {
    branchId,
    amount: 20,
    reason: "Incorrect service charge",
    idempotencyKey: `partner-refund-rejected-${runId}`,
  });
  assert.equal(rejectedRequest.response.status, 201);
  const rejectedId = (rejectedRequest.body as { id: number }).id;
  const rejected = await request("admin", `/operations/refund-requests/${rejectedId}/reject`, "POST", {
    branchId,
    note: "Evidence does not match the payment.",
  });
  assert.equal(rejected.response.status, 200);
  assert.equal((rejected.body as { status: string }).status, "rejected");
  assert.equal((rejected.body as { decisionNote: string }).decisionNote, "Evidence does not match the payment.");
  const rejectedProcess = await request("cashier", `/operations/refund-requests/${rejectedId}/process`, "POST", {
    branchId,
    manualReference: "REJECTED-MUST-NOT-PROCESS",
  });
  assert.equal(rejectedProcess.response.status, 409);

  const listed = await request("partner", `/operations/refund-requests?branchId=${branchId}&limit=2&offset=0`);
  assert.equal(listed.response.status, 200);
  const firstPage = listed.body as { items: { id: number }[]; total: number; limit: number; offset: number };
  assert.equal(firstPage.items.length, 2);
  assert.equal(firstPage.total, 3);
  assert.equal(firstPage.limit, 2);
  assert.equal(firstPage.offset, 0);
  const secondPage = await request("partner", `/operations/refund-requests?branchId=${branchId}&limit=2&offset=2`);
  assert.equal(secondPage.response.status, 200);
  const secondPageItems = (secondPage.body as { items: { id: number }[]; total: number }).items;
  assert.equal(secondPageItems.length, 1);
  assert.equal((secondPage.body as { total: number }).total, 3);
  assert.equal(new Set([...firstPage.items, ...secondPageItems].map((row) => row.id)).size, 3, "pages must not overlap");
  const pastLastPage = await request("partner", `/operations/refund-requests?branchId=${branchId}&limit=2&offset=4`);
  assert.equal(pastLastPage.response.status, 200);
  assert.deepEqual((pastLastPage.body as { items: unknown[] }).items, []);
  assert.equal((pastLastPage.body as { total: number }).total, 3);
  const oversizedPage = await request("partner", `/operations/refund-requests?branchId=${branchId}&limit=101`);
  assert.equal(oversizedPage.response.status, 400);

  const requestedDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const searchedRequest = await request("partner", `/operations/refund-requests?branchId=${branchId}&q=${encodeURIComponent(requestPublicId)}&requestedFrom=${requestedDate}&requestedTo=${requestedDate}`);
  assert.equal(searchedRequest.response.status, 200);
  const requestedResult = (searchedRequest.body as { items: { id: number }[]; total: number });
  assert.equal(requestedResult.total, 1);
  assert.equal(requestedResult.items[0]?.id, requestId);
  const emptySearch = await request("partner", `/operations/refund-requests?branchId=${branchId}&q=missing-refund-${runId}`);
  assert.equal((emptySearch.body as { items: unknown[]; total: number }).total, 0);
  assert.deepEqual((emptySearch.body as { items: unknown[] }).items, []);

  const visibleToPartner = (searchedRequest.body as { items: { id: number; processedByName: string | null; processedShiftId: number | null }[] }).items[0];
  assert.equal(visibleToPartner?.id, requestId);
  assert.equal(visibleToPartner?.processedByName, "Station Cashier");
  assert.equal(visibleToPartner?.processedShiftId, openShiftId);
  const adminHistory = await request("admin", `/operations/refund-requests?branchId=${branchId}&status=processed`);
  assert.equal(adminHistory.response.status, 200);
  const visibleToAdmin = (adminHistory.body as { items: { id: number; processedByName: string | null; processedReference: string | null }[] }).items
    .find((row) => row.id === requestId);
  assert.equal(visibleToAdmin?.processedByName, "Station Cashier");
  assert.equal(visibleToAdmin?.processedReference, `CASH-${runId}`);
  const networkSearch = await request("admin", `/operations/refund-requests?q=${encodeURIComponent(`FIN-PAY-${runId}`)}&status=processed&limit=10&offset=0`);
  assert.equal(networkSearch.response.status, 200, "Super Admin can search network-wide without selecting a branch");
  const networkPage = networkSearch.body as { items: { id: number; branchId: number; originalTransactionPublicId: string | null }[]; total: number };
  assert.equal(networkPage.total, 1);
  assert.equal(networkPage.items[0]?.id, requestId);
  assert.equal(networkPage.items[0]?.branchId, branchId);
  assert.equal(networkPage.items[0]?.originalTransactionPublicId, `FIN-PAY-${runId}`);
  const invalidDateRange = await request("admin", "/operations/refund-requests?requestedFrom=2026-11-29&requestedTo=2026-11-28");
  assert.equal(invalidDateRange.response.status, 400);
});

test("cash settings are location-scoped and never expose or rewrite provider fields", async () => {
  assert.ok(locationId && outsideLocationId);
  const initial = await request("partner", `/v1/payment-config/locations/${locationId}/cash`);
  assert.equal(initial.response.status, 200);
  assert.deepEqual(Object.keys(initial.body as Record<string, unknown>).sort(), [
    "blockedReason", "canEnable", "effectiveEnabled", "enabled", "locationId", "locationName", "updatedAt",
  ]);

  const outside = await request("partner", `/v1/payment-config/locations/${outsideLocationId}/cash`);
  assert.equal(outside.response.status, 404);
  const updated = await request("partner", `/v1/payment-config/locations/${locationId}/cash`, "PUT", { enabled: true });
  assert.equal(updated.response.status, 200);
  assert.equal((updated.body as { enabled: boolean }).enabled, true);
  assert.equal((updated.body as { effectiveEnabled: boolean }).effectiveEnabled, true);

  const [saved] = await db.select().from(locationPaymentMethodsTable).where(and(
    eq(locationPaymentMethodsTable.locationId, locationId),
    eq(locationPaymentMethodsTable.methodId, cashMethodId!),
  ));
  assert.equal(saved?.merchantReference, "leave-this-merchant-ref");
  assert.equal(saved?.terminalReference, "leave-this-terminal-ref");
});
