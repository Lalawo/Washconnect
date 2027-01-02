import { Router, type IRouter, type Response } from "express";
import { and, asc, desc, eq, gt, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import {
  appUsersTable,
  auditLogsTable,
  brandsTable,
  db,
  locationsTable,
  organizationsTable,
  partnersTable,
  permissionsTable,
  rolePermissionsTable,
  rolesTable,
  userDataScopesTable,
  userInvitationsTable,
  userRoleAssignmentsTable,
} from "@workspace/db";
import {
  AssignUserRoleBody,
  AssignUserRoleParams,
  CreateAccessInvitationBody,
  GetMeResponse,
  GetRolePermissionMatrixResponse,
  ListAccessInvitationsResponse,
  ListAccessInvitationsResponseItem,
  ListAccessRolesResponse,
  ListAccessUsersResponse,
  ListTenancyStaffQueryParams,
  ListTenancyStaffResponse,
  RevokeAccessInvitationParams,
  RevokeUserRoleParams,
  RevokeUserRoleResponse,
  RevokeUserScopeParams,
  UpdateAccessUserStatusBody,
  UpdateAccessUserStatusParams,
  UpdateRolePermissionsBody,
  UpdateRolePermissionsParams,
} from "@workspace/api-zod";
import { loadAccessContext, requirePermission, type AccessContext } from "../lib/access-control";
import {
  countPlatformAdmins,
  grantAccess,
  lockPlatformAdmins,
  PLATFORM_ADMIN_ROLE,
  scopeName,
  type Tx,
} from "../lib/accessGrants";
import { getSystemSetting } from "../lib/systemSettings";
import { builtInRoles, contextResponse } from "./auth";
import { visibleLocations } from "./tenancy";

const router: IRouter = Router();
const manageAccess = requirePermission("access.manage", { platformOnly: true });

/** Actions only the platform performs; no other role may be given them. */
const platformOnlyPermissions = new Set(["access.manage", "franchise.write"]);

/** Stops the transaction and answers the request with this status and message. */
class Refusal extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) {
    super(message);
  }
}

function refuse(res: Response, error: unknown) {
  if (!(error instanceof Refusal)) return false;
  res.status(error.status).json({ error: error.message, ...(error.code ? { code: error.code } : {}) });
  return true;
}

function contextOf(res: Response) {
  return res.locals.accessContext as AccessContext;
}

type ScopeRow = { id: string; userId: string; scopeType: string; scopeId: string | null; accessLevel: string };

async function activeScopes(userIds: string[]): Promise<ScopeRow[]> {
  if (!userIds.length) return [];
  const now = new Date();
  return db.select({
    id: userDataScopesTable.id,
    userId: userDataScopesTable.userId,
    scopeType: userDataScopesTable.scopeType,
    scopeId: userDataScopesTable.scopeId,
    accessLevel: userDataScopesTable.accessLevel,
  }).from(userDataScopesTable).where(and(
    inArray(userDataScopesTable.userId, userIds),
    eq(userDataScopesTable.status, "active"),
    lte(userDataScopesTable.effectiveFrom, now),
    or(isNull(userDataScopesTable.effectiveTo), gt(userDataScopesTable.effectiveTo, now)),
  ));
}

async function activeRoles(userIds: string[]) {
  if (!userIds.length) return [];
  const now = new Date();
  return db.selectDistinct({
    userId: userRoleAssignmentsTable.userId,
    code: rolesTable.roleCode,
    name: rolesTable.roleName,
    scopeType: rolesTable.scopeType,
  }).from(userRoleAssignmentsTable)
    .innerJoin(rolesTable, eq(rolesTable.id, userRoleAssignmentsTable.roleId))
    .where(and(
      inArray(userRoleAssignmentsTable.userId, userIds),
      eq(userRoleAssignmentsTable.status, "active"),
      eq(rolesTable.status, "active"),
      lte(userRoleAssignmentsTable.effectiveFrom, now),
      or(isNull(userRoleAssignmentsTable.effectiveTo), gt(userRoleAssignmentsTable.effectiveTo, now)),
    ));
}

