import {
  and,
  arrayContains,
  count,
  desc,
  eq,
  exists,
  gt,
  ilike,
  inArray,
  isNull,
  lte,
  max,
  or,
} from "drizzle-orm";
import {
  customerPackageEntitlementsTable,
  db,
  membershipsTable,
  vehicleCustomerLinksTable,
  vehiclePlateHistoryTable,
  vehiclesTable,
  usersTable,
  washBoxesTable,
  washSessionsTable,
} from "@workspace/db";

function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, "\\$&");
}

export function maskPhone(phone: string) {
  const digits = phone.replace(/\D/g, "");
  const lastFour = digits.slice(-4);
  return lastFour.length === 4 ? `•••• ${lastFour}` : "••••";
}

function toIsoString(value: Date | null) {
  if (!value) throw new Error("Branch customer activity is missing its visit timestamp.");
  return value.toISOString();
}

export async function findBranchCustomerAtBranch(branchId: number, customerId: number) {
  const now = new Date();
  const hasBranchHistory = exists(
    db
      .select({ id: washSessionsTable.id })
      .from(washSessionsTable)
      .innerJoin(washBoxesTable, eq(washBoxesTable.id, washSessionsTable.boxId))
      .where(
        and(
          eq(washSessionsTable.userId, usersTable.id),
          eq(washBoxesTable.branchId, branchId),
        ),
      ),
  );
  const hasEligiblePackage = exists(
    db
      .select({ id: customerPackageEntitlementsTable.id })
      .from(customerPackageEntitlementsTable)
      .where(
        and(
          eq(customerPackageEntitlementsTable.customerId, usersTable.id),
          eq(customerPackageEntitlementsTable.status, "active"),
          gt(customerPackageEntitlementsTable.remainingUses, 0),
          lte(customerPackageEntitlementsTable.validFrom, now),
          or(
            isNull(customerPackageEntitlementsTable.expiresAt),
            gt(customerPackageEntitlementsTable.expiresAt, now),
          ),
          or(
            eq(customerPackageEntitlementsTable.branchIds, []),
            arrayContains(customerPackageEntitlementsTable.branchIds, [branchId]),
          ),
        ),
      ),
  );
  const [customer] = await db
    .select({ id: usersTable.id, name: usersTable.name })
    .from(usersTable)
    .where(
      and(
        eq(usersTable.id, customerId),
        eq(usersTable.role, "customer"),
        isNull(usersTable.mergedIntoCustomerId),
        or(hasBranchHistory, hasEligiblePackage),
      ),
    )
    .limit(1);
  return customer ?? null;
}

export async function listBranchCustomers(branchId: number, search: string) {
  const trimmedSearch = search.trim();
  const searchPattern = `%${escapeLike(trimmedSearch)}%`;
  const normalizedPlateSearch = trimmedSearch.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const now = new Date();
  const hasBranchHistory = exists(
    db
      .select({ id: washSessionsTable.id })
      .from(washSessionsTable)
      .innerJoin(washBoxesTable, eq(washBoxesTable.id, washSessionsTable.boxId))
      .where(
        and(
          eq(washSessionsTable.userId, usersTable.id),
          eq(washBoxesTable.branchId, branchId),
        ),
      ),
  );
  const hasEligiblePackage = exists(
    db
      .select({ id: customerPackageEntitlementsTable.id })
      .from(customerPackageEntitlementsTable)
      .where(
        and(
          eq(customerPackageEntitlementsTable.customerId, usersTable.id),
          eq(customerPackageEntitlementsTable.status, "active"),
          gt(customerPackageEntitlementsTable.remainingUses, 0),
          lte(customerPackageEntitlementsTable.validFrom, now),
          or(
            isNull(customerPackageEntitlementsTable.expiresAt),
            gt(customerPackageEntitlementsTable.expiresAt, now),
          ),
          or(
            eq(customerPackageEntitlementsTable.branchIds, []),
            arrayContains(customerPackageEntitlementsTable.branchIds, [branchId]),
          ),
        ),
      ),
  );
  const searchMatches = [
    ilike(usersTable.name, searchPattern),
    ilike(usersTable.phone, searchPattern),
  ];
  if (normalizedPlateSearch.length >= 3) {
    searchMatches.push(
      exists(
        db
          .select({ id: vehiclePlateHistoryTable.id })
          .from(vehiclePlateHistoryTable)
          .innerJoin(vehiclesTable, eq(vehiclesTable.id, vehiclePlateHistoryTable.vehicleId))
          .leftJoin(
            vehicleCustomerLinksTable,
            and(
              eq(vehicleCustomerLinksTable.vehicleId, vehiclesTable.id),
              eq(vehicleCustomerLinksTable.status, "active"),
            ),
          )
          .where(
            and(
              isNull(vehiclePlateHistoryTable.effectiveTo),
              ilike(vehiclePlateHistoryTable.normalizedPlate, `%${escapeLike(normalizedPlateSearch)}%`),
              or(
                eq(vehiclesTable.customerId, usersTable.id),
                eq(vehicleCustomerLinksTable.customerId, usersTable.id),
              ),
            ),
          ),
      ),
    );
  }

  const candidates = await db
    .select({
      id: usersTable.id,
      name: usersTable.name,
      phone: usersTable.phone,
      membershipTier: usersTable.membershipTier,
    })
    .from(usersTable)
    .where(
      and(
        eq(usersTable.role, "customer"),
        isNull(usersTable.mergedIntoCustomerId),
        or(...searchMatches),
        or(hasBranchHistory, hasEligiblePackage),
      ),
    )
    .orderBy(usersTable.name)
    .limit(200);
  if (!candidates.length) return [];

  const activityRows = await db
    .select({
      customerId: washSessionsTable.userId,
      visitsAtBranch: count(washSessionsTable.id),
      lastVisitAtBranch: max(washSessionsTable.startTime),
    })
    .from(washSessionsTable)
    .innerJoin(washBoxesTable, eq(washBoxesTable.id, washSessionsTable.boxId))
    .where(
      and(
        eq(washBoxesTable.branchId, branchId),
        inArray(washSessionsTable.userId, candidates.map((customer) => customer.id)),
      ),
    )
    .groupBy(washSessionsTable.userId);
  const activityByCustomer = new Map(
    activityRows.map((row) => [row.customerId, row]),
  );

  return candidates
    .map((row) => {
      const activity = activityByCustomer.get(row.id);
      return {
        id: row.id,
        name: row.name,
        phoneMasked: maskPhone(row.phone),
        membershipTier: row.membershipTier,
        visitsAtBranch: activity?.visitsAtBranch ?? 0,
        lastVisitAtBranch: activity?.lastVisitAtBranch?.toISOString() ?? null,
      };
    })
    .sort((left, right) =>
      (right.lastVisitAtBranch ?? "").localeCompare(left.lastVisitAtBranch ?? "") ||
      left.name.localeCompare(right.name),
    )
    .slice(0, 30);
}

