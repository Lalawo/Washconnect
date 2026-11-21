import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import {
  branchesTable,
  customerPackageEntitlementsTable,
  db,
  loyaltyProgramsTable,
  packageLedgerTable,
  servicePackagesTable,
  usersTable,
  vehiclesTable,
} from "@workspace/db";
import { and, eq, inArray } from "drizzle-orm";
import {
  consumeReservedPackageUse,
  entitlementFitsVisit,
  issueCustomerPackage,
  releaseReservedPackageUse,
  reservePackageUse,
} from "../src/lib/customer-packages";

let branchId: number;
let customerId: number;
let packageId: number;
let programId: number;
let entitlementId: number;
let vehicleId: number;
let vehicleBoundEntitlementId: number;
const testKey = `customer-package-test-${crypto.randomUUID()}`;

before(async () => {
  const [branch] = await db.insert(branchesTable).values({
    name: "Package integration test branch",
    address: "Test-only address",
  }).returning({ id: branchesTable.id });
  branchId = branch.id;

  const [customer] = await db.insert(usersTable).values({
    name: "Package integration customer",
    phone: `092${crypto.randomUUID().replaceAll("-", "").slice(0, 7)}`,
    passwordHash: "integration-test-only",
    role: "customer",
  }).returning({ id: usersTable.id });
  customerId = customer.id;
  const [vehicle] = await db.insert(vehiclesTable).values({
    customerId,
    plateNumber: `PKG-${crypto.randomUUID().replaceAll("-", "").slice(0, 8)}`,
    vehicleType: "car",
  }).returning({ id: vehiclesTable.id });
  vehicleId = vehicle.id;

  const [program] = await db.insert(loyaltyProgramsTable).values({
    programCode: testKey.slice(0, 38),
    programName: "Integration test package program",
    description: "",
    status: "active",
  }).returning({ id: loyaltyProgramsTable.id });
  programId = program.id;

  const [servicePackage] = await db.insert(servicePackagesTable).values({
    programId,
    packageCode: testKey.slice(0, 38),
    packageName: "Two wash integration package",
    description: "",
    price: "100",
    includedUses: 2,
    validDays: null,
    coveredVehicleTypes: ["car"],
    coveredModes: ["manual"],
    status: "active",
  }).returning({ id: servicePackagesTable.id });
  packageId = servicePackage.id;
});

after(async () => {
  const entitlementIds = [entitlementId, vehicleBoundEntitlementId].filter(Boolean);
  if (entitlementIds.length) {
    await db.delete(packageLedgerTable).where(inArray(packageLedgerTable.entitlementId, entitlementIds));
    await db.delete(customerPackageEntitlementsTable).where(inArray(customerPackageEntitlementsTable.id, entitlementIds));
  }
  if (vehicleId) await db.delete(vehiclesTable).where(eq(vehiclesTable.id, vehicleId));
  if (packageId) await db.delete(servicePackagesTable).where(eq(servicePackagesTable.id, packageId));
  if (programId) await db.delete(loyaltyProgramsTable).where(eq(loyaltyProgramsTable.id, programId));
  if (customerId) await db.delete(usersTable).where(eq(usersTable.id, customerId));
  if (branchId) await db.delete(branchesTable).where(eq(branchesTable.id, branchId));
});

test("vehicle-bound benefits cannot be reserved for another vehicle", async () => {
  const result = await db.transaction((tx) => issueCustomerPackage(tx, {
    customerId,
    packageId,
    vehicleId,
    idempotencyKey: `${testKey}-vehicle-issue`,
  }));
  assert.ok("entitlementId" in result);
  vehicleBoundEntitlementId = result.entitlementId;
  const [entitlement] = await db.select().from(customerPackageEntitlementsTable)
    .where(eq(customerPackageEntitlementsTable.id, vehicleBoundEntitlementId));
  assert.equal(entitlementFitsVisit(entitlement!, {
    customerId, vehicleId, branchId, vehicleType: "car", mode: "manual",
  }), true);
  assert.equal(entitlementFitsVisit(entitlement!, {
    customerId, vehicleId: vehicleId + 100_000, branchId, vehicleType: "car", mode: "manual",
  }), false);
});

