import {
  customerPackageEntitlementsTable,
  db,
  loyaltyProgramsTable,
  packageLedgerTable,
  servicePackageBranchesTable,
  servicePackagesTable,
  usersTable,
} from "@workspace/db";
import { and, eq, sql } from "drizzle-orm";

export type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type PackageIssueInput = {
  customerId: number;
  packageId: number;
  businessId?: number | null;
  vehicleId?: number | null;
  businessLocationId?: number | null;
  branchIds?: number[];
  expiresAt?: Date | null;
  idempotencyKey: string;
  packageSnapshot?: {
    packageCode: string;
    packageName: string;
    includedUses: number;
    validDays: number | null;
    coveredVehicleTypes: string[];
    coveredModes: string[];
    branchIds: number[];
    benefits: unknown[];
  };
  actorId?: string | null;
  reason?: string;
  voucherCode?: string | null;
};

export async function lockIdempotencyKey(tx: DbTransaction, key: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
}

export async function issueCustomerPackage(
  tx: DbTransaction,
  input: PackageIssueInput,
): Promise<{ entitlementId: number } | { error: "customer" | "package" | "program" | "branches" | "key_conflict" }> {
  await lockIdempotencyKey(tx, `package-issue:${input.idempotencyKey}`);
  const [existing] = await tx
    .select()
    .from(customerPackageEntitlementsTable)
    .where(eq(customerPackageEntitlementsTable.issueKey, input.idempotencyKey))
    .limit(1);
  if (existing) {
    return existing.customerId === input.customerId &&
      existing.packageId === input.packageId &&
      (existing.businessId ?? null) === (input.businessId ?? null) &&
      (existing.vehicleId ?? null) === (input.vehicleId ?? null) &&
      (existing.businessLocationId ?? null) === (input.businessLocationId ?? null) &&
      (!input.branchIds?.length ||
        JSON.stringify([...existing.branchIds].sort((a, b) => a - b)) ===
          JSON.stringify([...input.branchIds].sort((a, b) => a - b))) &&
      (!input.expiresAt ||
        (existing.expiresAt?.getTime() ?? null) === (input.expiresAt?.getTime() ?? null))
      ? { entitlementId: existing.id }
      : { error: "key_conflict" };
  }

  const [servicePackage] = await tx
    .select()
    .from(servicePackagesTable)
    .where(eq(servicePackagesTable.id, input.packageId))
    .for("update")
    .limit(1);
  if (!servicePackage || (!input.packageSnapshot && servicePackage.status !== "active")) return { error: "package" };

  const [program] = servicePackage.programId
    ? await tx
        .select()
        .from(loyaltyProgramsTable)
        .where(eq(loyaltyProgramsTable.id, servicePackage.programId))
        .limit(1)
    : [null];
  const now = new Date();
  if (
    !input.packageSnapshot &&
    servicePackage.programId &&
    (!program ||
      program.status !== "active" ||
      (program.startsAt && program.startsAt > now) ||
      (program.endsAt && program.endsAt <= now))
  ) {
    return { error: "program" };
  }

  const [customer] = await tx
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(and(eq(usersTable.id, input.customerId), eq(usersTable.role, "customer")))
    .limit(1);
  if (!customer) return { error: "customer" };

  const branchRows = await tx
    .select({ branchId: servicePackageBranchesTable.branchId })
    .from(servicePackageBranchesTable)
    .where(eq(servicePackageBranchesTable.packageId, servicePackage.id));
  const branchIds = input.packageSnapshot?.branchIds ?? branchRows.map(({ branchId }) => branchId);
  const requestedBranchIds = input.branchIds;
  if (
    requestedBranchIds?.length &&
    branchIds.length > 0 &&
    requestedBranchIds.some((branchId) => !branchIds.includes(branchId))
  ) {
    return { error: "branches" };
  }
  const assignedBranchIds = requestedBranchIds?.length ? requestedBranchIds : branchIds;
  const packageTerms = input.packageSnapshot ?? {
    packageCode: servicePackage.packageCode,
    packageName: servicePackage.packageName,
    includedUses: servicePackage.includedUses,
    validDays: servicePackage.validDays,
    coveredVehicleTypes: servicePackage.coveredVehicleTypes,
    coveredModes: servicePackage.coveredModes,
    branchIds,
    benefits: servicePackage.benefits,
  };
  const expiresAt =
    input.expiresAt ??
    (packageTerms.validDays
      ? new Date(now.getTime() + packageTerms.validDays * 24 * 60 * 60 * 1000)
      : null);
  const [entitlement] = await tx
    .insert(customerPackageEntitlementsTable)
    .values({
      customerId: input.customerId,
      packageId: servicePackage.id,
      businessId: input.businessId ?? null,
      vehicleId: input.vehicleId ?? null,
      businessLocationId: input.businessLocationId ?? null,
      totalUses: packageTerms.includedUses,
      remainingUses: packageTerms.includedUses,
      coveredVehicleTypes: packageTerms.coveredVehicleTypes,
      coveredModes: packageTerms.coveredModes,
      branchIds: assignedBranchIds,
      packageSnapshot: packageTerms,
      issuedAt: now,
      validFrom: now,
      expiresAt,
      issueKey: input.idempotencyKey,
      voucherCode: input.voucherCode ?? null,
      status: "active",
    })
    .returning({ id: customerPackageEntitlementsTable.id });
  await tx.insert(packageLedgerTable).values({
    entitlementId: entitlement!.id,
    action: "issue",
    remainingDelta: packageTerms.includedUses,
    reservedDelta: 0,
    remainingAfter: packageTerms.includedUses,
    reservedAfter: 0,
    idempotencyKey: `issue:${input.idempotencyKey}`,
    actorId: input.actorId ?? null,
    reason: input.reason ?? "Package issued",
  });
  return { entitlementId: entitlement!.id };
}

