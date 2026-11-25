import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { and, eq, inArray } from "drizzle-orm";
import {
  auditLogsTable,
  customerIdentityMergesTable,
  db,
  pool,
  usersTable,
} from "@workspace/db";
import customerPortalRouter from "../src/routes/customerPortal";
import masterDataDuplicatesRouter from "../src/routes/masterDataDuplicates";
import { syncBuiltInAccessControl } from "../src/routes/auth";
import { clerkIdentityHash, findMergedCustomerIdentity } from "../src/lib/customer-identity-merge";

let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
let baseUrl = "";
let originalNodeEnv: string | undefined;
let sourceId = 0;
let targetId = 0;
let sentinelCustomerId = 0;
let sourceClerkUserId = "";
let targetClerkUserId = "";
let auditEntityId = "";
const recoveryHashes: string[] = [];
const runId = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
const phoneSuffix = Number.parseInt(runId, 16).toString().slice(-7).padStart(7, "0");

async function request(
  path: string,
  method = "GET",
  body?: unknown,
  portal: "super_admin" | "customer" = "super_admin",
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
    body: text ? JSON.parse(text) as Record<string, unknown> | Array<Record<string, unknown>> : null,
  };
}

before(async () => {
  originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  await syncBuiltInAccessControl();

  sourceClerkUserId = `clerk_test_${runId}_source`;
  targetClerkUserId = `clerk_test_${runId}_target`;
  const [source] = await db.insert(usersTable).values({
    clerkUserId: sourceClerkUserId,
    name: `Source account ${runId}`,
    phone: `091${phoneSuffix}`,
    email: `duplicate-${runId}@example.test`,
    passwordHash: "disabled:integration-test",
    role: "customer",
  }).returning({ id: usersTable.id });
  sourceId = source!.id;
  const [target] = await db.insert(usersTable).values({
    clerkUserId: targetClerkUserId,
    name: `Target account ${runId}`,
    phone: `092${phoneSuffix}`,
    email: `duplicate-${runId}@example.test`,
    passwordHash: "disabled:integration-test",
    role: "customer",
  }).returning({ id: usersTable.id });
  targetId = target!.id;
  const [sentinelCustomer] = await db.insert(usersTable).values({
    name: `Sentinel account ${runId}`,
    phone: `093${phoneSuffix}`,
    email: `sentinel-${runId}@example.test`,
    passwordHash: "disabled:integration-test",
    role: "customer",
  }).returning({ id: usersTable.id });
  sentinelCustomerId = sentinelCustomer!.id;
  recoveryHashes.push(clerkIdentityHash(targetClerkUserId));
  auditEntityId = `customer:${Math.min(sourceId, targetId)}:${Math.max(sourceId, targetId)}`;
  const developmentCustomerHash = clerkIdentityHash("dev:smartwash-portal:customer");
  const [developmentCustomerMapping] = await db.select({ identityHash: customerIdentityMergesTable.identityHash })
    .from(customerIdentityMergesTable)
    .where(eq(customerIdentityMergesTable.identityHash, developmentCustomerHash))
    .limit(1);
  if (!developmentCustomerMapping) {
    await db.insert(customerIdentityMergesTable).values({
      identityHash: developmentCustomerHash,
      detachedCustomerId: sourceId,
      retainedCustomerId: targetId,
    });
    recoveryHashes.push(developmentCustomerHash);
  }

  const app = express();
  app.use(express.json());
  app.use("/api", masterDataDuplicatesRouter);
  app.use("/api", customerPortalRouter);
  app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(500).json({ error: "Test request failed." });
  });
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

after(async () => {
  if (server?.listening) {
    server.close();
    await once(server, "close");
  }
  if (recoveryHashes.length) {
    await db.delete(customerIdentityMergesTable)
      .where(inArray(customerIdentityMergesTable.identityHash, recoveryHashes));
  }
  if (auditEntityId) {
    await db.delete(auditLogsTable).where(and(
      eq(auditLogsTable.module, "master_data_duplicates"),
      eq(auditLogsTable.entityId, auditEntityId),
    ));
  }
  const customerIds = [sourceId, targetId, sentinelCustomerId].filter(Boolean);
  if (customerIds.length) await db.delete(usersTable).where(inArray(usersTable.id, customerIds));
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
  await pool.end();
});

test("detached customer sign-in receives recovery guidance and cannot create a blank profile", async () => {
  const profile = await request("/customer-portal/me", "GET", undefined, "customer");
  assert.equal(profile.response.status, 409);
  assert.equal((profile.body as { code: string }).code, "CUSTOMER_ACCOUNT_MERGED");
  assert.match(String((profile.body as { guidance: string }).guidance), /contact|liên hệ bộ phận hỗ trợ/i);

  const onboarding = await request(
    "/customer-portal/me",
    "POST",
    { name: "Không tạo hồ sơ mới", phone: "09300000000" },
    "customer",
  );
  assert.equal(onboarding.response.status, 409);
  assert.equal((onboarding.body as { code: string }).code, "CUSTOMER_ACCOUNT_MERGED");
});