test("package issuance is idempotent and visit eligibility enforces scope", async () => {
  const input = {
    customerId,
    packageId,
    idempotencyKey: `${testKey}-issue`,
    reason: "Integration test issue",
  };
  const [first, concurrentRetry] = await Promise.all([
    db.transaction((tx) => issueCustomerPackage(tx, input)),
    db.transaction((tx) => issueCustomerPackage(tx, input)),
  ]);
  assert.ok("entitlementId" in first);
  assert.deepEqual(concurrentRetry, first, "concurrent retries with the same key must return one entitlement");
  entitlementId = first.entitlementId;

  const repeated = await db.transaction((tx) => issueCustomerPackage(tx, input));
  assert.deepEqual(repeated, first);

  const [entitlement] = await db.select().from(customerPackageEntitlementsTable)
    .where(eq(customerPackageEntitlementsTable.id, entitlementId));
  assert.equal(entitlement?.remainingUses, 2);
  assert.equal(entitlement?.reservedUses, 0);
  assert.equal(entitlementFitsVisit(entitlement!, {
    customerId, branchId, vehicleType: "car", mode: "manual",
  }), true);
  assert.equal(entitlementFitsVisit(entitlement!, {
    customerId, branchId: branchId + 1, vehicleType: "car", mode: "manual",
  }), true, "an empty branch scope applies at every location");
  assert.equal(entitlementFitsVisit(entitlement!, {
    customerId, branchId, vehicleType: "motorcycle", mode: "manual",
  }), false);
  assert.equal(entitlementFitsVisit(entitlement!, {
    customerId: customerId + 1, branchId, vehicleType: "car", mode: "manual",
  }), false);
});

test("concurrent reservations cannot overdraw, and consume/release are idempotent", async () => {
  assert.ok(entitlementId);
  const reserve = (visitId: number) => db.transaction((tx) => reservePackageUse(tx, {
    entitlementId,
    customerId,
    branchId,
    visitId,
    vehicleType: "car",
    mode: "manual",
  }));
  const concurrent = await Promise.all([reserve(940_001), reserve(940_002)]);
  assert.deepEqual(concurrent.sort(), ["ok", "ok"], "two included uses may be reserved concurrently");

  const [afterConcurrent] = await db.select().from(customerPackageEntitlementsTable)
    .where(eq(customerPackageEntitlementsTable.id, entitlementId));
  assert.equal(afterConcurrent?.remainingUses, 0);
  assert.equal(afterConcurrent?.reservedUses, 2);

  const noThirdUse = await reserve(940_003);
  assert.equal(noThirdUse, "unavailable");
  const duplicate = await reserve(940_001);
  assert.equal(duplicate, "duplicate");

  const firstConsumed = await db.transaction((tx) => consumeReservedPackageUse(tx, {
    entitlementId, visitId: 940_001, branchId,
  }));
  const duplicateConsume = await db.transaction((tx) => consumeReservedPackageUse(tx, {
    entitlementId, visitId: 940_001, branchId,
  }));
  assert.equal(firstConsumed, true);
  assert.equal(duplicateConsume, true);

  const released = await db.transaction((tx) => releaseReservedPackageUse(tx, {
    entitlementId, visitId: 940_002, branchId, reason: "Integration test release",
  }));
  const duplicateRelease = await db.transaction((tx) => releaseReservedPackageUse(tx, {
    entitlementId, visitId: 940_002, branchId, reason: "Integration test duplicate release",
  }));
  assert.equal(released, true);
  assert.equal(duplicateRelease, true);

  const [finalBalance] = await db.select().from(customerPackageEntitlementsTable)
    .where(and(
      eq(customerPackageEntitlementsTable.id, entitlementId),
      eq(customerPackageEntitlementsTable.customerId, customerId),
    ));
  assert.equal(finalBalance?.remainingUses, 1);
  assert.equal(finalBalance?.reservedUses, 0);
  assert.ok(finalBalance!.remainingUses >= 0);

  const ledger = await db.select().from(packageLedgerTable)
    .where(eq(packageLedgerTable.entitlementId, entitlementId));
  assert.equal(ledger.length, 5, "issue, two reservations, one redemption and one release are ledgered");
});