export async function getBranchCustomer(branchId: number, customerId: number) {
  const lastVisitAtBranch = max(washSessionsTable.startTime);
  const [customer] = await db
    .select({
      id: usersTable.id,
      name: usersTable.name,
      phone: usersTable.phone,
      membershipTier: usersTable.membershipTier,
      points: usersTable.points,
      visitsAtBranch: count(washSessionsTable.id),
      lastVisitAtBranch,
    })
    .from(usersTable)
    .innerJoin(washSessionsTable, eq(washSessionsTable.userId, usersTable.id))
    .innerJoin(washBoxesTable, eq(washBoxesTable.id, washSessionsTable.boxId))
    .where(
      and(
        eq(usersTable.id, customerId),
        eq(usersTable.role, "customer"),
        isNull(usersTable.mergedIntoCustomerId),
        eq(washBoxesTable.branchId, branchId),
      ),
    )
    .groupBy(
      usersTable.id,
      usersTable.name,
      usersTable.phone,
      usersTable.membershipTier,
      usersTable.points,
    );

  if (!customer) return null;

  const [membership] = await db
    .select({
      tier: membershipsTable.tier,
      status: membershipsTable.status,
      points: membershipsTable.points,
      totalWashes: membershipsTable.totalWashes,
      coveredVehicleTypes: membershipsTable.coveredVehicleTypes,
      coveredModes: membershipsTable.coveredModes,
      expiryDate: membershipsTable.expiryDate,
    })
    .from(membershipsTable)
    .where(eq(membershipsTable.userId, customerId))
    .limit(1);

  const recentWashSessions = await db
    .select({
      id: washSessionsTable.id,
      status: washSessionsTable.status,
      plateNumber: washSessionsTable.plateNumber,
      currentMode: washSessionsTable.currentMode,
      startTime: washSessionsTable.startTime,
      endTime: washSessionsTable.endTime,
    })
    .from(washSessionsTable)
    .innerJoin(washBoxesTable, eq(washBoxesTable.id, washSessionsTable.boxId))
    .where(
      and(
        eq(washSessionsTable.userId, customerId),
        eq(washBoxesTable.branchId, branchId),
      ),
    )
    .orderBy(desc(washSessionsTable.startTime))
    .limit(10);

  return {
    id: customer.id,
    name: customer.name,
    phoneMasked: maskPhone(customer.phone),
    membershipTier: customer.membershipTier,
    points: customer.points,
    visitsAtBranch: customer.visitsAtBranch,
    lastVisitAtBranch: toIsoString(customer.lastVisitAtBranch),
    membership: membership
      ? {
          ...membership,
          expiryDate: membership.expiryDate?.toISOString() ?? null,
        }
      : null,
    recentWashSessions: recentWashSessions.map((session) => ({
      ...session,
      startTime: session.startTime.toISOString(),
      endTime: session.endTime?.toISOString() ?? null,
    })),
  };
}
