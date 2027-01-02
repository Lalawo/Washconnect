import { and, eq, gt, isNull, lte, or, sql } from "drizzle-orm";
import {
  appUsersTable,
  auditLogsTable,
  brandsTable,
  db,
  locationsTable,
  organizationsTable,
  partnersTable,
  rolesTable,
  userDataScopesTable,
  userInvitationsTable,
  userRoleAssignmentsTable,
} from "@workspace/db";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Reader = Tx | typeof db;

export const PLATFORM_ADMIN_ROLE = "platform_super_admin";

/** Changes that can remove a platform administrator run one at a time, so two of them cannot each remove "the other" one. */
export async function lockPlatformAdmins(tx: Tx) {
  await tx.execute(sql`select pg_advisory_xact_lock(614298103)`);
}

export async function countPlatformAdmins(tx: Tx) {
  const now = new Date();
  const rows = await tx.selectDistinct({ id: appUsersTable.id }).from(appUsersTable)
    .innerJoin(userRoleAssignmentsTable, eq(userRoleAssignmentsTable.userId, appUsersTable.id))
    .innerJoin(rolesTable, eq(rolesTable.id, userRoleAssignmentsTable.roleId))
    .innerJoin(userDataScopesTable, eq(userDataScopesTable.userId, appUsersTable.id))
    .where(and(
      eq(appUsersTable.status, "active"),
      eq(rolesTable.roleCode, PLATFORM_ADMIN_ROLE),
      eq(rolesTable.status, "active"),
      eq(userRoleAssignmentsTable.status, "active"),
      lte(userRoleAssignmentsTable.effectiveFrom, now),
      or(isNull(userRoleAssignmentsTable.effectiveTo), gt(userRoleAssignmentsTable.effectiveTo, now)),
      eq(userDataScopesTable.scopeType, "PLATFORM"),
      eq(userDataScopesTable.accessLevel, "ADMIN"),
      eq(userDataScopesTable.status, "active"),
      lte(userDataScopesTable.effectiveFrom, now),
      or(isNull(userDataScopesTable.effectiveTo), gt(userDataScopesTable.effectiveTo, now)),
    ));
  return rows.length;
}

/** Name of the record a scope points at; null when it does not exist. */
export async function scopeName(reader: Reader, scopeType: string, scopeId: string | null): Promise<string | null> {
  if (scopeType === "PLATFORM") return "Toàn nền tảng";
  if (!scopeId) return null;
  const [row] = scopeType === "ORGANIZATION"
    ? await reader.select({ name: organizationsTable.organizationName }).from(organizationsTable).where(eq(organizationsTable.id, scopeId)).limit(1)
    : scopeType === "PARTNER"
      ? await reader.select({ name: partnersTable.partnerName }).from(partnersTable).where(eq(partnersTable.id, scopeId)).limit(1)
      : scopeType === "BRAND"
        ? await reader.select({ name: brandsTable.brandName }).from(brandsTable).where(eq(brandsTable.id, scopeId)).limit(1)
        : scopeType === "LOCATION"
          ? await reader.select({ name: locationsTable.locationName }).from(locationsTable).where(eq(locationsTable.id, scopeId)).limit(1)
          : [];
  return row?.name ?? null;
}

export type Grant = {
  userId: string;
  roleId: string;
  scopeType: string;
  scopeId: string | null;
  accessLevel: string;
  grantedBy: string | null;
};

