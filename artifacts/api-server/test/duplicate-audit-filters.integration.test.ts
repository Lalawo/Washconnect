import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { inArray } from "drizzle-orm";
import { auditLogsTable, db, pool } from "@workspace/db";
import { syncBuiltInAccessControl } from "../src/routes/auth";
import tenancyRouter from "../src/routes/tenancy";

let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
let baseUrl = "";
let originalNodeEnv: string | undefined;
const runId = crypto.randomUUID().replaceAll("-", "").slice(0, 8);
const entityIds = [
  `customer:501${runId}:502${runId}`,
  `customer:501${runId}:503${runId}`,
  `vehicle:701${runId}:702${runId}`,
];

async function request(path: string) {
  const response = await fetch(`${baseUrl}${path}`, {
    headers: { "x-washconnect-dev-portal": "super_admin" },
  });
  const text = await response.text();
  assert.ok(response.headers.get("content-type")?.includes("application/json"), `${response.status}: ${text}`);
  return {
    response,
    body: JSON.parse(text) as {
      items: Array<{
        action: string;
        module: string;
        entityType: string;
        entityId: string;
        beforeData: Record<string, unknown> | null;
        afterData: Record<string, unknown> | null;
      }>;
      total: number;
      limit: number;
      offset: number;
    },
  };
}

before(async () => {
  originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  await syncBuiltInAccessControl();
  const now = Date.now();
  await db.insert(auditLogsTable).values([
    {
      portalType: "super_admin",
      action: "merged",
      module: "master_data_duplicates",
      entityType: "customer_duplicate",
      entityId: entityIds[0]!,
      beforeData: { sourceId: 501, targetId: 502, matchedEmail: true },
      afterData: { sourceArchived: true, serviceHistoryReassigned: true },
      createdAt: new Date(now - 2000),
    },
    {
      portalType: "super_admin",
      action: "merged",
      module: "master_data_duplicates",
      entityType: "customer_duplicate",
      entityId: entityIds[1]!,
      beforeData: { sourceId: 501, targetId: 503, matchedPhone: true },
      afterData: { sourceArchived: true, pointsCombined: true },
      createdAt: new Date(now - 1000),
    },
    {
      portalType: "super_admin",
      action: "ignored",
      module: "master_data_duplicates",
      entityType: "vehicle_duplicate",
      entityId: entityIds[2]!,
      beforeData: { sourceId: 701, targetId: 702 },
      afterData: { ignored: true },
      createdAt: new Date(now),
    },
  ]);

  const app = express();
  app.use("/api", tenancyRouter);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

after(async () => {
  if (server?.listening) {
    server.close();
    await once(server, "close");
  }
  await db.delete(auditLogsTable).where(inArray(auditLogsTable.entityId, entityIds));
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
  await pool.end();
});

test("duplicate decisions can be filtered, searched, paged, and opened with their snapshots", async () => {
  const query = `?module=master_data_duplicates&action=merged&q=${encodeURIComponent(`customer:501${runId}`)}&limit=1&offset=0`;
  const first = await request(`/v1/audit-logs${query}`);
  assert.equal(first.response.status, 200);
  assert.equal(first.body.total, 2);
  assert.equal(first.body.items.length, 1);
  assert.equal(first.body.items[0]?.module, "master_data_duplicates");
  assert.equal(first.body.items[0]?.action, "merged");
  assert.equal(first.body.items[0]?.entityType, "customer_duplicate");
  assert.ok(entityIds.slice(0, 2).includes(first.body.items[0]!.entityId));
  assert.ok(first.body.items[0]?.beforeData?.sourceId);
  assert.equal(first.body.items[0]?.afterData?.sourceArchived, true);

  const nextPage = await request(`/v1/audit-logs${query.replace("offset=0", "offset=1")}`);
  assert.equal(nextPage.body.total, 2);
  assert.equal(nextPage.body.items.length, 1);
  assert.ok(entityIds.slice(0, 2).includes(nextPage.body.items[0]!.entityId));
  assert.notEqual(nextPage.body.items[0]?.entityId, first.body.items[0]?.entityId);

  const ignored = await request("/v1/audit-logs?module=master_data_duplicates&action=ignored&limit=25&offset=0");
  assert.equal(ignored.body.total, 1);
  assert.equal(ignored.body.items[0]?.entityId, entityIds[2]);
  assert.equal(ignored.body.items[0]?.beforeData?.sourceId, 701);
  assert.equal(ignored.body.items[0]?.afterData?.ignored, true);
});
