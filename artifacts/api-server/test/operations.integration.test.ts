import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import operationsRouter from "../src/routes/operations";
import {
  branchesTable,
  db,
  pool,
  washOrdersTable,
  washVisitEventsTable,
  washVisitsTable,
} from "@workspace/db";
import { eq, inArray } from "drizzle-orm";

let branchId: number | undefined;
let server: ReturnType<typeof app.listen> | undefined;
let baseUrl: string;

function plateKey(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

async function post(path: string, body: unknown) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { response, body: await response.json() as Record<string, unknown> };
}

function visitPayload(plate: string) {
  assert.ok(branchId);
  return {
    branchId,
    plate,
    confidence: 100,
    lane: "test-lane",
    type: "car",
    customer: "Integration test",
    customerKind: "walkin",
    mode: "manual",
  };
}

before(async () => {
  const [branch] = await db
    .insert(branchesTable)
    .values({ name: "Operations test branch", address: "Test-only address" })
    .returning({ id: branchesTable.id });
  branchId = branch.id;

  const app = express();
  app.use(express.json());
  app.use("/api", operationsRouter);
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

  if (branchId !== undefined) {
    const visits = await db
      .select({ id: washVisitsTable.id })
      .from(washVisitsTable)
      .where(eq(washVisitsTable.branchId, branchId));
    const visitIds = visits.map(({ id }) => id);
    if (visitIds.length > 0) {
      await db.delete(washVisitEventsTable).where(inArray(washVisitEventsTable.visitId, visitIds));
      await db.delete(washOrdersTable).where(inArray(washOrdersTable.visitId, visitIds));
      await db.delete(washVisitsTable).where(eq(washVisitsTable.branchId, branchId));
    }
    await db.delete(branchesTable).where(eq(branchesTable.id, branchId));
  }
  await pool.end();
});

test("rejects concurrent duplicate plates, validates transitions, and releases plates on exit", async () => {
  const concurrentResults = await Promise.all([
    post("/operations/visits", visitPayload(" test 123 xyz ")),
    post("/operations/visits", visitPayload("TEST-123 XYZ")),
  ]);

  assert.deepEqual(
    concurrentResults.map(({ response }) => response.status).sort(),
    [201, 409],
    "only one concurrent check-in for a normalized plate and branch should succeed",
  );
  const [created] = concurrentResults.filter(({ response }) => response.status === 201);
  const visit = created.body;
  assert.equal(typeof visit.id, "number");
  const visitId = visit.id as number;
  const persistedVisits = await db
    .select({ plateNumber: washVisitsTable.plateNumber })
    .from(washVisitsTable)
    .where(eq(washVisitsTable.branchId, branchId!));
  assert.equal(
    persistedVisits.filter(
      ({ plateNumber }) => plateKey(plateNumber) === plateKey("TEST 123 XYZ"),
    ).length,
    1,
    "the losing concurrent request must not persist a second open visit",
  );

  const waitingAction = await post(`/operations/visits/${visitId}/actions`, {
    action: "start_wash",
  });
  assert.equal(waitingAction.response.status, 409);
  assert.equal(waitingAction.body.error, "Cần xác nhận đơn rửa trước.");

  await db.insert(washOrdersTable).values({
    publicId: `WO-TEST-${crypto.randomUUID()}`,
    visitId,
    services: [{ id: "test-wash", name: "Integration test wash", price: 25 }],
    totalAmount: "25",
    paymentMethod: "cash",
  });
  await db
    .update(washVisitsTable)
    .set({ status: "assigned" })
    .where(eq(washVisitsTable.id, visitId));

  const invalidAssignedTransition = await post(`/operations/visits/${visitId}/actions`, {
    action: "finish_wash",
  });
  assert.equal(invalidAssignedTransition.response.status, 409);
  assert.equal(invalidAssignedTransition.body.error, "Thao tác không phù hợp với trạng thái hiện tại.");

  const start = await post(`/operations/visits/${visitId}/actions`, { action: "start_wash" });
  assert.equal(start.body.status, "washing");
  const invalidWashingTransition = await post(`/operations/visits/${visitId}/actions`, {
    action: "quality_pass",
  });
  assert.equal(invalidWashingTransition.response.status, 409);

  const finish = await post(`/operations/visits/${visitId}/actions`, { action: "finish_wash" });
  assert.equal(finish.body.status, "quality");
  const rework = await post(`/operations/visits/${visitId}/actions`, { action: "rework" });
  assert.equal(rework.body.status, "washing");
  assert.equal(rework.body.reworkCount, 1);
  const finishAfterRework = await post(`/operations/visits/${visitId}/actions`, {
    action: "finish_wash",
  });
  assert.equal(finishAfterRework.body.status, "quality");
  const qualityPass = await post(`/operations/visits/${visitId}/actions`, {
    action: "quality_pass",
  });
  assert.equal(qualityPass.body.status, "ready");

  const unpaidHandover = await post(`/operations/visits/${visitId}/actions`, {
    action: "handover",
  });
  assert.equal(unpaidHandover.response.status, 409);
  assert.equal(unpaidHandover.body.error, "Cần ghi nhận thanh toán trước khi bàn giao xe.");
  const paid = await post(`/operations/visits/${visitId}/actions`, { action: "mark_paid" });
  assert.equal(paid.body.paymentStatus, "paid");
  const handover = await post(`/operations/visits/${visitId}/actions`, {
    action: "handover",
  });
  assert.equal(handover.body.status, "handed");
  assert.equal(handover.body.handoverConfirmed, true);
  const exit = await post(`/operations/visits/${visitId}/actions`, { action: "exit" });
  assert.equal(exit.body.status, "exited");
  assert.equal(typeof exit.body.exitedAt, "string");

  const reentry = await post("/operations/visits", visitPayload("test.123 xyz"));
  assert.equal(reentry.response.status, 201, "an exited visit must release its normalized plate");
});
