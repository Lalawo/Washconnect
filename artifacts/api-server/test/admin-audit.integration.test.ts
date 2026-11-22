import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { eq } from "drizzle-orm";
import { auditLogsTable, db } from "@workspace/db";
import adminAuditRouter from "../src/routes/adminAudit";
import { syncBuiltInAccessControl } from "../src/routes/auth";

let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
let baseUrl = "";
let originalNodeEnv: string | undefined;
let testAuditId: string | undefined;
const runId = randomUUID().replaceAll("-", "").slice(0, 12);

async function request(portal: "super_admin" | "partner", path: string) {
  const response = await fetch(`${baseUrl}${path}`, {
    headers: { "x-washconnect-dev-portal": portal },
  });
  const text = await response.text();
  return {
    response,
    body: text ? JSON.parse(text) as Record<string, any> : null,
  };
}

before(async () => {
  originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  await syncBuiltInAccessControl();
  const app = express();
  app.use(express.json());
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
  if (testAuditId) await db.delete(auditLogsTable).where(eq(auditLogsTable.id, testAuditId));
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
});

test("Super Admin can search audit events while sensitive snapshots stay redacted", async () => {
  const [fixture] = await db.insert(auditLogsTable).values({
    userId: null,
    portalType: "super_admin",
    action: `redaction_test_${runId}`,
    module: `audit_test_${runId}`,
    entityType: "test_entity",
    entityId: `entity-${runId}`,
    beforeData: { apiKey: "must-not-be-returned", label: "before" },
    afterData: { accessToken: "must-not-be-returned", label: "after" },
  }).returning({ id: auditLogsTable.id });
  testAuditId = fixture.id;

  const result = await request(
    "super_admin",
    `/api/admin/audit-logs?module=audit_test_${runId}&action=redaction_test_${runId}`,
  );
  assert.equal(result.response.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.total, 1);
  assert.equal(result.body.items[0].beforeData.apiKey, "[REDACTED]");
  assert.equal(result.body.items[0].beforeData.label, "before");
  assert.equal(result.body.items[0].afterData.accessToken, "[REDACTED]");
  assert.equal(result.body.items[0].afterData.label, "after");

  const forbidden = await request("partner", "/api/admin/audit-logs");
  assert.equal(forbidden.response.status, 403);
});
