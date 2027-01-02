import { clerkClient, getAuth } from "@clerk/express";
import type { Request, RequestHandler } from "express";
import {
  and,
  asc,
  eq,
  gt,
  isNotNull,
  isNull,
  lte,
  or,
} from "drizzle-orm";
import {
  appUsersTable,
  db,
  locationsTable,
  partnersTable,
  permissionsTable,
  rolesTable,
  rolePermissionsTable,
  userDataScopesTable,
  userRoleAssignmentsTable,
  washServicesTable,
  washVisitsTable,
  branchesTable,
} from "@workspace/db";

const DEVELOPMENT_PORTAL_HEADER = "x-washconnect-dev-portal";
const DEVELOPMENT_PORTAL_USER_PREFIX = "dev:smartwash-portal:";
const DEVELOPMENT_PORTALS = {
  super_admin: {
    clerkUserId: `${DEVELOPMENT_PORTAL_USER_PREFIX}super_admin`,
    email: "developer+super-admin@smartwash.local",
    displayName: "Local developer · Super Admin",
    roleCode: "platform_super_admin",
  },
  partner: {
    clerkUserId: `${DEVELOPMENT_PORTAL_USER_PREFIX}partner`,
    email: "developer+partner@smartwash.local",
    displayName: "Local developer · Partner",
    roleCode: "partner_admin",
  },
  staff: {
    clerkUserId: "dev:smartwash-portal",
    email: "developer+staff@smartwash.local",
    displayName: "Local developer · Staff",
    roleCode: "location_manager",
  },
  customer: {
    clerkUserId: `${DEVELOPMENT_PORTAL_USER_PREFIX}customer`,
    email: "developer+customer@smartwash.local",
    displayName: "Local developer · Customer",
    roleCode: "customer_portal",
  },
  business: {
    clerkUserId: `${DEVELOPMENT_PORTAL_USER_PREFIX}business`,
    email: "developer+business@smartwash.local",
    displayName: "Local developer · Business",
    roleCode: "business_portal",
  },
} as const;
type DevelopmentPortal = keyof typeof DEVELOPMENT_PORTALS;

export type AccessScope = {
  scopeType: string;
  scopeId: string | null;
  accessLevel: string;
};

export type AccessContext = {
  user: typeof appUsersTable.$inferSelect;
  roles: string[];
  permissions: string[];
  scopes: AccessScope[];
  isPlatformAdmin: boolean;
  allowedBranchIds: number[];
  allowedBranchAccessLevels: Map<number, string>;
};

export function hasBranchAccess(
  context: Pick<AccessContext, "isPlatformAdmin" | "allowedBranchIds">,
  branchId: number,
) {
  return context.isPlatformAdmin || context.allowedBranchIds.includes(branchId);
}

const accessLevelRank: Record<string, number> = { VIEW: 1, MANAGE: 2, ADMIN: 3 };

export function hasPermissionInScope(
  context: Pick<AccessContext, "isPlatformAdmin" | "permissions" | "scopes">,
  permissionCode: string,
) {
  if (!context.permissions.includes(permissionCode)) return false;
  if (context.isPlatformAdmin) return true;
  const writePermission = permissionCode.endsWith(".write") || permissionCode.endsWith(".manage");
  const minimumRank = writePermission ? accessLevelRank.MANAGE : accessLevelRank.VIEW;
  return context.scopes.some((scope) => (accessLevelRank[scope.accessLevel] ?? 0) >= minimumRank);
}

export function hasBranchPermission(
  context: Pick<AccessContext, "isPlatformAdmin" | "permissions" | "allowedBranchAccessLevels">,
  branchId: number,
  permissionCode: string,
) {
  if (!context.permissions.includes(permissionCode)) return false;
  if (context.isPlatformAdmin) return true;
  const writePermission = permissionCode.endsWith(".write") || permissionCode.endsWith(".manage");
  const minimumRank = writePermission ? accessLevelRank.MANAGE : accessLevelRank.VIEW;
  return (accessLevelRank[context.allowedBranchAccessLevels.get(branchId) ?? ""] ?? 0) >= minimumRank;
}

