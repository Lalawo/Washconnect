import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import operationsRouter from "../src/routes/operations";
import operationFinanceRouter from "../src/routes/operationFinance";
import {
  branchesTable,
  db,
  branchSettlementTermsTable,
  branchTransactionsTable,
  dailySettlementsTable,
  membershipsTable,
  operationShiftsTable,
  pool,
  transactionsTable,
  usersTable,
  washBoxesTable,
  washOrdersTable,
  washSessionsTable,
  washServicesTable,
  washVisitEventsTable,
  washVisitsTable,
  type WashServicePricingRule,
} from "@workspace/db";
import { eq, inArray } from "drizzle-orm";

let branchId: number | undefined;
let customerId: number | undefined;
let otherCustomerId: number | undefined;
let membershipId: number | undefined;
let boxId: number | undefined;
let boxCode = "";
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

async function get(path: string) {
  const response = await fetch(`${baseUrl}${path}`);
  return { response, body: await response.json() as unknown };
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

async function confirmOrder(
  visitId: number,
  serviceCode: string,
  paymentMethod: "cash" | "wallet" | "package" | "corporate" = "cash",
  membershipId?: number,
) {
  return post(`/operations/visits/${visitId}/confirm-order`, {
    services: [serviceCode],
    paymentMethod,
    ...(membershipId === undefined ? {} : { membershipId }),
  });
}

before(async () => {
  const [branch] = await db
    .insert(branchesTable)
    .values({ name: "Operations test branch", address: "Test-only address" })
    .returning({ id: branchesTable.id });
  branchId = branch.id;

  const unique = crypto.randomUUID().replaceAll("-", "");
  const customers = await db
    .insert(usersTable)
    .values([
      {
        name: "Branch-linked integration customer",
        phone: `090${unique.slice(0, 7)}`,
        passwordHash: "integration-test-only",
        role: "customer",
      },
      {
        name: "Branch-linked integration customer",
        phone: `091${unique.slice(7, 14)}`,
        passwordHash: "integration-test-only",
        role: "customer",
      },
    ])
    .returning({ id: usersTable.id });
  customerId = customers[0]!.id;
  otherCustomerId = customers[1]!.id;
  const [membership] = await db
    .insert(membershipsTable)
    .values({ userId: customerId, cardNumber: `OPS-${unique.slice(0, 8)}` })
    .returning({ id: membershipsTable.id });
  membershipId = membership.id;

  boxCode = `OPS-TEST-${crypto.randomUUID()}`;
  const [box] = await db
    .insert(washBoxesTable)
    .values({ branchId, boxCode })
    .returning({ id: washBoxesTable.id });
  boxId = box.id;
  await db.insert(washSessionsTable).values([
    { boxId, boxCode, userId: customerId, status: "completed", plateNumber: "51C-888.88" },
    { boxId, boxCode, userId: otherCustomerId, status: "completed", plateNumber: "51C-777.77" },
  ]);

  const app = express();
  app.use(express.json());
  app.use((_req, res, next) => {
    res.locals.appUser = { id: "operations-integration-staff" };
    res.locals.accessContext = { isPlatformAdmin: true };
    next();
  });
  app.use("/api", operationsRouter);
  app.use("/api", operationFinanceRouter);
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
    await db.delete(branchTransactionsTable).where(eq(branchTransactionsTable.branchId, branchId));
    await db.delete(dailySettlementsTable).where(eq(dailySettlementsTable.branchId, branchId));
    await db.delete(branchSettlementTermsTable).where(eq(branchSettlementTermsTable.branchId, branchId));
    await db.delete(operationShiftsTable).where(eq(operationShiftsTable.branchId, branchId));
    if (customerId !== undefined && otherCustomerId !== undefined) {
      await db.delete(transactionsTable).where(inArray(transactionsTable.userId, [customerId, otherCustomerId]));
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
    if (customerId !== undefined && otherCustomerId !== undefined) {
      await db.delete(washSessionsTable).where(inArray(washSessionsTable.userId, [customerId, otherCustomerId]));
    }
    if (boxId !== undefined) {
      await db.delete(washBoxesTable).where(eq(washBoxesTable.id, boxId));
    }
    if (membershipId !== undefined) {
      await db.delete(membershipsTable).where(eq(membershipsTable.id, membershipId));
    }
    if (customerId !== undefined && otherCustomerId !== undefined) {
      await db.delete(usersTable).where(inArray(usersTable.id, [customerId, otherCustomerId]));
    }
    await db.delete(branchesTable).where(eq(branchesTable.id, branchId));
  }
  await pool.end();
});

test("links returning customers by ID and rejects missing or unassigned profiles", async () => {
  assert.ok(branchId && customerId);
  const linked = await post("/operations/visits", {
    ...visitPayload("LINK-777"),
    customer: "Name supplied by staff",
    customerKind: "customer",
    customerId,
  });
  assert.equal(linked.response.status, 201);
  assert.equal(linked.body.customerId, customerId);
  assert.equal(linked.body.customer, "Branch-linked integration customer");

  const missingId = await post("/operations/visits", {
    ...visitPayload("NO-LINK-778"),
    customerKind: "customer",
  });
  assert.equal(missingId.response.status, 400);

  const unassignedId = await post("/operations/visits", {
    ...visitPayload("NO-LINK-779"),
    customerKind: "customer",
    customerId: customerId + 1_000_000,
  });
  assert.equal(unassignedId.response.status, 404);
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
          ...visitPayload(`P${vehicleIndex}${modeIndex}-${testRunId.slice(0, 8)}`),
          type,
          mode,
        });
        assert.equal(created.response.status, 201, JSON.stringify(created.body));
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
      ...visitPayload(`A-${testRunId.slice(0, 12)}`),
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
      ...visitPayload(`I-${testRunId.slice(0, 12)}`),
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
      ...visitPayload(`X-${testRunId.slice(0, 12)}`),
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

    assert.ok(customerId && otherCustomerId && membershipId);
    const memberVisit = await post("/operations/visits", {
      ...visitPayload(`M-${testRunId.slice(0, 12)}`),
      customer: "Name supplied by staff",
      customerKind: "customer",
      customerId,
    });
    assert.equal(memberVisit.response.status, 201);
    const memberOrder = await confirmOrder(
      memberVisit.body.id as number,
      serviceCodes.matrix,
      "package",
      membershipId,
    );
    assert.equal(memberOrder.response.status, 200, JSON.stringify(memberOrder.body));

    const sameNameVisit = await post("/operations/visits", {
      ...visitPayload(`N-${testRunId.slice(0, 12)}`),
      customer: "Name supplied by staff",
      customerKind: "customer",
      customerId: otherCustomerId,
    });
    assert.equal(sameNameVisit.response.status, 201);
    const otherCustomerOrder = await confirmOrder(
      sameNameVisit.body.id as number,
      serviceCodes.matrix,
      "package",
      membershipId,
    );
    assert.equal(otherCustomerOrder.response.status, 409);
    assert.equal(otherCustomerOrder.body.error, "Gói thành viên không thuộc khách hàng của lượt xe.");
  } finally {
    if (testCreatedServiceIds.length > 0) {
      await db.delete(washServicesTable).where(inArray(washServicesTable.id, testCreatedServiceIds));
      testCreatedServiceIds.length = 0;
    }
  }
});