test("duplicate customer merge retains a chosen sign-in and blocks the displaced identity safely", async () => {
  const listed = await request("/master-data/duplicates?kind=customer");
  assert.equal(listed.response.status, 200);
  const suggestions = listed.body as Array<{
    first: { id: number; hasSignInIdentity: boolean };
    second: { id: number; hasSignInIdentity: boolean };
    mergeBlockedReason: string | null;
  }>;
  const suggestion = suggestions.find(({ first, second }) =>
    [first.id, second.id].includes(sourceId) && [first.id, second.id].includes(targetId),
  );
  assert.ok(suggestion);
  assert.equal(suggestion.first.hasSignInIdentity, true);
  assert.equal(suggestion.second.hasSignInIdentity, true);
  assert.equal(suggestion.mergeBlockedReason, null);
  const suggestionJson = JSON.stringify(suggestion);
  assert.equal(suggestionJson.includes(sourceClerkUserId), false);
  assert.equal(suggestionJson.includes(targetClerkUserId), false);

  const [sourceBefore, targetBefore] = await db.select({
    id: usersTable.id,
    clerkUserId: usersTable.clerkUserId,
    mergedIntoCustomerId: usersTable.mergedIntoCustomerId,
  }).from(usersTable).where(inArray(usersTable.id, [sourceId, targetId]));
  const missingChoice = await request(
    `/master-data/duplicates/customer/${sourceId}/${targetId}/merge`,
    "POST",
  );
  assert.equal(missingChoice.response.status, 409);
  assert.match(String((missingChoice.body as { error: string }).error), /Chọn tài khoản đăng nhập/);
  const [sourceAfterRejectedMerge, targetAfterRejectedMerge] = await db.select({
    id: usersTable.id,
    clerkUserId: usersTable.clerkUserId,
    mergedIntoCustomerId: usersTable.mergedIntoCustomerId,
  }).from(usersTable).where(inArray(usersTable.id, [sourceId, targetId]));
  assert.deepEqual(sourceAfterRejectedMerge, sourceBefore);
  assert.deepEqual(targetAfterRejectedMerge, targetBefore);

  const detachedHash = clerkIdentityHash(targetClerkUserId);
  recoveryHashes.push(detachedHash);
  await db.insert(customerIdentityMergesTable).values({
    identityHash: detachedHash,
    detachedCustomerId: sentinelCustomerId,
    retainedCustomerId: targetId,
  });
  const failedTransfer = await request(
    `/master-data/duplicates/customer/${sourceId}/${targetId}/merge`,
    "POST",
    { retainedIdentityCustomerId: sourceId },
  );
  assert.equal(failedTransfer.response.status, 500);
  const [sourceAfterFailedTransaction, targetAfterFailedTransaction] = await db.select({
    id: usersTable.id,
    clerkUserId: usersTable.clerkUserId,
    mergedIntoCustomerId: usersTable.mergedIntoCustomerId,
  }).from(usersTable).where(inArray(usersTable.id, [sourceId, targetId]));
  assert.deepEqual(sourceAfterFailedTransaction, sourceBefore);
  assert.deepEqual(targetAfterFailedTransaction, targetBefore);
  await db.delete(customerIdentityMergesTable)
    .where(eq(customerIdentityMergesTable.identityHash, detachedHash));

  const merged = await request(
    `/master-data/duplicates/customer/${sourceId}/${targetId}/merge`,
    "POST",
    { retainedIdentityCustomerId: sourceId },
  );
  assert.equal(merged.response.status, 200);
  const result = merged.body as { identityRecoveryGuidance: string | null };
  assert.match(String(result.identityRecoveryGuidance), /đăng nhập bằng tài khoản được giữ lại/);

  const [retainedCustomer] = await db.select({
    clerkUserId: usersTable.clerkUserId,
    mergedIntoCustomerId: usersTable.mergedIntoCustomerId,
  }).from(usersTable).where(eq(usersTable.id, targetId));
  const [archivedCustomer] = await db.select({
    clerkUserId: usersTable.clerkUserId,
    mergedIntoCustomerId: usersTable.mergedIntoCustomerId,
  }).from(usersTable).where(eq(usersTable.id, sourceId));
  assert.equal(retainedCustomer?.clerkUserId, sourceClerkUserId);
  assert.equal(retainedCustomer?.mergedIntoCustomerId, null);
  assert.equal(archivedCustomer?.clerkUserId, null);
  assert.equal(archivedCustomer?.mergedIntoCustomerId, targetId);

  const recovery = await findMergedCustomerIdentity(targetClerkUserId);
  assert.equal(recovery?.retainedCustomerId, targetId);
  assert.equal(await findMergedCustomerIdentity(sourceClerkUserId), null);

  const [mergeAudit] = await db.select({
    beforeData: auditLogsTable.beforeData,
    afterData: auditLogsTable.afterData,
  }).from(auditLogsTable).where(and(
    eq(auditLogsTable.module, "master_data_duplicates"),
    eq(auditLogsTable.entityId, auditEntityId),
    eq(auditLogsTable.action, "merged"),
  ));
  assert.ok(mergeAudit);
  const auditJson = JSON.stringify(mergeAudit);
  assert.equal(auditJson.includes(sourceClerkUserId), false);
  assert.equal(auditJson.includes(targetClerkUserId), false);
  assert.equal(auditJson.includes(detachedHash), false);
});
