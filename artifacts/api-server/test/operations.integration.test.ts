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
  washServicesTable,
  washVisitEventsTable,
  washVisitsTable,
  type WashServicePricingRule,
} from "@workspace/db";
import { eq, inArray } from "drizzle-orm";

let branchId: number | undefined;
let server: ReturnType<typeof app.listen> | undefined;
let baseUrl: string;
const testRunId = crypto.randomUUID().replaceAll("-", "");
const testCreatedServiceIds: number[] = [];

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

async function confirmOrder(visitId: number, serviceCode: string) {
  return post(`/operations/visits/${visitId}/confirm-order`, {
    services: [serviceCode],
    paymentMethod: "cash",
  });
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
    if (testCreatedServiceIds.length > 0) {
      await db.delete(washServicesTable).where(inArray(washServicesTable.id, testCreatedServiceIds));
    }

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

test("prices orders by vehicle and wash mode, and honors branch service overrides", async () => {
  assert.ok(branchId);
  const serviceCodes = {
    matrix: `matrix-${testRunId}`,
    activeShared: `shared-active-${testRunId}`,
    activeBranch: `shared-active-${testRunId}`,
    inactiveShared: `shared-inactive-${testRunId}`,
    inactiveBranch: `shared-inactive-${testRunId}`,
    limited: `limited-${testRunId}`,
  };
  const allVehicles = ["motorcycle", "car", "commercial"] as const;
  const allModes = ["manual", "self", "automatic"] as const;
  const rules = allVehicles.flatMap((vehicleType, vehicleIndex) =>
    allModes.map((mode, modeIndex) => ({
      vehicleType,
      mode,
      price: 100 + vehicleIndex * allModes.length + modeIndex,
    })),
  );
  async function addService(input: {
    code: string;
    branchId: number | null;
    price: number;
    vehicleTypes: string[];
    modes: string[];
    pricingRules: WashServicePricingRule[];
    isActive?: boolean;
  }) {
    const [service] = await db.insert(washServicesTable).values({
      ...input,
      name: input.code,
      description: "",
      price: String(input.price),
      isActive: input.isActive ?? true,
    }).returning({ id: washServicesTable.id });
    testCreatedServiceIds.push(service.id);
  }

  await addService({
    code: serviceCodes.matrix,
    branchId: null,
    price: 10,
    vehicleTypes: [...allVehicles],
    modes: [...allModes],
    pricingRules: rules,
  });
  await addService({
    code: serviceCodes.activeShared,
    branchId: null,
    price: 100,
    vehicleTypes: ["car"],
    modes: ["manual"],
    pricingRules: [{ vehicleType: "car", mode: "manual", price: 100 }],
  });
  await addService({
    code: serviceCodes.activeBranch,
    branchId: branchId!,
    price: 205,
    vehicleTypes: ["car"],
    modes: ["manual"],
    pricingRules: [{ vehicleType: "car", mode: "manual", price: 205 }],
  });
  await addService({
    code: serviceCodes.inactiveShared,
    branchId: null,
    price: 300,
    vehicleTypes: ["car"],
    modes: ["manual"],
    pricingRules: [{ vehicleType: "car", mode: "manual", price: 300 }],
  });
  await addService({
    code: serviceCodes.inactiveBranch,
    branchId: branchId!,
    price: 405,
    vehicleTypes: ["car"],
    modes: ["manual"],
    pricingRules: [{ vehicleType: "car", mode: "manual", price: 405 }],
    isActive: false,
  });
  await addService({
    code: serviceCodes.limited,
    branchId: null,
    price: 500,
    vehicleTypes: ["car"],
    modes: ["manual"],
    pricingRules: [{ vehicleType: "car", mode: "manual", price: 500 }],
  });

  try {
    for (const [vehicleIndex, type] of allVehicles.entries()) {
      for (const [modeIndex, mode] of allModes.entries()) {
        const expectedPrice = 100 + vehicleIndex * allModes.length + modeIndex;
        const created = await post("/operations/visits", {
          ...visitPayload(`PRICE-${type}-${mode}-${testRunId}`),
          type,
          mode,
        });
        assert.equal(created.response.status, 201);
        const visitId = created.body.id as number;
        const confirmed = await confirmOrder(visitId, serviceCodes.matrix);
        assert.equal(confirmed.response.status, 200);
        assert.deepEqual(confirmed.body.services, [{
          id: serviceCodes.matrix,
          name: serviceCodes.matrix,
          price: expectedPrice,
        }], `should choose the ${type}/${mode} price`);
        assert.equal(confirmed.body.totalAmount, expectedPrice);
      }
    }

    const activeVisit = await post("/operations/visits", {
      ...visitPayload(`ACTIVE-OVERRIDE-${testRunId}`),
      type: "car",
      mode: "manual",
    });
    assert.equal(activeVisit.response.status, 201);
    const activeOrder = await confirmOrder(activeVisit.body.id as number, serviceCodes.activeShared);
    assert.equal(activeOrder.response.status, 200);
    assert.deepEqual(activeOrder.body.services, [{
      id: serviceCodes.activeBranch,
      name: serviceCodes.activeBranch,
      price: 205,
    }], "the active branch service should replace the shared service");
    assert.equal(activeOrder.body.totalAmount, 205);

    const inactiveVisit = await post("/operations/visits", {
      ...visitPayload(`INACTIVE-OVERRIDE-${testRunId}`),
      type: "car",
      mode: "manual",
    });
    assert.equal(inactiveVisit.response.status, 201);
    const inactiveOrder = await confirmOrder(
      inactiveVisit.body.id as number,
      serviceCodes.inactiveShared,
    );
    assert.equal(inactiveOrder.response.status, 409);
    assert.equal(
      inactiveOrder.body.error,
      "Một hoặc nhiều dịch vụ không phù hợp với loại xe hoặc hình thức rửa.",
      "an inactive branch override must not fall back to the shared service",
    );

    const incompatibleVisit = await post("/operations/visits", {
      ...visitPayload(`INCOMPATIBLE-${testRunId}`),
      type: "car",
      mode: "self",
    });
    assert.equal(incompatibleVisit.response.status, 201);
    const incompatibleOrder = await confirmOrder(
      incompatibleVisit.body.id as number,
      serviceCodes.limited,
    );
    assert.equal(incompatibleOrder.response.status, 409);
    assert.equal(
      incompatibleOrder.body.error,
      "Một hoặc nhiều dịch vụ không phù hợp với loại xe hoặc hình thức rửa.",
      "the API should reject a service unavailable for the visit's vehicle/mode",
    );
  } finally {
    if (testCreatedServiceIds.length > 0) {
      await db.delete(washServicesTable).where(inArray(washServicesTable.id, testCreatedServiceIds));
      testCreatedServiceIds.length = 0;
    }
  }
});
