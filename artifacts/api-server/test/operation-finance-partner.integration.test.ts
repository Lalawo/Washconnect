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
  partnerPaymentMethodsTable,
  partnersTable,
  paymentMethodsTable,
  rolesTable,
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
let originalTransactionId: number | undefined;
let cashMethodId: string | undefined;
const runId = crypto.randomUUID().replaceAll("-", "").slice(0, 12);

async function cleanAbandonedTestFixtures() {
  const [oldUsers, oldPartners, oldOrganizations] = await Promise.all([
    db.select({ id: appUsersTable.id }).from(appUsersTable).where(like(appUsersTable.clerkUserId, "finance-partner:%")),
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
  actor: "partner" | "admin",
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
  ]).returning();
  requester = users[0]!;
  admin = users[1]!;

  await syncBuiltInAccessControl();
  const roles = await db.select().from(rolesTable).where(inArray(rolesTable.roleCode, [
    "partner_admin",
    "platform_super_admin",
  ]));
  const partnerRole = roles.find((role) => role.roleCode === "partner_admin");
  const adminRole = roles.find((role) => role.roleCode === "platform_super_admin");
  assert.ok(partnerRole && adminRole, "built-in partner and Super Admin roles must exist");
  await db.insert(userRoleAssignmentsTable).values([
    { userId: requester.id, roleId: partnerRole.id },
    { userId: admin.id, roleId: adminRole.id },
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

  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const isAdmin = req.header("x-test-actor") === "admin";
    res.locals.appUser = isAdmin ? admin : requester;
    next();
  });
  const branchPermission = (req: express.Request, res: express.Response, next: express.NextFunction) =>
    requirePermission(req.method === "GET" ? "operations.read" : "operations.write", {
      branchDomain: "operations",
      requireBranch: true,
    })(req, res, next);
  app.use("/api/operations/transactions", branchPermission);
  app.use("/api/operations/refund-requests", branchPermission);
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
    const userIds = [requester?.id, admin?.id].filter((value): value is string => Boolean(value));
    await db.delete(userRoleAssignmentsTable).where(inArray(userRoleAssignmentsTable.userId, userIds));
    await db.delete(userDataScopesTable).where(inArray(userDataScopesTable.userId, userIds));
    await db.delete(auditLogsTable).where(inArray(auditLogsTable.userId, userIds));
  }
  if (branchId !== undefined) {
    await db.delete(branchTransactionsTable).where(eq(branchTransactionsTable.branchId, branchId));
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
    const userIds = [requester?.id, admin?.id].filter((value): value is string => Boolean(value));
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
  assert.equal((created.body as { status: string }).status, "requested");
  assert.equal((created.body as { requestedByName: string }).requestedByName, "Partner Finance Tester");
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

  const processed = await request("admin", `/operations/refund-requests/${requestId}/process`, "POST", {
    branchId,
    manualReference: `MANUAL-${runId}`,
  });
  assert.equal(processed.response.status, 200);
  assert.equal((processed.body as { status: string }).status, "processed");
  assert.equal((processed.body as { processedReference: string }).processedReference, `MANUAL-${runId}`);

  const denied = await request("partner", `/operations/refund-requests/${requestId}/process`, "POST", {
    branchId,
    manualReference: "PARTNER-MUST-NOT-PROCESS",
  });
  assert.equal(denied.response.status, 403);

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

  const listed = await request("partner", `/operations/refund-requests?branchId=${branchId}`);
  assert.equal(listed.response.status, 200);
  assert.equal((listed.body as { id: number }[]).length, 2);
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