export function getEntitlementStatus(
  entitlement: { status: string; remainingUses: number; reservedUses: number; expiresAt: Date | null },
  at = new Date(),
): "active" | "exhausted" | "expired" | "suspended" {
  if (entitlement.status === "suspended") return "suspended";
  if (entitlement.expiresAt && entitlement.expiresAt <= at) return "expired";
  if (entitlement.remainingUses === 0 && entitlement.reservedUses === 0) return "exhausted";
  return "active";
}

export function entitlementFitsVisit(
  entitlement: {
    customerId: number;
    vehicleId: number | null;
    remainingUses: number;
    reservedUses: number;
    status: string;
    validFrom: Date;
    expiresAt: Date | null;
    branchIds: number[];
    coveredVehicleTypes: string[];
    coveredModes: string[];
  },
  input: { customerId: number; branchId: number; vehicleType: string; mode: string; vehicleId?: number | null },
  at = new Date(),
) {
  return (
    entitlement.customerId === input.customerId &&
    (!entitlement.vehicleId || entitlement.vehicleId === input.vehicleId) &&
    entitlement.status === "active" &&
    entitlement.remainingUses > 0 &&
    entitlement.validFrom <= at &&
    (!entitlement.expiresAt || entitlement.expiresAt > at) &&
    (!entitlement.branchIds.length || entitlement.branchIds.includes(input.branchId)) &&
    entitlement.coveredVehicleTypes.includes(input.vehicleType) &&
    entitlement.coveredModes.includes(input.mode)
  );
}

export async function reservePackageUse(
  tx: DbTransaction,
  input: {
    entitlementId: number;
    customerId: number;
    vehicleId?: number | null;
    branchId: number;
    visitId: number;
    vehicleType: string;
    mode: string;
    actorId?: string | null;
  },
): Promise<"ok" | "unavailable" | "duplicate"> {
  const idempotencyKey = `visit:${input.visitId}:reserve`;
  await lockIdempotencyKey(tx, idempotencyKey);
  const [previous] = await tx
    .select({ id: packageLedgerTable.id, entitlementId: packageLedgerTable.entitlementId })
    .from(packageLedgerTable)
    .where(eq(packageLedgerTable.idempotencyKey, idempotencyKey))
    .limit(1);
  if (previous) return previous.entitlementId === input.entitlementId ? "duplicate" : "unavailable";

  const [entitlement] = await tx
    .select()
    .from(customerPackageEntitlementsTable)
    .where(eq(customerPackageEntitlementsTable.id, input.entitlementId))
    .for("update")
    .limit(1);
  if (!entitlement || !entitlementFitsVisit(entitlement, input)) return "unavailable";

  const remainingAfter = entitlement.remainingUses - 1;
  const reservedAfter = entitlement.reservedUses + 1;
  await tx
    .update(customerPackageEntitlementsTable)
    .set({ remainingUses: remainingAfter, reservedUses: reservedAfter })
    .where(
      and(
        eq(customerPackageEntitlementsTable.id, entitlement.id),
        eq(customerPackageEntitlementsTable.remainingUses, entitlement.remainingUses),
      ),
    );
  await tx.insert(packageLedgerTable).values({
    entitlementId: entitlement.id,
    action: "reserve",
    remainingDelta: -1,
    reservedDelta: 1,
    remainingAfter,
    reservedAfter,
    visitId: input.visitId,
    branchId: input.branchId,
    idempotencyKey,
    actorId: input.actorId ?? null,
    reason: "Usage reserved for wash visit",
  });
  return "ok";
}

