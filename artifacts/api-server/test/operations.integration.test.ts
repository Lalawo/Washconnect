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
  locationBaysTable,
  locationLanesTable,
  locationOperatingHoursTable,
  locationWashModelsTable,
  locationZonesTable,
  locationsTable,
  membershipsTable,
  washModelsTable,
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
let testLocationId: string | undefined;
let testWashModelId: string | undefined;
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
  const [location] = await db.insert(locationsTable).values({
    legacyBranchId: branchId,
    locationCode: `OPS-LOCATION-${unique.slice(0, 10)}`,
    locationName: "Operations station context test",
    address: "Test-only station address",
    status: "active",
  }).returning({ id: locationsTable.id });
  testLocationId = location.id;
  const [washModel] = await db.insert(washModelsTable).values({
    modelCode: `OPS-WASH-${unique.slice(0, 10)}`,
    modelName: "Operations test wash model",
  }).returning({ id: washModelsTable.id });
  testWashModelId = washModel.id;
  const todayDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Ho_Chi_Minh",
    weekday: "short",
  }).format(new Date());
  const dayOfWeek = ({ Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 } as const)[
    weekday as "Sun" | "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat"
  ];
  await db.insert(locationWashModelsTable).values({
    locationId: testLocationId,
    washModelId: testWashModelId,
    effectiveFrom: todayDate,
  });
  await db.insert(locationOperatingHoursTable).values({
    locationId: testLocationId,
    dayOfWeek,
    opensAt: "08:00",
    closesAt: "18:00",
    effectiveFrom: todayDate,
  });
  const [zone] = await db.insert(locationZonesTable).values({
    locationId: testLocationId,
    zoneCode: "OPS-WASH",
    zoneName: "Operations wash zone",
    zoneType: "washing",
  }).returning({ id: locationZonesTable.id });
  await db.insert(locationLanesTable).values({
    locationId: testLocationId,
    laneCode: "OPS-ENTRY",
    laneName: "Operations entry",
    direction: "entry",
  });
  await db.insert(locationBaysTable).values({
    locationId: testLocationId,
    zoneId: zone.id,
    bayCode: "OPS-BAY",
    bayName: "Operations test bay",
    bayType: "MANUAL_BAY",
    washModelId: testWashModelId,
  });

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
    if (testLocationId) {
      await db.delete(locationBaysTable).where(eq(locationBaysTable.locationId, testLocationId));
      await db.delete(locationLanesTable).where(eq(locationLanesTable.locationId, testLocationId));
      await db.delete(locationZonesTable).where(eq(locationZonesTable.locationId, testLocationId));
      await db.delete(locationOperatingHoursTable).where(eq(locationOperatingHoursTable.locationId, testLocationId));
      await db.delete(locationWashModelsTable).where(eq(locationWashModelsTable.locationId, testLocationId));
      await db.delete(locationsTable).where(eq(locationsTable.id, testLocationId));
    }
    if (testWashModelId) {
      await db.delete(washModelsTable).where(eq(washModelsTable.id, testWashModelId));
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

  const cashierShift = await post("/operations/shifts/open", { branchId, openingCash: 0 });
  assert.equal(cashierShift.response.status, 201);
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
  const openShiftResult = await get(`/operations/shifts?branchId=${branchId}`);
  const openShift = openShiftResult.body as { id: number; totals: { expectedCash: number } };
  const closeShiftResult = await post(`/operations/shifts/${openShift.id}/close`, {
    branchId,
    countedCash: openShift.totals.expectedCash,
  });
  assert.equal(closeShiftResult.response.status, 200);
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

    const openedShift = await post("/operations/shifts/open", { branchId, openingCash: 1000 });
    assert.equal(openedShift.response.status, 201, JSON.stringify(openedShift.body));
    const cashVisit = await post("/operations/visits", visitPayload(`FIN-C-${testRunId.slice(0, 10)}`));
    assert.equal(cashVisit.response.status, 201);
    const cashOrder = await confirmOrder(cashVisit.body.id as number, serviceCodes.matrix, "cash");
    assert.equal(cashOrder.response.status, 200);

    const concurrentPayments = await Promise.all([
      post(`/operations/visits/${cashVisit.body.id}/actions`, { action: "mark_paid" }),
      post(`/operations/visits/${cashVisit.body.id}/actions`, { action: "mark_paid" }),
    ]);
    assert.deepEqual(
      concurrentPayments.map((result) => result.response.status).sort(),
      [200, 409],
      "concurrent staff actions must record one payment only",
    );
    const transactionList = await get(`/operations/transactions?branchId=${branchId}`);
    const branchRows = transactionList.body as Array<Record<string, unknown>>;
    const cashPayment = branchRows.find((row) => row.visitId === cashVisit.body.id && row.transactionType === "payment");
    assert.ok(cashPayment, "the cash payment must be present in the branch ledger");
    assert.equal(cashPayment.actorId, "operations-integration-staff");

    const refundInput = {
      branchId,
      amount: 20,
      reason: "Rửa lại do khách phản hồi",
      idempotencyKey: `refund-${testRunId}`,
    };
    const refund = await post(`/operations/transactions/${cashPayment.id}/refund`, refundInput);
    assert.equal(refund.response.status, 201, JSON.stringify(refund.body));
    const retryRefund = await post(`/operations/transactions/${cashPayment.id}/refund`, refundInput);
    assert.equal(retryRefund.response.status, 200, "retrying with the same key must not create another refund");
    const excessiveRefund = await post(`/operations/transactions/${cashPayment.id}/refund`, {
      ...refundInput,
      amount: Number(cashPayment.amount),
      idempotencyKey: `refund-over-${testRunId}`,
    });
    assert.equal(excessiveRefund.response.status, 409, "refunds cannot exceed the original payment");

    const adjustment = await post("/operations/transactions/adjustment", {
      branchId,
      amount: -5,
      paymentMethod: "cash",
      reason: "Điều chỉnh lệch quỹ",
      idempotencyKey: `adjust-${testRunId}`,
    });
    assert.equal(adjustment.response.status, 201, JSON.stringify(adjustment.body));

    const [walletCustomer] = await db.select().from(usersTable).where(eq(usersTable.id, customerId!)).limit(1);
    assert.ok(walletCustomer);
    await db.update(usersTable).set({ walletBalance: "1000.00" }).where(eq(usersTable.id, customerId!));
    const walletVisit = await post("/operations/visits", {
      ...visitPayload(`FIN-W-${testRunId.slice(0, 10)}`),
      customer: "Branch-linked integration customer",
      customerKind: "customer",
      customerId,
    });
    assert.equal(walletVisit.response.status, 201);
    const walletOrder = await confirmOrder(walletVisit.body.id as number, serviceCodes.matrix, "wallet");
    assert.equal(walletOrder.response.status, 200, JSON.stringify(walletOrder.body));
    assert.equal(walletOrder.body.paymentStatus, "paid");
    const [walletAfterPayment] = await db.select().from(usersTable).where(eq(usersTable.id, customerId!)).limit(1);
    assert.equal(Number(walletAfterPayment!.walletBalance), 897, "wallet payment should debit the customer balance atomically");
    const walletLedger = await db.select().from(transactionsTable).where(eq(transactionsTable.userId, customerId!));
    assert.ok(walletLedger.some((row) => row.idempotencyKey?.startsWith("wash-order:")));
    const walletBranchRows = (await get(`/operations/transactions?branchId=${branchId}`)).body as Array<Record<string, unknown>>;
    const walletPayment = walletBranchRows.find((row) => row.visitId === walletVisit.body.id && row.transactionType === "payment");
    assert.ok(walletPayment);
    const walletRefund = await post(`/operations/transactions/${walletPayment.id}/refund`, {
      branchId,
      amount: 10,
      reason: "Hoàn một phần vào ví",
      idempotencyKey: `wallet-refund-${testRunId}`,
    });
    assert.equal(walletRefund.response.status, 201, JSON.stringify(walletRefund.body));
    const [walletAfterRefund] = await db.select().from(usersTable).where(eq(usersTable.id, customerId!)).limit(1);
    assert.equal(Number(walletAfterRefund!.walletBalance), 907, "wallet refunds must restore the customer balance");
    const walletLedgerAfterRefund = await db.select().from(transactionsTable).where(eq(transactionsTable.userId, customerId!));
    assert.ok(walletLedgerAfterRefund.some((row) => row.idempotencyKey?.startsWith("branch-wallet-refund-")));

    await db.update(usersTable).set({ walletBalance: "0.00" }).where(eq(usersTable.id, customerId!));
    const insufficientWalletVisit = await post("/operations/visits", {
      ...visitPayload(`FIN-I-${testRunId.slice(0, 10)}`),
      customer: "Branch-linked integration customer",
      customerKind: "customer",
      customerId,
    });
    assert.equal(insufficientWalletVisit.response.status, 201);
    const insufficientWalletOrder = await confirmOrder(insufficientWalletVisit.body.id as number, serviceCodes.matrix, "wallet");
    assert.equal(insufficientWalletOrder.response.status, 409);
    assert.equal(insufficientWalletOrder.body.error, "Số dư ví không đủ để thanh toán đơn này.");

    const termsResponse = await fetch(`${baseUrl}/operations/settlement-terms`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ branchId, platformFeePercent: 10, partnerSharePercent: 90 }),
    });
    assert.equal(termsResponse.status, 200);

    const currentShiftResult = await get(`/operations/shifts?branchId=${branchId}`);
    const currentShift = currentShiftResult.body as { id: number; totals: { expectedCash: number } };
    const closedShift = await post(`/operations/shifts/${currentShift.id}/close`, {
      branchId,
      countedCash: currentShift.totals.expectedCash,
    });
    assert.equal(closedShift.response.status, 200);
    assert.equal((closedShift.body as { variance: number }).variance, 0);

    const date = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const dailyRowsResult = await get(`/operations/transactions?branchId=${branchId}&date=${date}`);
    const dailyRows = dailyRowsResult.body as Array<{ transactionType: string; amount: number }>;
    const expectedGross = dailyRows.filter((row) => row.transactionType === "payment" && row.amount > 0).reduce((sum, row) => sum + row.amount, 0);
    const expectedRefunds = dailyRows.filter((row) => row.transactionType === "refund").reduce((sum, row) => sum + Math.abs(row.amount), 0);
    const expectedAdjustments = dailyRows.filter((row) => row.transactionType === "adjustment").reduce((sum, row) => sum + row.amount, 0);
    const settlement = await post("/operations/settlements/close", { branchId, businessDate: date });
    assert.equal(settlement.response.status, 200, JSON.stringify(settlement.body));
    assert.equal((settlement.body as { grossCollected: number }).grossCollected, expectedGross);
    assert.equal((settlement.body as { refunds: number }).refunds, expectedRefunds);
    assert.equal((settlement.body as { adjustments: number }).adjustments, expectedAdjustments);
    const expectedNet = expectedGross - expectedRefunds + expectedAdjustments;
    assert.equal((settlement.body as { netCollected: number }).netCollected, expectedNet);
    assert.equal((settlement.body as { payoutDue: number }).payoutDue, Math.round(expectedNet * 0.9 * 100) / 100);

    const settlementId = (settlement.body as { id: number }).id;
    const payout = await post(`/operations/settlements/${settlementId}/payout`, {
      branchId,
      payoutReference: `PAYOUT-${testRunId.slice(0, 10)}`,
    });
    assert.equal(payout.response.status, 200);
    assert.equal((payout.body as { status: string }).status, "paid");
    const reopenAfterClose = await post("/operations/shifts/open", { branchId, openingCash: 0 });
    assert.equal(reopenAfterClose.response.status, 409, "a closed business date cannot be reopened");
  } finally {
    if (testCreatedServiceIds.length > 0) {
      await db.delete(washServicesTable).where(inArray(washServicesTable.id, testCreatedServiceIds));
      testCreatedServiceIds.length = 0;
    }
  }
});

