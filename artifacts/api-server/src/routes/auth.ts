import { Router, type IRouter } from "express";
import {
  and,
  eq,
  isNull,
  sql,
} from "drizzle-orm";
import {
  appUsersTable,
  auditLogsTable,
  db,
  permissionsTable,
  rolesTable,
  rolePermissionsTable,
  userDataScopesTable,
  userRoleAssignmentsTable,
} from "@workspace/db";
import {
  AssignUserRoleBody,
  AssignUserRoleParams,
  BootstrapPlatformAdminResponse,
  GetMeResponse,
  ListAccessRolesResponse,
  ListAccessUsersResponse,
} from "@workspace/api-zod";
import {
  ensureAppUser,
  getAccessContextForRequest,
  loadAccessContext,
  requirePermission,
} from "../lib/access-control";

const router: IRouter = Router();

const builtInRoles = [
  { roleCode: "platform_super_admin", roleName: "Super Admin", portalType: "super_admin", scopeType: "PLATFORM" },
  { roleCode: "organization_admin", roleName: "Organization Admin", portalType: "partner", scopeType: "ORGANIZATION" },
  { roleCode: "partner_admin", roleName: "Partner Admin", portalType: "partner", scopeType: "PARTNER" },
  { roleCode: "partner_manager", roleName: "Partner Manager", portalType: "partner", scopeType: "PARTNER" },
  { roleCode: "brand_manager", roleName: "Brand Manager", portalType: "partner", scopeType: "BRAND" },
  { roleCode: "location_manager", roleName: "Location Manager", portalType: "staff", scopeType: "LOCATION" },
  { roleCode: "receptionist", roleName: "Receptionist", portalType: "staff", scopeType: "LOCATION" },
  { roleCode: "technician", roleName: "Technician", portalType: "staff", scopeType: "LOCATION" },
  { roleCode: "cashier", roleName: "Cashier", portalType: "staff", scopeType: "LOCATION" },
] as const;

const permissionSeeds = [
  ["portal.access", "portal", "access", "Open an assigned portal"],
  ["tenancy.read", "tenancy", "read", "View assigned organizations, partners, and locations"],
  ["tenancy.write", "tenancy", "write", "Manage organizations, partners, and locations"],
  ["access.manage", "access", "manage", "Assign user roles and scopes"],
  ["branches.read", "branches", "read", "View assigned locations"],
  ["operations.read", "operations", "read", "View wash visits and orders"],
  ["operations.write", "operations", "write", "Update wash visits and orders"],
  ["operations.exit_override", "operations", "exit_override", "Override visit exit blockers with a recorded reason"],
  ["cash.manage", "operations", "cash", "Open and close cashier shifts, record payments, cash adjustments and day close at a station"],
  ["incidents.read", "incidents", "read", "View incidents in assigned scopes"],
  ["incidents.write", "incidents", "write", "Create incidents and add comments in assigned scopes"],
  ["incidents.manage", "incidents", "manage", "Assign, reprioritize, transition, and resolve incidents"],
  ["devices.read", "devices", "read", "View assigned devices"],
  ["devices.manage", "devices", "manage", "Manage assigned device records and maintenance"],
  ["customers.read", "customers", "read", "View customer records"],
  ["customers.write", "customers", "write", "Create and adjust customer records and benefits"],
  ["customers.export", "customers", "export", "Export customer personal data"],
  ["vehicles.read", "vehicles", "read", "View vehicle records"],
  ["vehicles.write", "vehicles", "write", "Create and update vehicle records"],
  ["staff.read", "staff", "read", "View staff records"],
  ["reports.read", "reports", "read", "View operational reports"],
  ["payment_config.read", "payment_config", "read", "View payment method configuration in assigned scopes"],
  ["payment_config.write", "payment_config", "write", "Configure granted payment methods at assigned locations"],
  ["franchise.read", "franchise", "read", "View franchise information in assigned partner scopes"],
  ["franchise.write", "franchise", "write", "Manage franchise applications, contracts, and territory rights platform-wide"],
  ["technician.read", "technician", "read", "View technician work"],
] as const;