export async function consumeReservedPackageUse(
  tx: DbTransaction,
  input: { entitlementId: number; visitId: number; branchId: number; actorId?: string | null },
) {
  const idempotencyKey = `visit:${input.visitId}:redeem`;
  await lockIdempotencyKey(tx, idempotencyKey);
  const [previous] = await tx
    .select({ id: packageLedgerTable.id })
    .from(packageLedgerTable)
    .where(eq(packageLedgerTable.idempotencyKey, idempotencyKey))
    .limit(1);
  if (previous) return true;

  const [entitlement] = await tx
    .select()
    .from(customerPackageEntitlementsTable)
    .where(eq(customerPackageEntitlementsTable.id, input.entitlementId))
    .for("update")
    .limit(1);
  if (!entitlement || entitlement.reservedUses < 1) return false;
  const reservedAfter = entitlement.reservedUses - 1;
  const status =
    entitlement.remainingUses === 0 && reservedAfter === 0 ? "exhausted" : entitlement.status;
  await tx
    .update(customerPackageEntitlementsTable)
    .set({ reservedUses: reservedAfter, status })
    .where(eq(customerPackageEntitlementsTable.id, entitlement.id));
  await tx.insert(packageLedgerTable).values({
    entitlementId: entitlement.id,
    action: "redeem",
    remainingDelta: 0,
    reservedDelta: -1,
    remainingAfter: entitlement.remainingUses,
    reservedAfter,
    visitId: input.visitId,
    branchId: input.branchId,
    idempotencyKey,
    actorId: input.actorId ?? null,
    reason: "Reserved package use consumed when washing started",
  });
  return true;
}

export async function releaseReservedPackageUse(
  tx: DbTransaction,
  input: { entitlementId: number; visitId: number; branchId: number; actorId?: string | null; reason: string },
) {
  const idempotencyKey = `visit:${input.visitId}:release`;
  await lockIdempotencyKey(tx, idempotencyKey);
  const [previous] = await tx
    .select({ id: packageLedgerTable.id })
    .from(packageLedgerTable)
    .where(eq(packageLedgerTable.idempotencyKey, idempotencyKey))
    .limit(1);
  if (previous) return true;

  const [entitlement] = await tx
    .select()
    .from(customerPackageEntitlementsTable)
    .where(eq(customerPackageEntitlementsTable.id, input.entitlementId))
    .for("update")
    .limit(1);
  if (!entitlement || entitlement.reservedUses < 1) return false;
  const remainingAfter = entitlement.remainingUses + 1;
  const reservedAfter = entitlement.reservedUses - 1;
  const status = entitlement.status === "exhausted" ? "active" : entitlement.status;
  await tx
    .update(customerPackageEntitlementsTable)
    .set({ remainingUses: remainingAfter, reservedUses: reservedAfter, status })
    .where(eq(customerPackageEntitlementsTable.id, entitlement.id));
  await tx.insert(packageLedgerTable).values({
    entitlementId: entitlement.id,
    action: "release",
    remainingDelta: 1,
    reservedDelta: -1,
    remainingAfter,
    reservedAfter,
    visitId: input.visitId,
    branchId: input.branchId,
    idempotencyKey,
    actorId: input.actorId ?? null,
    reason: input.reason,
  });
  return true;
}