test("staff context resolves the station configuration for its authorized branch", async () => {
  assert.ok(branchId);
  const result = await get(`/operations/location-context?branchId=${branchId}`);
  assert.equal(result.response.status, 200, JSON.stringify(result.body));
  const context = result.body as {
    branchId: number;
    linked: boolean;
    location: { locationName: string; address: string } | null;
    washModels: Array<{ modelName: string }>;
    operatingHours: Array<{ isClosed: boolean; opensAt: string | null; closesAt: string | null }>;
    zones: Array<{ zoneCode: string }>;
    lanes: Array<{ laneCode: string }>;
    bays: Array<{ bayCode: string; zoneName: string; washModelName: string | null; machineConfigured: boolean }>;
  };
  assert.equal(context.branchId, branchId);
  assert.equal(context.linked, true);
  assert.equal(context.location?.locationName, "Operations station context test");
  assert.ok(context.location?.address.includes("station"));
  assert.equal(context.washModels[0]?.modelName, "Operations test wash model");
  assert.equal(context.operatingHours[0]?.isClosed, false);
  assert.equal(context.operatingHours[0]?.opensAt?.slice(0, 5), "08:00");
  assert.equal(context.zones[0]?.zoneCode, "OPS-WASH");
  assert.equal(context.lanes[0]?.laneCode, "OPS-ENTRY");
  assert.equal(context.bays[0]?.bayCode, "OPS-BAY");
  assert.equal(context.bays[0]?.zoneName, "Operations wash zone");
  assert.equal(context.bays[0]?.washModelName, "Operations test wash model");
  assert.equal(context.bays[0]?.machineConfigured, false);
});