/** Names of the records that scopes point at, keyed by "TYPE:id". */
async function scopeNames(scopes: Array<{ scopeType: string; scopeId: string | null }>) {
  const ids = (type: string) => [...new Set(scopes.flatMap((scope) => (scope.scopeType === type && scope.scopeId ? [scope.scopeId] : [])))];
  const [organizations, partners, brands, locations] = [ids("ORGANIZATION"), ids("PARTNER"), ids("BRAND"), ids("LOCATION")];
  const rows = (await Promise.all([
    organizations.length ? db.select({ type: sql<string>`'ORGANIZATION'`, id: organizationsTable.id, name: organizationsTable.organizationName }).from(organizationsTable).where(inArray(organizationsTable.id, organizations)) : [],
    partners.length ? db.select({ type: sql<string>`'PARTNER'`, id: partnersTable.id, name: partnersTable.partnerName }).from(partnersTable).where(inArray(partnersTable.id, partners)) : [],
    brands.length ? db.select({ type: sql<string>`'BRAND'`, id: brandsTable.id, name: brandsTable.brandName }).from(brandsTable).where(inArray(brandsTable.id, brands)) : [],
    locations.length ? db.select({ type: sql<string>`'LOCATION'`, id: locationsTable.id, name: locationsTable.locationName }).from(locationsTable).where(inArray(locationsTable.id, locations)) : [],
  ])).flat();
  const names = new Map(rows.map((row) => [`${row.type}:${row.id}`, row.name]));
  return (scope: { scopeType: string; scopeId: string | null }) =>
    scope.scopeType === "PLATFORM" ? "Toàn nền tảng" : names.get(`${scope.scopeType}:${scope.scopeId}`) ?? null;
}

async function accessUsers(users: Array<typeof appUsersTable.$inferSelect>) {
  const ids = users.map((user) => user.id);
  const [roles, scopes] = await Promise.all([activeRoles(ids), activeScopes(ids)]);
  const nameOf = await scopeNames(scopes);
  return users.map((user) => ({
    id: user.id,
    email: user.email,
    name: user.displayName || user.email,
    status: user.status,
    roles: roles.filter((role) => role.userId === user.id).map((role) => role.code),
    scopes: scopes.filter((scope) => scope.userId === user.id).map((scope) => ({
      id: scope.id,
      scopeType: scope.scopeType,
      scopeId: scope.scopeId,
      scopeName: nameOf(scope),
      accessLevel: scope.accessLevel,
    })),
  }));
}

async function accessUser(userId: string) {
  const [user] = await db.select().from(appUsersTable).where(eq(appUsersTable.id, userId)).limit(1);
  return RevokeUserRoleResponse.parse((await accessUsers(user ? [user] : []))[0]);
}

async function recordAccessAudit(
  tx: Tx,
  context: AccessContext,
  action: string,
  entityType: string,
  entityId: string,
  afterData: Record<string, unknown>,
  beforeData: Record<string, unknown> | null = null,
) {
  await tx.insert(auditLogsTable).values({
    userId: context.user.id,
    portalType: "super_admin",
    action,
    module: "access",
    entityType,
    entityId,
    beforeData,
    afterData,
  });
}

/**
 * Runs a change that may take access away. The platform must always keep one administrator, so the count is checked
 * after the change and the transaction is undone when nobody would be left.
 */
async function withAdministratorLeft<T>(change: (tx: Tx) => Promise<T>) {
  return db.transaction(async (tx) => {
    await lockPlatformAdmins(tx);
    const before = await countPlatformAdmins(tx);
    const result = await change(tx);
    if (before > 0 && await countPlatformAdmins(tx) === 0) {
      throw new Refusal(409, "Không thể thực hiện: hệ thống phải còn ít nhất một quản trị viên nền tảng.", "LAST_PLATFORM_ADMIN");
    }
    return result;
  });
}

async function requireUser(tx: Tx, userId: string) {
  const [user] = await tx.select().from(appUsersTable).where(eq(appUsersTable.id, userId)).for("update");
  if (!user) throw new Refusal(404, "Không tìm thấy người dùng.");
  return user;
}