const now = () => new Date();

function getDevelopmentPortalRequestRole(
  req: Pick<Request, "header">,
): DevelopmentPortal | null {
  if (process.env.NODE_ENV !== "development") return null;
  const role = req.header(DEVELOPMENT_PORTAL_HEADER);
  return role === "super_admin" || role === "partner" || role === "staff" ||
    role === "customer" || role === "business"
    ? role
    : null;
}

export function isDevelopmentPortalRequest(req: Pick<Request, "header">) {
  return getDevelopmentPortalRequestRole(req) !== null;
}

function getDevelopmentPortalUserRole(
  user: typeof appUsersTable.$inferSelect,
): DevelopmentPortal | null {
  if (process.env.NODE_ENV !== "development") return null;
  const portal = (Object.entries(DEVELOPMENT_PORTALS) as Array<
    [DevelopmentPortal, (typeof DEVELOPMENT_PORTALS)[DevelopmentPortal]]
  >).find(([, config]) => config.clerkUserId === user.clerkUserId);
  return portal?.[0] ?? null;
}

async function ensureDevelopmentPortalUser(portal: DevelopmentPortal) {
  const config = DEVELOPMENT_PORTALS[portal];
  const [user] = await db
    .insert(appUsersTable)
    .values({
      clerkUserId: config.clerkUserId,
      email: config.email,
      displayName: config.displayName,
      status: "active",
    })
    .onConflictDoUpdate({
      target: appUsersTable.clerkUserId,
      set: {
        email: config.email,
        displayName: config.displayName,
        status: "active",
        updatedAt: now(),
      },
    })
    .returning();
  return user;
}

