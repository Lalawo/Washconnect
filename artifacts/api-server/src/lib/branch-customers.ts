import { and, count, desc, eq, ilike, max, or } from "drizzle-orm";
import {
  db,
  membershipsTable,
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
  const [customer] = await db
    .select({ id: usersTable.id, name: usersTable.name })
    .from(usersTable)
    .innerJoin(washSessionsTable, eq(washSessionsTable.userId, usersTable.id))
    .innerJoin(washBoxesTable, eq(washBoxesTable.id, washSessionsTable.boxId))
    .where(
      and(
        eq(usersTable.id, customerId),
        eq(usersTable.role, "customer"),
        eq(washBoxesTable.branchId, branchId),
      ),
    )
    .limit(1);
  return customer ?? null;
}

export async function listBranchCustomers(branchId: number, search: string) {
  const searchPattern = `%${escapeLike(search.trim())}%`;
  const lastVisitAtBranch = max(washSessionsTable.startTime);

  const rows = await db
    .select({
      id: usersTable.id,
      name: usersTable.name,
      phone: usersTable.phone,
      membershipTier: usersTable.membershipTier,
      visitsAtBranch: count(washSessionsTable.id),
      lastVisitAtBranch,
    })
    .from(usersTable)
    .innerJoin(washSessionsTable, eq(washSessionsTable.userId, usersTable.id))
    .innerJoin(washBoxesTable, eq(washBoxesTable.id, washSessionsTable.boxId))
    .where(
      and(
        eq(washBoxesTable.branchId, branchId),
        eq(usersTable.role, "customer"),
        or(
          ilike(usersTable.name, searchPattern),
          ilike(usersTable.phone, searchPattern),
        ),
      ),
    )
    .groupBy(
      usersTable.id,
      usersTable.name,
      usersTable.phone,
      usersTable.membershipTier,
    )
    .orderBy(desc(lastVisitAtBranch))
    .limit(30);

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    phoneMasked: maskPhone(row.phone),
    membershipTier: row.membershipTier,
    visitsAtBranch: row.visitsAtBranch,
    lastVisitAtBranch: toIsoString(row.lastVisitAtBranch),
  }));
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