async function checkedRole(roleCode: string, scopeType: string, scopeId: string | null) {
  const [role] = await db.select().from(rolesTable)
    .where(and(eq(rolesTable.roleCode, roleCode), eq(rolesTable.status, "active"))).limit(1);
  if (!role) throw new Refusal(404, "Không tìm thấy vai trò.");
  if (role.scopeType !== scopeType) throw new Refusal(400, "Vai trò không dùng được với loại phạm vi đã chọn.");
  if (scopeType === "PLATFORM" ? scopeId !== null : scopeId === null) {
    throw new Refusal(400, scopeType === "PLATFORM" ? "Vai trò toàn nền tảng không cần chọn đối tượng." : "Cần chọn đối tượng phạm vi cho vai trò này.");
  }
  if (!await scopeName(db, scopeType, scopeId)) throw new Refusal(404, "Không tìm thấy đối tượng phạm vi đã chọn.");
  return role;
}

router.get("/v1/access/users", manageAccess, async (_req, res, next): Promise<void> => {
  try {
    const users = await db.select().from(appUsersTable).orderBy(asc(appUsersTable.displayName), asc(appUsersTable.email));
    res.json(ListAccessUsersResponse.parse(await accessUsers(users)));
  } catch (error) { next(error); }
});

router.get("/v1/access/roles", manageAccess, (_req, res) => {
  res.json(ListAccessRolesResponse.parse(builtInRoles.map((role) => ({
    code: role.roleCode,
    name: role.roleName,
    portalType: role.portalType,
    scopeType: role.scopeType,
  }))));
});

router.post("/v1/access/users/:userId/roles", manageAccess, async (req, res, next): Promise<void> => {
  try {
    const params = AssignUserRoleParams.safeParse(req.params);
    const body = AssignUserRoleBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: params.success ? body.error?.message : params.error.message });
      return;
    }
    const { roleCode, scopeType, accessLevel } = body.data;
    const scopeId = body.data.scopeId ?? null;
    const role = await checkedRole(roleCode, scopeType, scopeId);
    const context = contextOf(res);
    // Granting can also lower an access level, so the last-administrator rule applies here too.
    await withAdministratorLeft(async (tx) => {
      const user = await requireUser(tx, params.data.userId);
      await grantAccess(tx, { userId: user.id, roleId: role.id, scopeType, scopeId, accessLevel, grantedBy: context.user.id });
      // A first role opens a new account. A locked account stays locked until someone unlocks it on purpose.
      if (user.status === "pending") {
        await tx.update(appUsersTable).set({ status: "active", updatedAt: new Date() }).where(eq(appUsersTable.id, user.id));
      }
      await recordAccessAudit(tx, context, "role_assigned", "app_user", user.id, { roleCode, scopeType, scopeId, accessLevel });
    });
    const [updated] = await db.select().from(appUsersTable).where(eq(appUsersTable.id, params.data.userId)).limit(1);
    res.status(201).json(GetMeResponse.parse(contextResponse(await loadAccessContext(updated!))));
  } catch (error) { if (!refuse(res, error)) next(error); }
});

router.delete("/v1/access/users/:userId/roles/:roleCode", manageAccess, async (req, res, next): Promise<void> => {
  try {
    const params = RevokeUserRoleParams.safeParse(req.params);
    if (!params.success) { res.status(400).json({ error: params.error.message }); return; }
    const { userId, roleCode } = params.data;
    const context = contextOf(res);
    await withAdministratorLeft(async (tx) => {
      await requireUser(tx, userId);
      const now = new Date();
      const assignments = await tx.select({
        id: userRoleAssignmentsTable.id, code: rolesTable.roleCode, scopeType: rolesTable.scopeType,
      }).from(userRoleAssignmentsTable)
        .innerJoin(rolesTable, eq(rolesTable.id, userRoleAssignmentsTable.roleId))
        .where(and(eq(userRoleAssignmentsTable.userId, userId), eq(userRoleAssignmentsTable.status, "active")));
      const ending = assignments.filter((item) => item.code === roleCode);
      if (!ending.length) throw new Refusal(404, "Người dùng không có vai trò này.");
      await tx.update(userRoleAssignmentsTable).set({ status: "revoked", effectiveTo: now })
        .where(inArray(userRoleAssignmentsTable.id, ending.map((item) => item.id)));
      // Scopes belong to the user, not to the role: keep them while another role of the same kind still needs them.
      const scopeType = ending[0]!.scopeType;
      const stillNeeded = assignments.some((item) => item.code !== roleCode && item.scopeType === scopeType);
      const endedScopes = stillNeeded ? [] : await tx.update(userDataScopesTable)
        .set({ status: "revoked", effectiveTo: now })
        .where(and(
          eq(userDataScopesTable.userId, userId),
          eq(userDataScopesTable.scopeType, scopeType),
          eq(userDataScopesTable.status, "active"),
        )).returning({ scopeType: userDataScopesTable.scopeType, scopeId: userDataScopesTable.scopeId, accessLevel: userDataScopesTable.accessLevel });
      await recordAccessAudit(tx, context, "role_revoked", "app_user", userId, { roleCode, status: "revoked" }, { roleCode, endedScopes });
    });
    res.json(await accessUser(userId));
  } catch (error) { if (!refuse(res, error)) next(error); }
});