/** Gives a user a role and a data scope. A scope taken away earlier is switched back on, since a user has at most one row per scope. */
export async function grantAccess(tx: Tx, grant: Grant) {
  const now = new Date();
  const [assignment] = await tx.select({ id: userRoleAssignmentsTable.id }).from(userRoleAssignmentsTable)
    .where(and(
      eq(userRoleAssignmentsTable.userId, grant.userId),
      eq(userRoleAssignmentsTable.roleId, grant.roleId),
      eq(userRoleAssignmentsTable.status, "active"),
      or(isNull(userRoleAssignmentsTable.effectiveTo), gt(userRoleAssignmentsTable.effectiveTo, now)),
    )).limit(1);
  if (!assignment) {
    await tx.insert(userRoleAssignmentsTable).values({
      userId: grant.userId,
      roleId: grant.roleId,
      status: "active",
      createdBy: grant.grantedBy,
    });
  }
  const [scope] = await tx.select({ id: userDataScopesTable.id, status: userDataScopesTable.status }).from(userDataScopesTable)
    .where(and(
      eq(userDataScopesTable.userId, grant.userId),
      eq(userDataScopesTable.scopeType, grant.scopeType),
      grant.scopeId ? eq(userDataScopesTable.scopeId, grant.scopeId) : isNull(userDataScopesTable.scopeId),
    ))
    .orderBy(sql`(${userDataScopesTable.status} = 'active') desc`)
    .limit(1);
  if (scope) {
    await tx.update(userDataScopesTable).set({
      accessLevel: grant.accessLevel,
      status: "active",
      effectiveTo: null,
      ...(scope.status === "active" ? {} : { effectiveFrom: now }),
    }).where(eq(userDataScopesTable.id, scope.id));
  } else {
    await tx.insert(userDataScopesTable).values({
      userId: grant.userId,
      scopeType: grant.scopeType,
      scopeId: grant.scopeId,
      accessLevel: grant.accessLevel,
      status: "active",
    });
  }
}

/**
 * Turns the open invitations of a signed-in user's email into access. Only an address the identity provider has
 * verified counts, otherwise anyone could sign up with someone else's address and take their access.
 */
export async function claimInvitations(
  user: typeof appUsersTable.$inferSelect,
  verifiedEmails: () => Promise<string[]>,
): Promise<boolean> {
  const email = user.email.trim().toLowerCase();
  if (!email || user.status === "suspended") return false;
  const open = and(
    eq(userInvitationsTable.email, email),
    eq(userInvitationsTable.status, "pending"),
    gt(userInvitationsTable.expiresAt, new Date()),
  );
  const [waiting] = await db.select({ id: userInvitationsTable.id }).from(userInvitationsTable).where(open).limit(1);
  if (!waiting) return false;
  if (!(await verifiedEmails()).some((item) => item.trim().toLowerCase() === email)) return false;

  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(appUsersTable).where(eq(appUsersTable.id, user.id)).for("update");
    if (!current || current.status === "suspended") return false;
    const invitations = await tx.select({
      id: userInvitationsTable.id,
      roleId: userInvitationsTable.roleId,
      roleCode: rolesTable.roleCode,
      roleStatus: rolesTable.status,
      scopeType: userInvitationsTable.scopeType,
      scopeId: userInvitationsTable.scopeId,
      accessLevel: userInvitationsTable.accessLevel,
      invitedBy: userInvitationsTable.invitedBy,
    }).from(userInvitationsTable)
      .innerJoin(rolesTable, eq(rolesTable.id, userInvitationsTable.roleId))
      .where(open)
      .for("update", { of: userInvitationsTable });
    let granted = false;
    for (const invitation of invitations) {
      if (invitation.roleStatus !== "active" || !await scopeName(tx, invitation.scopeType, invitation.scopeId)) continue;
      await grantAccess(tx, { ...invitation, userId: user.id, grantedBy: invitation.invitedBy });
      await tx.update(userInvitationsTable)
        .set({ status: "accepted", acceptedBy: user.id, acceptedAt: new Date() })
        .where(eq(userInvitationsTable.id, invitation.id));
      await tx.insert(auditLogsTable).values({
        userId: user.id,
        portalType: "super_admin",
        action: "invitation_accepted",
        module: "access",
        entityType: "app_user",
        entityId: user.id,
        afterData: {
          invitationId: invitation.id,
          roleCode: invitation.roleCode,
          scopeType: invitation.scopeType,
          scopeId: invitation.scopeId,
          accessLevel: invitation.accessLevel,
        },
      });
      granted = true;
    }
    if (granted && current.status === "pending") {
      await tx.update(appUsersTable).set({ status: "active", updatedAt: new Date() }).where(eq(appUsersTable.id, user.id));
    }
    return granted;
  });
}