export async function ensureAppUser(req: Request) {
  const developmentPortal = getDevelopmentPortalRequestRole(req);
  if (developmentPortal) return ensureDevelopmentPortalUser(developmentPortal);
  const clerkUserId = getAuth(req).userId;
  if (!clerkUserId) return null;

  const [existing] = await db
    .select()
    .from(appUsersTable)
    .where(eq(appUsersTable.clerkUserId, clerkUserId))
    .limit(1);
  if (existing) return existing;

  const clerkUser = await clerkClient.users.getUser(clerkUserId);
  const primaryEmail =
    clerkUser.emailAddresses.find((item) => item.id === clerkUser.primaryEmailAddressId)
      ?.emailAddress ??
    clerkUser.emailAddresses[0]?.emailAddress ??
    "";
  const displayName = [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ");
  const [created] = await db
    .insert(appUsersTable)
    .values({
      clerkUserId,
      email: primaryEmail,
      displayName,
      status: "pending",
    })
    .onConflictDoUpdate({
      target: appUsersTable.clerkUserId,
      set: { email: primaryEmail, displayName, updatedAt: now() },
    })
    .returning();
  return created;
}

/** Email addresses of the signed-in user that the identity provider has verified. */
export async function verifiedEmailsFor(req: Request): Promise<string[]> {
  if (isDevelopmentPortalRequest(req)) return [];
  const clerkUserId = getAuth(req).userId;
  if (!clerkUserId) return [];
  const clerkUser = await clerkClient.users.getUser(clerkUserId);
  return clerkUser.emailAddresses
    .filter((item) => item.verification?.status === "verified")
    .map((item) => item.emailAddress);
}

export async function loadAccessContext(
  user: typeof appUsersTable.$inferSelect,
): Promise<AccessContext> {
  const developmentPortal = getDevelopmentPortalUserRole(user);
  if (developmentPortal) {
    if (developmentPortal === "partner") {
      const [partner] = await db.select({ id: partnersTable.id })
        .from(partnersTable)
        .where(eq(partnersTable.status, "active"))
        .orderBy(asc(partnersTable.createdAt), asc(partnersTable.id))
        .limit(1);
      const [permissionRows, branchRows] = await Promise.all([
        db
          .select({ permissionCode: permissionsTable.permissionCode })
          .from(rolePermissionsTable)
          .innerJoin(rolesTable, eq(rolePermissionsTable.roleId, rolesTable.id))
          .innerJoin(permissionsTable, eq(rolePermissionsTable.permissionId, permissionsTable.id))
          .where(and(
            eq(rolesTable.roleCode, DEVELOPMENT_PORTALS.partner.roleCode),
            eq(rolePermissionsTable.allowed, true),
            eq(permissionsTable.status, "active"),
          )),
        partner
          ? db.select({ id: branchesTable.id })
            .from(locationsTable)
            .innerJoin(branchesTable, eq(locationsTable.legacyBranchId, branchesTable.id))
            .where(eq(locationsTable.partnerId, partner.id))
          : Promise.resolve([]),
      ]);
      const allowedBranchAccessLevels = new Map(
        branchRows.map(({ id }) => [id, "MANAGE"] as const),
      );
      return {
        user,
        roles: [DEVELOPMENT_PORTALS.partner.roleCode],
        permissions: permissionRows.map(({ permissionCode }) => permissionCode),
        scopes: [{
          scopeType: "PARTNER",
          scopeId: partner?.id ?? null,
          accessLevel: "MANAGE",
        }],
        isPlatformAdmin: false,
        allowedBranchIds: [...allowedBranchAccessLevels.keys()],
        allowedBranchAccessLevels,
      };
    }

    if (developmentPortal === "customer" || developmentPortal === "business") {
      return {
        user,
        roles: [DEVELOPMENT_PORTALS[developmentPortal].roleCode],
        permissions: [],
        scopes: [],
        isPlatformAdmin: false,
        allowedBranchIds: [],
        allowedBranchAccessLevels: new Map<number, string>(),
      };
    }

    const [permissionRows, branchRows] = await Promise.all([
      db
        .select({ permissionCode: permissionsTable.permissionCode })
        .from(permissionsTable)
        .where(eq(permissionsTable.status, "active")),
      db.select({ id: branchesTable.id }).from(branchesTable),
    ]);
    const allowedBranchAccessLevels = new Map(
      branchRows.map(({ id }) => [id, "ADMIN"] as const),
    );
    const scopeType = developmentPortal === "super_admin" ? "PLATFORM" : "LOCATION";
    return {
      user,
      roles: [DEVELOPMENT_PORTALS[developmentPortal].roleCode],
      permissions: permissionRows.map(({ permissionCode }) => permissionCode),
      scopes: [{ scopeType, scopeId: null, accessLevel: "ADMIN" }],
      isPlatformAdmin: true,
      allowedBranchIds: [...allowedBranchAccessLevels.keys()],
      allowedBranchAccessLevels,
    };
  }

  const time = now();
  const activeAssignmentFilter = and(
    eq(userRoleAssignmentsTable.userId, user.id),
    eq(userRoleAssignmentsTable.status, "active"),
    lte(userRoleAssignmentsTable.effectiveFrom, time),
    or(isNull(userRoleAssignmentsTable.effectiveTo), gt(userRoleAssignmentsTable.effectiveTo, time)),
    eq(rolesTable.status, "active"),
  );

  const assignmentRows = await db
    .select({ roleCode: rolesTable.roleCode })
    .from(userRoleAssignmentsTable)
    .innerJoin(rolesTable, eq(userRoleAssignmentsTable.roleId, rolesTable.id))
    .where(activeAssignmentFilter);

  const permissionRows = await db
    .select({ permissionCode: permissionsTable.permissionCode })
    .from(userRoleAssignmentsTable)
    .innerJoin(rolesTable, eq(userRoleAssignmentsTable.roleId, rolesTable.id))
    .innerJoin(rolePermissionsTable, eq(rolePermissionsTable.roleId, rolesTable.id))
    .innerJoin(permissionsTable, eq(rolePermissionsTable.permissionId, permissionsTable.id))
    .where(
      and(
        activeAssignmentFilter,
        eq(rolePermissionsTable.allowed, true),
        eq(permissionsTable.status, "active"),
      ),
    );

  const scopeRows = await db
    .select({
      scopeType: userDataScopesTable.scopeType,
      scopeId: userDataScopesTable.scopeId,
      accessLevel: userDataScopesTable.accessLevel,
    })
    .from(userDataScopesTable)
    .where(
      and(
        eq(userDataScopesTable.userId, user.id),
        eq(userDataScopesTable.status, "active"),
        lte(userDataScopesTable.effectiveFrom, time),
        or(isNull(userDataScopesTable.effectiveTo), gt(userDataScopesTable.effectiveTo, time)),
      ),
    );

  const roles = [...new Set(assignmentRows.map((row) => row.roleCode))];
  const permissions = [...new Set(permissionRows.map((row) => row.permissionCode))];
  const scopes = scopeRows as AccessScope[];
  const isPlatformAdmin = roles.includes("platform_super_admin") &&
    scopes.some((scope) => scope.scopeType === "PLATFORM" && scope.accessLevel === "ADMIN");

  const allowedBranchAccessLevels = await resolveAllowedBranchAccess(scopes, isPlatformAdmin);
  return {
    user,
    roles,
    permissions,
    scopes,
    isPlatformAdmin,
    allowedBranchIds: [...allowedBranchAccessLevels.keys()],
    allowedBranchAccessLevels,
  };
}

async function resolveAllowedBranchAccess(scopes: AccessScope[], isPlatformAdmin: boolean) {
  const accessByBranch = new Map<number, string>();
  if (isPlatformAdmin) {
    const rows = await db.select({ id: branchesTable.id }).from(branchesTable);
    rows.forEach(({ id }) => accessByBranch.set(id, "ADMIN"));
    return accessByBranch;
  }

  for (const scope of scopes) {
    if (!scope.scopeId) continue;
    const predicate =
      scope.scopeType === "LOCATION" ? eq(locationsTable.id, scope.scopeId) :
      scope.scopeType === "PARTNER" ? eq(locationsTable.partnerId, scope.scopeId) :
      scope.scopeType === "BRAND" ? eq(locationsTable.brandId, scope.scopeId) :
      scope.scopeType === "ORGANIZATION" ? eq(partnersTable.organizationId, scope.scopeId) :
      null;
    if (!predicate) continue;

    const rows = await db
      .select({ branchId: locationsTable.legacyBranchId })
      .from(locationsTable)
      .leftJoin(partnersTable, eq(locationsTable.partnerId, partnersTable.id))
      .where(and(isNotNull(locationsTable.legacyBranchId), predicate));
    for (const { branchId } of rows) {
      if (branchId === null) continue;
      const current = accessByBranch.get(branchId);
      if ((accessLevelRank[scope.accessLevel] ?? 0) > (accessLevelRank[current ?? ""] ?? 0)) {
        accessByBranch.set(branchId, scope.accessLevel);
      }
    }
  }
  return accessByBranch;
}

export async function getAccessContextForRequest(req: Request) {
  const user = await ensureAppUser(req);
  return user ? loadAccessContext(user) : null;
}

export const requireSignedInUser: RequestHandler = async (req, res, next) => {
  try {
    const user = await ensureAppUser(req);
    if (!user) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    res.locals.appUser = user;
    next();
  } catch (error) {
    next(error);
  }
};

export const requireActivePortalUser: RequestHandler = async (req, res, next) => {
  try {
    const user = res.locals.appUser ?? (await ensureAppUser(req));
    if (!user) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    if (user.status !== "active") {
      res.status(403).json({
        error: "Portal access has not been approved for this account.",
        code: "PORTAL_ACCESS_PENDING",
      });
      return;
    }
    res.locals.appUser = user;
    next();
  } catch (error) {
    next(error);
  }
};

/** The path as Express routes it: no query, %-escapes decoded; a path that cannot be decoded matches nothing. */
function requestPath(req: Request) {
  try {
    return req.originalUrl.split("?")[0]!.split("/").map((part) => decodeURIComponent(part).replaceAll("/", " ")).join("/");
  } catch {
    return "";
  }
}

async function branchIdForRequest(req: Request, domain: "branches" | "operations") {
  const path = requestPath(req);
  if (domain === "branches") {
    const branchMatch = path.match(/\/branches\/(\d+)(?:\/|$)/i);
    if (branchMatch) return Number(branchMatch[1]);
  } else {
    const visitMatch = path.match(/\/operations\/visits\/(\d+)/i);
    if (visitMatch) {
      const [visit] = await db
        .select({ branchId: washVisitsTable.branchId })
        .from(washVisitsTable)
        .where(eq(washVisitsTable.id, Number(visitMatch[1])))
        .limit(1);
      return visit?.branchId ?? -1;
    }

    const serviceMatch = path.match(/\/operations\/services\/(\d+)/i);
    if (serviceMatch) {
      const [service] = await db
        .select({ branchId: washServicesTable.branchId })
        .from(washServicesTable)
        .where(eq(washServicesTable.id, Number(serviceMatch[1])))
        .limit(1);
      return service?.branchId ?? -1;
    }
  }

  // Handlers read either place, so both must name the same branch: checking one and acting on the other would skip the scope.
  const named = [req.query.branchId, (req.body as Record<string, unknown> | undefined)?.branchId]
    .filter((value) => value !== undefined && value !== null && value !== "");
  if (named.length) {
    const ids = new Set(named.map(Number));
    const [id] = ids;
    return ids.size === 1 && Number.isSafeInteger(id) && id! > 0 ? id : -1;
  }

  return undefined;
}

export function requirePermission(
  permissionCode: string,
  options: {
    platformOnly?: boolean;
    branchDomain?: "branches" | "operations";
    requireBranch?: boolean;
  } = {},
): RequestHandler {
  return async (req, res, next) => {
    try {
      const user = res.locals.appUser ?? (await ensureAppUser(req));
      if (!user) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }
      if (user.status !== "active") {
        res.status(403).json({ error: "Portal access has not been approved.", code: "PORTAL_ACCESS_PENDING" });
        return;
      }

      const context = await loadAccessContext(user);
      if (!context.permissions.includes(permissionCode)) {
        res.status(403).json({ error: "Permission denied.", code: "PERMISSION_DENIED" });
        return;
      }
      if (options.platformOnly && !context.isPlatformAdmin) {
        res.status(403).json({ error: "This action requires platform access.", code: "SCOPE_DENIED" });
        return;
      }
      if (options.branchDomain) {
        const branchId = await branchIdForRequest(req, options.branchDomain);
        if (branchId === undefined) {
          if (!hasPermissionInScope(context, permissionCode)) {
            res.status(403).json({ error: "Permission denied.", code: "PERMISSION_DENIED" });
            return;
          }
          if (options.requireBranch && !context.isPlatformAdmin) {
            res.status(403).json({ error: "Select an assigned location.", code: "SCOPE_REQUIRED" });
            return;
          }
        } else if (!hasBranchAccess(context, branchId)) {
          res.status(404).json({ error: "Resource not found.", code: "RESOURCE_NOT_FOUND" });
          return;
        } else if (!hasBranchPermission(context, branchId, permissionCode)) {
          res.status(403).json({ error: "Permission denied for this location.", code: "PERMISSION_DENIED" });
          return;
        }
      } else if (!hasPermissionInScope(context, permissionCode)) {
        res.status(403).json({ error: "Permission denied.", code: "PERMISSION_DENIED" });
        return;
      }
      res.locals.appUser = user;
      res.locals.accessContext = context;
      next();
    } catch (error) {
      next(error);
    }
  };
}

export async function canAccessBranch(userId: string, branchId: number) {
  const [user] = await db.select().from(appUsersTable).where(eq(appUsersTable.id, userId)).limit(1);
  if (!user || user.status !== "active") return false;
  const context = await loadAccessContext(user);
  return hasBranchAccess(context, branchId);
}