router.delete("/v1/access/users/:userId/scopes/:scopeId", manageAccess, async (req, res, next): Promise<void> => {
  try {
    const params = RevokeUserScopeParams.safeParse(req.params);
    if (!params.success) { res.status(400).json({ error: params.error.message }); return; }
    const { userId, scopeId } = params.data;
    await withAdministratorLeft(async (tx) => {
      await requireUser(tx, userId);
      const [ended] = await tx.update(userDataScopesTable).set({ status: "revoked", effectiveTo: new Date() })
        .where(and(eq(userDataScopesTable.id, scopeId), eq(userDataScopesTable.userId, userId), eq(userDataScopesTable.status, "active")))
        .returning();
      if (!ended) throw new Refusal(404, "Không tìm thấy phạm vi đang dùng của người dùng.");
      await recordAccessAudit(tx, contextOf(res), "scope_revoked", "app_user", userId, { status: "revoked" }, {
        scopeType: ended.scopeType, scopeId: ended.scopeId, accessLevel: ended.accessLevel,
      });
    });
    res.json(await accessUser(userId));
  } catch (error) { if (!refuse(res, error)) next(error); }
});

router.patch("/v1/access/users/:userId/status", manageAccess, async (req, res, next): Promise<void> => {
  try {
    const params = UpdateAccessUserStatusParams.safeParse(req.params);
    const body = UpdateAccessUserStatusBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: params.success ? body.error?.message : params.error.message });
      return;
    }
    const reason = body.data.reason.trim();
    if (reason.length < 3) { res.status(400).json({ error: "Cần nhập lý do, ít nhất 3 ký tự." }); return; }
    const context = contextOf(res);
    if (params.data.userId === context.user.id && body.data.status === "suspended") {
      res.status(409).json({ error: "Bạn không thể tự khóa tài khoản của mình." });
      return;
    }
    await withAdministratorLeft(async (tx) => {
      const user = await requireUser(tx, params.data.userId);
      if (user.status === body.data.status) return;
      await tx.update(appUsersTable).set({ status: body.data.status, updatedAt: new Date() }).where(eq(appUsersTable.id, user.id));
      await recordAccessAudit(tx, context, body.data.status === "suspended" ? "user_locked" : "user_unlocked", "app_user", user.id,
        { status: body.data.status, reason }, { status: user.status });
    });
    res.json(await accessUser(params.data.userId));
  } catch (error) { if (!refuse(res, error)) next(error); }
});

async function invitationViews(id?: string) {
  const rows = await db.select({
    invitation: userInvitationsTable,
    roleCode: rolesTable.roleCode,
    roleName: rolesTable.roleName,
    invitedByName: appUsersTable.displayName,
  }).from(userInvitationsTable)
    .innerJoin(rolesTable, eq(rolesTable.id, userInvitationsTable.roleId))
    .leftJoin(appUsersTable, eq(appUsersTable.id, userInvitationsTable.invitedBy))
    .where(id ? eq(userInvitationsTable.id, id) : undefined)
    .orderBy(desc(userInvitationsTable.createdAt), desc(userInvitationsTable.id))
    .limit(200);
  const nameOf = await scopeNames(rows.map((row) => row.invitation));
  return rows.map(({ invitation, roleCode, roleName, invitedByName }) => ({
    id: invitation.id,
    email: invitation.email,
    roleCode,
    roleName,
    scopeType: invitation.scopeType,
    scopeId: invitation.scopeId,
    scopeName: nameOf(invitation),
    accessLevel: invitation.accessLevel,
    status: invitation.status === "pending" && invitation.expiresAt <= new Date() ? "expired" : invitation.status,
    expiresAt: invitation.expiresAt,
    createdAt: invitation.createdAt,
    invitedByName: invitedByName?.trim() || null,
    acceptedAt: invitation.acceptedAt,
  }));
}