const permissionsByRole: Record<string, string[]> = {
  platform_super_admin: permissionSeeds.map(([code]) => code),
  partner_admin: [
    "portal.access", "tenancy.read", "tenancy.write", "operations.read", "operations.write",
    "branches.read", "devices.read", "devices.manage", "reports.read",
    "incidents.read", "incidents.write", "incidents.manage", "payment_config.read", "payment_config.write",
    "franchise.read",
  ],
  partner_manager: [
    "portal.access", "tenancy.read", "tenancy.write", "operations.read", "operations.write",
    "branches.read", "devices.read", "devices.manage", "reports.read",
    "incidents.read", "incidents.write", "incidents.manage", "payment_config.read", "payment_config.write",
    "franchise.read",
  ],
  organization_admin: [
    "portal.access", "tenancy.read", "tenancy.write", "operations.read", "operations.write",
    "branches.read", "devices.read", "devices.manage", "reports.read",
    "incidents.read", "incidents.write", "incidents.manage", "payment_config.read", "payment_config.write",
    "franchise.read",
  ],
  brand_manager: [
    "portal.access", "tenancy.read", "tenancy.write", "operations.read", "operations.write",
    "branches.read", "devices.read", "devices.manage", "reports.read",
    "incidents.read", "incidents.write", "incidents.manage", "payment_config.read", "payment_config.write",
    "franchise.read",
  ],
  location_manager: [
    "portal.access", "operations.read", "operations.write", "operations.exit_override", "cash.manage", "branches.read",
    "devices.read", "devices.manage", "customers.read", "technician.read", "staff.read",
    "incidents.read", "incidents.write", "incidents.manage",
  ],
  receptionist: [
    "portal.access", "operations.read", "operations.write", "branches.read", "customers.read",
    "incidents.read", "incidents.write",
  ],
  technician: [
    "portal.access", "operations.read", "operations.write", "branches.read",
    "devices.read", "devices.manage", "technician.read", "incidents.read", "incidents.write",
  ],
  cashier: [
    "portal.access", "operations.read", "operations.write", "cash.manage", "branches.read", "customers.read",
    "incidents.read", "incidents.write",
  ],
};

async function seedBuiltInAccessControl(tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) {
  await tx.insert(rolesTable).values([...builtInRoles]).onConflictDoNothing();
  await tx
    .insert(permissionsTable)
    .values(permissionSeeds.map(([permissionCode, module, action, description]) => ({
      permissionCode,
      module,
      action,
      description,
    })))
    .onConflictDoNothing();

  const roles = await tx.select().from(rolesTable);
  const permissions = await tx.select().from(permissionsTable);
  const roleIdByCode = new Map(roles.map((role) => [role.roleCode, role.id]));
  const permissionIdByCode = new Map(permissions.map((permission) => [permission.permissionCode, permission.id]));
  const links = Object.entries(permissionsByRole).flatMap(([roleCode, codes]) => {
    const roleId = roleIdByCode.get(roleCode);
    return roleId
      ? codes.flatMap((permissionCode) => {
          const permissionId = permissionIdByCode.get(permissionCode);
          return permissionId ? [{ roleId, permissionId, allowed: true }] : [];
        })
      : [];
  });
  if (links.length) {
    await tx.insert(rolePermissionsTable).values(links).onConflictDoNothing();
  }
}

export async function syncBuiltInAccessControl() {
  await db.transaction(async (tx) => seedBuiltInAccessControl(tx));
}

function contextResponse(context: Awaited<ReturnType<typeof getAccessContextForRequest>>) {
  if (!context) return null;
  const rolesByCode = new Map<string, (typeof builtInRoles)[number]>(
    builtInRoles.map((role) => [role.roleCode, role] as const),
  );
  return {
    id: context.user.id,
    name: context.user.displayName || context.user.email,
    email: context.user.email,
    status: context.user.status,
    roles: context.roles.map((code) => {
      const role = rolesByCode.get(code);
      return {
        code,
        name: role?.roleName ?? code,
        portalType: role?.portalType ?? "staff",
        scopeType: role?.scopeType ?? "LOCATION",
      };
    }),
    permissions: context.permissions,
    scopes: context.scopes,
  };
}

