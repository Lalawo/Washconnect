import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import {
  branchesTable,
  customerPackageEntitlementsTable,
  db,
  membershipsTable,
  servicePackagesTable,
  permissionsTable,
  pool,
  rolePermissionsTable,
  rolesTable,
  vehiclePlateHistoryTable,
  vehiclesTable,
  usersTable,
  washBoxesTable,
  washSessionsTable,
} from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import {
  findBranchCustomerAtBranch,
  getBranchCustomer,
  listBranchCustomers,
} from "../src/lib/branch-customers";
import { syncBuiltInAccessControl } from "../src/routes/auth";

let branchIds: number[] = [];
let boxIds: number[] = [];
let customerIds: number[] = [];
let packageId: number | null = null;
let vehicleId: number | null = null;
let customerPhone = "";

before(async () => {
  const branches = await db
    .insert(branchesTable)
    .values([
      { name: "Customer lookup branch A", address: "Test-only address A" },
      { name: "Customer lookup branch B", address: "Test-only address B" },
    ])
    .returning({ id: branchesTable.id });
  branchIds = branches.map(({ id }) => id);

  const boxes = await db
    .insert(washBoxesTable)
    .values([
      { branchId: branchIds[0]!, boxCode: `LOOKUP-A-${crypto.randomUUID()}` },
      { branchId: branchIds[1]!, boxCode: `LOOKUP-B-${crypto.randomUUID()}` },
    ])
    .returning({ id: washBoxesTable.id, boxCode: washBoxesTable.boxCode });
  boxIds = boxes.map(({ id }) => id);

  const unique = crypto.randomUUID().replaceAll("-", "");
  customerPhone = `090${unique.slice(-7)}`;
  const customers = await db
    .insert(usersTable)
    .values([
      {
        name: `Lookup Customer ${unique.slice(0, 5)}`,
        phone: customerPhone,
        passwordHash: "integration-test-only",
        role: "customer",
        membershipTier: "gold",
        points: 240,
      },
      {
        name: `Other Branch Customer ${unique.slice(5, 10)}`,
        phone: `091${unique.slice(0, 7)}`,
        passwordHash: "integration-test-only",
        role: "customer",
      },
      {
        name: `Package Only Customer ${unique.slice(10, 15)}`,
        phone: `092${unique.slice(0, 7)}`,
        passwordHash: "integration-test-only",
        role: "customer",
      },
    ])
    .returning({ id: usersTable.id });
  customerIds = customers.map(({ id }) => id);

  await db.insert(membershipsTable).values({
    userId: customerIds[0]!,
    cardNumber: `INTERNAL-${unique.slice(0, 8)}`,
    tier: "gold",
    points: 240,
    totalWashes: 5,
  });

  await db.insert(washSessionsTable).values([
    {
      boxId: boxIds[0]!,
      boxCode: boxes[0]!.boxCode,
      userId: customerIds[0]!,
      plateNumber: "51A-111.11",
      status: "completed",
      currentMode: "self",
      startTime: new Date("2026-01-10T09:00:00.000Z"),
    },
    {
      boxId: boxIds[0]!,
      boxCode: boxes[0]!.boxCode,
      userId: customerIds[0]!,
      plateNumber: "51A-222.22",
      status: "completed",
      currentMode: "manual",
      startTime: new Date("2026-02-10T09:00:00.000Z"),
    },
    {
      boxId: boxIds[1]!,
      boxCode: boxes[1]!.boxCode,
      userId: customerIds[0]!,
      plateNumber: "51B-333.33",
      status: "completed",
      currentMode: "automatic",
      startTime: new Date("2026-03-10T09:00:00.000Z"),
    },
    {
      boxId: boxIds[1]!,
      boxCode: boxes[1]!.boxCode,
      userId: customerIds[1]!,
      plateNumber: "51B-444.44",
      status: "completed",
      currentMode: "self",
      startTime: new Date("2026-04-10T09:00:00.000Z"),
    },
  ]);

  const [servicePackage] = await db
    .insert(servicePackagesTable)
    .values({
      packageCode: `LOOKUP-${unique.slice(0, 8)}`,
      packageName: "Branch eligible wash package",
      includedUses: 5,
      status: "active",
    })
    .returning({ id: servicePackagesTable.id });
  packageId = servicePackage!.id;
  await db.insert(customerPackageEntitlementsTable).values({
    customerId: customerIds[2]!,
    packageId,
    totalUses: 5,
    remainingUses: 5,
    branchIds: [branchIds[1]!],
    issueKey: `lookup-package-${unique}`,
  });
  const [vehicle] = await db
    .insert(vehiclesTable)
    .values({
      customerId: customerIds[2]!,
      plateNumber: "72Z-999.99",
      vehicleType: "car",
    })
    .returning({ id: vehiclesTable.id });
  vehicleId = vehicle!.id;
  await db.insert(vehiclePlateHistoryTable).values({
    vehicleId,
    plateNumber: "72Z-999.99",
    normalizedPlate: "72Z99999",
  });
});