router.get("/v1/access/invitations", manageAccess, async (_req, res, next): Promise<void> => {
  try {
    res.json(ListAccessInvitationsResponse.parse(await invitationViews()));
  } catch (error) { next(error); }
});

router.post("/v1/access/invitations", manageAccess, async (req, res, next): Promise<void> => {
  try {
    const body = CreateAccessInvitationBody.safeParse({ ...req.body, email: typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : req.body?.email });
    if (!body.success) { res.status(400).json({ error: "Thông tin lời mời không hợp lệ. Kiểm tra email, vai trò và phạm vi." }); return; }
    const { email, roleCode, scopeType, accessLevel } = body.data;
    const scopeId = body.data.scopeId ?? null;
    const role = await checkedRole(roleCode, scopeType, scopeId);
    const context = contextOf(res);
    const id = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`invitation:${email}`}))`);
      const [account] = await tx.select({ id: appUsersTable.id }).from(appUsersTable)
        .where(eq(sql`lower(${appUsersTable.email})`, email)).limit(1);
      if (account) throw new Refusal(409, "Email này đã có tài khoản. Hãy gán vai trò trực tiếp cho người dùng đó.", "ACCOUNT_EXISTS");
      const [same] = await tx.select({ id: userInvitationsTable.id }).from(userInvitationsTable).where(and(
        eq(userInvitationsTable.email, email),
        eq(userInvitationsTable.roleId, role.id),
        scopeId ? eq(userInvitationsTable.scopeId, scopeId) : isNull(userInvitationsTable.scopeId),
        eq(userInvitationsTable.status, "pending"),
        gt(userInvitationsTable.expiresAt, new Date()),
      )).limit(1);
      if (same) throw new Refusal(409, "Đã có lời mời đang chờ với cùng vai trò và phạm vi.", "INVITATION_EXISTS");
      const days = await getSystemSetting(tx, "access.invitation_valid_days");
      const [created] = await tx.insert(userInvitationsTable).values({
        email, roleId: role.id, scopeType, scopeId, accessLevel,
        expiresAt: new Date(Date.now() + days * 86_400_000),
        invitedBy: context.user.id,
      }).returning({ id: userInvitationsTable.id });
      await recordAccessAudit(tx, context, "user_invited", "user_invitation", created!.id, { email, roleCode, scopeType, scopeId, accessLevel });
      return created!.id;
    });
    res.status(201).json(ListAccessInvitationsResponseItem.parse((await invitationViews(id))[0]));
  } catch (error) { if (!refuse(res, error)) next(error); }
});

router.post("/v1/access/invitations/:id/revoke", manageAccess, async (req, res, next): Promise<void> => {
  try {
    const params = RevokeAccessInvitationParams.safeParse(req.params);
    if (!params.success) { res.status(400).json({ error: params.error.message }); return; }
    const context = contextOf(res);
    await db.transaction(async (tx) => {
      const [revoked] = await tx.update(userInvitationsTable)
        .set({ status: "revoked", revokedBy: context.user.id, revokedAt: new Date() })
        .where(and(eq(userInvitationsTable.id, params.data.id), eq(userInvitationsTable.status, "pending")))
        .returning({ id: userInvitationsTable.id });
      if (!revoked) throw new Refusal(409, "Lời mời không còn ở trạng thái chờ.");
      await recordAccessAudit(tx, context, "invitation_revoked", "user_invitation", revoked.id, { status: "revoked" }, { status: "pending" });
    });
    res.json(ListAccessInvitationsResponseItem.parse((await invitationViews(params.data.id))[0]));
  } catch (error) { if (!refuse(res, error)) next(error); }
});

async function rolePermissionMatrix() {
  const now = new Date();
  const [roles, permissions, links, holders] = await Promise.all([
    db.select().from(rolesTable).where(eq(rolesTable.status, "active")),
    db.select().from(permissionsTable).where(eq(permissionsTable.status, "active")).orderBy(asc(permissionsTable.module), asc(permissionsTable.permissionCode)),
    db.select({ roleId: rolePermissionsTable.roleId, code: permissionsTable.permissionCode }).from(rolePermissionsTable)
      .innerJoin(permissionsTable, eq(permissionsTable.id, rolePermissionsTable.permissionId))
      .where(and(eq(rolePermissionsTable.allowed, true), eq(permissionsTable.status, "active"))),
    db.select({ roleId: userRoleAssignmentsTable.roleId, count: sql<number>`count(distinct ${userRoleAssignmentsTable.userId})::int` })
      .from(userRoleAssignmentsTable)
      .where(and(
        eq(userRoleAssignmentsTable.status, "active"),
        or(isNull(userRoleAssignmentsTable.effectiveTo), gt(userRoleAssignmentsTable.effectiveTo, now)),
      )).groupBy(userRoleAssignmentsTable.roleId),
  ]);
  const order = builtInRoles.map((role) => role.roleCode as string);
  const position = (code: string) => (order.includes(code) ? order.indexOf(code) : order.length);
  return GetRolePermissionMatrixResponse.parse({
    roles: [...roles].sort((a, b) => position(a.roleCode) - position(b.roleCode)).map((role) => ({
      code: role.roleCode,
      name: role.roleName,
      portalType: role.portalType,
      scopeType: role.scopeType,
      editable: role.roleCode !== PLATFORM_ADMIN_ROLE,
      userCount: holders.find((item) => item.roleId === role.id)?.count ?? 0,
      permissions: links.filter((link) => link.roleId === role.id).map((link) => link.code).sort(),
    })),
    permissions: permissions.map((permission) => ({
      code: permission.permissionCode,
      module: permission.module,
      action: permission.action,
      description: permission.description,
      platformOnly: platformOnlyPermissions.has(permission.permissionCode),
    })),
  });
}

router.get("/v1/access/role-permissions", manageAccess, async (_req, res, next): Promise<void> => {
  try {
    res.json(await rolePermissionMatrix());
  } catch (error) { next(error); }
});

router.put("/v1/access/roles/:roleCode/permissions", manageAccess, async (req, res, next): Promise<void> => {
  try {
    const params = UpdateRolePermissionsParams.safeParse(req.params);
    const body = UpdateRolePermissionsBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: params.success ? body.error?.message : params.error.message });
      return;
    }
    const wanted = new Set(body.data.permissions);
    await db.transaction(async (tx) => {
      const [role] = await tx.select().from(rolesTable).where(eq(rolesTable.roleCode, params.data.roleCode)).for("update");
      if (!role) throw new Refusal(404, "Không tìm thấy vai trò.");
      if (role.roleCode === PLATFORM_ADMIN_ROLE) throw new Refusal(409, "Vai trò quản trị nền tảng luôn có đủ quyền và không sửa được.");
      const permissions = await tx.select().from(permissionsTable).where(eq(permissionsTable.status, "active"));
      const known = new Map(permissions.map((permission) => [permission.permissionCode, permission.id]));
      const unknown = [...wanted].filter((code) => !known.has(code));
      if (unknown.length) throw new Refusal(400, `Quyền không tồn tại: ${unknown.join(", ")}.`);
      const reserved = [...wanted].filter((code) => platformOnlyPermissions.has(code));
      if (reserved.length) throw new Refusal(400, `Quyền chỉ dành cho quản trị nền tảng: ${reserved.join(", ")}.`);
      if (!wanted.has("portal.access")) throw new Refusal(400, "Mọi vai trò đều cần quyền mở cổng (portal.access).");
      const links = await tx.select().from(rolePermissionsTable).where(eq(rolePermissionsTable.roleId, role.id));
      const codeById = new Map(permissions.map((permission) => [permission.id, permission.permissionCode]));
      const before = links.filter((link) => link.allowed).flatMap((link) => codeById.get(link.permissionId) ?? []).sort();
      const after = [...wanted].sort();
      if (JSON.stringify(before) === JSON.stringify(after)) return;
      // A permission taken away is stored as "not allowed" instead of deleted, because start-up adds missing default links.
      for (const [code, permissionId] of known) {
        const allowed = wanted.has(code);
        if (!allowed && !links.some((link) => link.permissionId === permissionId)) continue;
        await tx.insert(rolePermissionsTable).values({ roleId: role.id, permissionId, allowed })
          .onConflictDoUpdate({ target: [rolePermissionsTable.roleId, rolePermissionsTable.permissionId], set: { allowed } });
      }
      await recordAccessAudit(tx, contextOf(res), "role_permissions_updated", "role", role.roleCode, {
        added: after.filter((code) => !before.includes(code)),
        removed: before.filter((code) => !after.includes(code)),
        permissions: after,
      }, { permissions: before });
    });
    res.json(await rolePermissionMatrix());
  } catch (error) { if (!refuse(res, error)) next(error); }
});

/**
 * People with access inside the caller's own scopes. Only the scopes and roles that fall inside are shown, so a partner
 * does not learn that the same person also works for someone else.
 */
router.get("/v1/tenancy/staff", requirePermission("staff.read"), async (req, res, next): Promise<void> => {
  try {
    const query = ListTenancyStaffQueryParams.safeParse(req.query);
    if (!query.success) { res.status(400).json({ error: query.error.message }); return; }
    const context = contextOf(res);
    const scopeIds = (type: string) => context.scopes.flatMap((scope) => (scope.scopeType === type && scope.scopeId ? [scope.scopeId] : []));
    const organizationIds = scopeIds("ORGANIZATION");
    const partnerIds = new Set(scopeIds("PARTNER"));
    if (organizationIds.length) {
      const rows = await db.select({ id: partnersTable.id }).from(partnersTable).where(inArray(partnersTable.organizationId, organizationIds));
      rows.forEach((row) => partnerIds.add(row.id));
    }
    const locationIds = (await visibleLocations(context)).map((location) => location.id);
    if (query.data.locationId && !locationIds.includes(query.data.locationId)) {
      res.status(404).json({ error: "Không tìm thấy trạm trong phạm vi của bạn.", code: "RESOURCE_NOT_FOUND" });
      return;
    }
    const inside = (type: string, ids: string[]) =>
      ids.length ? [and(eq(userDataScopesTable.scopeType, type), inArray(userDataScopesTable.scopeId, ids))] : [];
    const visible = query.data.locationId
      ? inside("LOCATION", [query.data.locationId])
      : context.isPlatformAdmin
        ? [ne(userDataScopesTable.scopeType, "PLATFORM")]
        : [
          ...inside("ORGANIZATION", organizationIds),
          ...inside("PARTNER", [...partnerIds]),
          ...inside("BRAND", scopeIds("BRAND")),
          ...inside("LOCATION", locationIds),
        ];
    if (!visible.length) { res.json([]); return; }
    const now = new Date();
    const scopes = await db.select({
      id: userDataScopesTable.id,
      userId: userDataScopesTable.userId,
      scopeType: userDataScopesTable.scopeType,
      scopeId: userDataScopesTable.scopeId,
      accessLevel: userDataScopesTable.accessLevel,
    }).from(userDataScopesTable).where(and(
      or(...visible),
      eq(userDataScopesTable.status, "active"),
      lte(userDataScopesTable.effectiveFrom, now),
      or(isNull(userDataScopesTable.effectiveTo), gt(userDataScopesTable.effectiveTo, now)),
    ));
    const userIds = [...new Set(scopes.map((scope) => scope.userId))];
    if (!userIds.length) { res.json([]); return; }
    const [users, roles, nameOf] = await Promise.all([
      db.select().from(appUsersTable).where(inArray(appUsersTable.id, userIds)).orderBy(asc(appUsersTable.displayName), asc(appUsersTable.email)),
      activeRoles(userIds),
      scopeNames(scopes),
    ]);
    const words = query.data.q?.trim().toLowerCase();
    const staff = users.map((user) => {
      const own = scopes.filter((scope) => scope.userId === user.id);
      const types = new Set(own.map((scope) => scope.scopeType));
      return {
        userId: user.id,
        name: user.displayName || user.email,
        email: user.email,
        status: user.status,
        roles: roles.filter((role) => role.userId === user.id && types.has(role.scopeType)).map(({ code, name }) => ({ code, name })),
        scopes: own.map(({ userId: _userId, ...scope }) => ({ ...scope, scopeName: nameOf(scope) })),
      };
    }).filter((member) => member.roles.length &&
      (!words || `${member.name} ${member.email} ${member.scopes.map((scope) => scope.scopeName).join(" ")}`.toLowerCase().includes(words)));
    res.json(ListTenancyStaffResponse.parse(staff));
  } catch (error) { next(error); }
});

export default router;