router.get("/auth/me", async (req, res, next): Promise<void> => {
  try {
    const context = await getAccessContextForRequest(req);
    if (!context) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    res.json(GetMeResponse.parse(contextResponse(context)));
  } catch (error) {
    next(error);
  }
});

router.post("/v1/auth/bootstrap", async (req, res, next): Promise<void> => {
  try {
    const user = await ensureAppUser(req);
    if (!user) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    const configuredEmail = process.env.PLATFORM_ADMIN_EMAIL?.trim().toLowerCase();
    if (!configuredEmail) {
      res.status(503).json({ error: "Platform administrator bootstrap is not configured." });
      return;
    }
    if (!user.email || user.email.trim().toLowerCase() !== configuredEmail) {
      res.status(403).json({ error: "This signed-in account is not allowed to claim platform access." });
      return;
    }

    const claimed = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(614298103)`);
      const existingAdmin = await tx
        .select({ id: userRoleAssignmentsTable.id })
        .from(userRoleAssignmentsTable)
        .innerJoin(rolesTable, eq(userRoleAssignmentsTable.roleId, rolesTable.id))
        .innerJoin(userDataScopesTable, eq(userDataScopesTable.userId, userRoleAssignmentsTable.userId))
        .where(
          and(
            eq(rolesTable.roleCode, "platform_super_admin"),
            eq(userRoleAssignmentsTable.status, "active"),
            eq(userDataScopesTable.scopeType, "PLATFORM"),
            eq(userDataScopesTable.accessLevel, "ADMIN"),
            isNull(userDataScopesTable.scopeId),
          ),
        )
        .limit(1);
      if (existingAdmin.length) return false;

      await seedBuiltInAccessControl(tx);
      const [role] = await tx
        .select()
        .from(rolesTable)
        .where(eq(rolesTable.roleCode, "platform_super_admin"))
        .limit(1);
      if (!role) throw new Error("Platform administrator role could not be initialized.");

      await tx.update(appUsersTable).set({ status: "active", updatedAt: new Date() })
        .where(eq(appUsersTable.id, user.id));
      await tx.insert(userRoleAssignmentsTable).values({
        userId: user.id,
        roleId: role.id,
        status: "active",
      });
      await tx.insert(userDataScopesTable).values({
        userId: user.id,
        scopeType: "PLATFORM",
        scopeId: null,
        accessLevel: "ADMIN",
        status: "active",
      });
      await tx.insert(auditLogsTable).values({
        userId: user.id,
        portalType: "super_admin",
        action: "bootstrap",
        module: "access",
        entityType: "app_user",
        entityId: user.id,
        afterData: { role: "platform_super_admin", scopeType: "PLATFORM" },
      });
      return true;
    });
    if (!claimed) {
      res.status(409).json({ error: "Platform administrator access has already been claimed." });
      return;
    }

    const [updatedUser] = await db.select().from(appUsersTable).where(eq(appUsersTable.id, user.id)).limit(1);
    const context = updatedUser ? await loadAccessContext(updatedUser) : null;
    const payload = context ? contextResponse(context) : null;
    if (!payload) {
      res.status(500).json({ error: "Could not read the newly provisioned access." });
      return;
    }
    res.json(BootstrapPlatformAdminResponse.parse(payload));
  } catch (error) {
    next(error);
  }
});

router.get(
  "/v1/access/users",
  requirePermission("access.manage", { platformOnly: true }),
  async (_req, res, next): Promise<void> => {
    try {
      const users = await db.select().from(appUsersTable);
      const accessUsers = await Promise.all(users.map(async (user) => {
        const context = await loadAccessContext(user);
        return {
          id: user.id,
          email: user.email,
          name: user.displayName || user.email,
          status: user.status,
          roles: context.roles,
        };
      }));
      res.json(ListAccessUsersResponse.parse(accessUsers));
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/access/roles",
  requirePermission("access.manage", { platformOnly: true }),
  (_req, res) => {
    res.json(ListAccessRolesResponse.parse(builtInRoles.map((role) => ({
      code: role.roleCode,
      name: role.roleName,
      portalType: role.portalType,
      scopeType: role.scopeType,
    }))));
  },
);

router.post(
  "/v1/access/users/:userId/roles",
  requirePermission("access.manage", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const params = AssignUserRoleParams.safeParse(req.params);
      const body = AssignUserRoleBody.safeParse(req.body);
      if (!params.success) {
        res.status(400).json({ error: params.error.message });
        return;
      }
      if (!body.success) {
        res.status(400).json({ error: body.error.message });
        return;
      }

      const [targetUser] = await db.select().from(appUsersTable)
        .where(eq(appUsersTable.id, params.data.userId)).limit(1);
      const [role] = await db.select().from(rolesTable)
        .where(eq(rolesTable.roleCode, body.data.roleCode)).limit(1);
      if (!targetUser || !role) {
        res.status(404).json({ error: "User or role not found." });
        return;
      }
      if (role.scopeType !== body.data.scopeType) {
        res.status(400).json({ error: "The selected role does not match the requested data scope." });
        return;
      }
      if (body.data.scopeType === "PLATFORM" ? body.data.scopeId !== undefined && body.data.scopeId !== null : !body.data.scopeId) {
        res.status(400).json({ error: "A scope ID is required for this role." });
        return;
      }

      await db.transaction(async (tx) => {
        const [existingAssignment] = await tx
          .select({ id: userRoleAssignmentsTable.id })
          .from(userRoleAssignmentsTable)
          .where(
            and(
              eq(userRoleAssignmentsTable.userId, targetUser.id),
              eq(userRoleAssignmentsTable.roleId, role.id),
              eq(userRoleAssignmentsTable.status, "active"),
            ),
          )
          .limit(1);
        if (!existingAssignment) {
          await tx.insert(userRoleAssignmentsTable).values({
            userId: targetUser.id,
            roleId: role.id,
            status: "active",
            createdBy: res.locals.appUser.id,
          });
        }
        const currentScope = await tx
          .select({ id: userDataScopesTable.id })
          .from(userDataScopesTable)
          .where(
            and(
              eq(userDataScopesTable.userId, targetUser.id),
              eq(userDataScopesTable.scopeType, body.data.scopeType),
              body.data.scopeId
                ? eq(userDataScopesTable.scopeId, body.data.scopeId)
                : isNull(userDataScopesTable.scopeId),
              eq(userDataScopesTable.status, "active"),
            ),
          )
          .limit(1);
        if (!currentScope.length) {
          await tx.insert(userDataScopesTable).values({
            userId: targetUser.id,
            scopeType: body.data.scopeType,
            scopeId: body.data.scopeId ?? null,
            accessLevel: body.data.accessLevel,
            status: "active",
          });
        } else {
          await tx.update(userDataScopesTable)
            .set({ accessLevel: body.data.accessLevel })
            .where(eq(userDataScopesTable.id, currentScope[0]!.id));
        }
        await tx.update(appUsersTable).set({ status: "active", updatedAt: new Date() })
          .where(eq(appUsersTable.id, targetUser.id));
        await tx.insert(auditLogsTable).values({
          userId: res.locals.appUser.id,
          portalType: "super_admin",
          action: "role_assigned",
          module: "access",
          entityType: "app_user",
          entityId: targetUser.id,
          afterData: {
            roleCode: body.data.roleCode,
            scopeType: body.data.scopeType,
            scopeId: body.data.scopeId ?? null,
            accessLevel: body.data.accessLevel,
          },
        });
      });

      const [updatedUser] = await db.select().from(appUsersTable).where(eq(appUsersTable.id, targetUser.id)).limit(1);
      const context = updatedUser ? await loadAccessContext(updatedUser) : null;
      res.status(201).json(context ? GetMeResponse.parse(contextResponse(context)) : {});
    } catch (error) {
      next(error);
    }
  },
);

export default router;