after(async () => {
  if (customerIds.length) {
    await db.delete(customerPackageEntitlementsTable).where(inArray(customerPackageEntitlementsTable.customerId, customerIds));
  }
  if (vehicleId !== null) {
    await db.delete(vehiclePlateHistoryTable).where(eq(vehiclePlateHistoryTable.vehicleId, vehicleId));
    await db.delete(vehiclesTable).where(eq(vehiclesTable.id, vehicleId));
  }
  if (packageId !== null) {
    await db.delete(servicePackagesTable).where(eq(servicePackagesTable.id, packageId));
  }
  if (customerIds.length) {
    await db.delete(washSessionsTable).where(inArray(washSessionsTable.userId, customerIds));
    await db.delete(membershipsTable).where(inArray(membershipsTable.userId, customerIds));
    await db.delete(usersTable).where(inArray(usersTable.id, customerIds));
  }
  if (boxIds.length) {
    await db.delete(washBoxesTable).where(inArray(washBoxesTable.id, boxIds));
  }
  if (branchIds.length) {
    await db.delete(branchesTable).where(inArray(branchesTable.id, branchIds));
  }
  await pool.end();
});

test("branch lookup finds local history, eligible package owners, and known plates", async () => {
  const [branchA, branchB] = branchIds;
  const [linkedCustomer, otherCustomer] = customerIds;
  assert.ok(branchA && branchB && linkedCustomer && otherCustomer);

  const results = await listBranchCustomers(branchA, "Lookup Customer");
  assert.equal(results.length, 1);
  assert.equal(results[0]!.id, linkedCustomer);
  assert.equal(results[0]!.visitsAtBranch, 2);
  assert.equal(results[0]!.lastVisitAtBranch, "2026-02-10T09:00:00.000Z");
  assert.match(results[0]!.phoneMasked, /^•••• \d{4}$/);
  assert.equal("phone" in results[0]!, false);

  const otherBranchResults = await listBranchCustomers(branchB, "Other Branch Customer");
  assert.equal(otherBranchResults.length, 1);
  assert.equal(otherBranchResults[0]!.id, otherCustomer);

  const packageOnlyId = customerIds[2]!;
  const packageHolderResults = await listBranchCustomers(branchB, "Package Only Customer");
  assert.equal(packageHolderResults.length, 1);
  assert.equal(packageHolderResults[0]!.id, packageOnlyId);
  assert.equal(packageHolderResults[0]!.visitsAtBranch, 0);
  assert.equal(packageHolderResults[0]!.lastVisitAtBranch, null);
  assert.equal((await findBranchCustomerAtBranch(branchB, packageOnlyId))?.id, packageOnlyId);

  const plateMatchResults = await listBranchCustomers(branchB, "72Z-999.99");
  assert.equal(plateMatchResults.length, 1);
  assert.equal(plateMatchResults[0]!.id, packageOnlyId);
});

test("customer detail returns only this branch's sessions and no wallet or card secret", async () => {
  const [branchA] = branchIds;
  const [linkedCustomer, otherCustomer] = customerIds;
  assert.ok(branchA && linkedCustomer && otherCustomer);

  const detail = await getBranchCustomer(branchA, linkedCustomer);
  assert.ok(detail);
  assert.equal(detail.visitsAtBranch, 2);
  assert.deepEqual(
    detail.recentWashSessions.map(({ plateNumber }) => plateNumber).sort(),
    ["51A-111.11", "51A-222.22"],
  );
  assert.equal(detail.membership?.tier, "gold");
  assert.equal("cardNumber" in (detail.membership ?? {}), false);
  assert.equal("walletBalance" in detail, false);
  assert.equal(await getBranchCustomer(branchA, otherCustomer), null);
});

test("only location managers, receptionists, and cashiers receive lookup permission", async () => {
  await syncBuiltInAccessControl();
  const grants = await db
    .select({
      roleCode: rolesTable.roleCode,
      permissionCode: permissionsTable.permissionCode,
    })
    .from(rolePermissionsTable)
    .innerJoin(rolesTable, eq(rolesTable.id, rolePermissionsTable.roleId))
    .innerJoin(permissionsTable, eq(permissionsTable.id, rolePermissionsTable.permissionId))
    .where(inArray(rolesTable.roleCode, [
      "location_manager",
      "receptionist",
      "cashier",
      "technician",
      "partner_admin",
    ]));
  const roleCodesWithLookup = new Set(
    grants
      .filter(({ permissionCode }) => permissionCode === "customers.read")
      .map(({ roleCode }) => roleCode),
  );
  assert.deepEqual(
    [...roleCodesWithLookup].sort(),
    ["cashier", "location_manager", "receptionist"],
  );
});
