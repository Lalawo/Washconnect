import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { organizationsTable, partnersTable, brandsTable, locationsTable } from "./tenancy";

export const appUsersTable = pgTable(
  "app_users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clerkUserId: text("clerk_user_id").notNull().unique(),
    email: text("email").notNull(),
    displayName: text("display_name").notNull().default(""),
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [index("app_users_status_idx").on(table.status)],
);

export const rolesTable = pgTable("roles", {
  id: uuid("id").primaryKey().defaultRandom(),
  roleCode: text("role_code").notNull().unique(),
  roleName: text("role_name").notNull(),
  portalType: text("portal_type").notNull(),
  scopeType: text("scope_type").notNull(),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const permissionsTable = pgTable("permissions", {
  id: uuid("id").primaryKey().defaultRandom(),
  permissionCode: text("permission_code").notNull().unique(),
  module: text("module").notNull(),
  action: text("action").notNull(),
  description: text("description").notNull().default(""),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const rolePermissionsTable = pgTable(
  "role_permissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roleId: uuid("role_id").notNull().references(() => rolesTable.id, { onDelete: "cascade" }),
    permissionId: uuid("permission_id").notNull().references(() => permissionsTable.id, { onDelete: "cascade" }),
    allowed: boolean("allowed").notNull().default(true),
  },
  (table) => [
    uniqueIndex("role_permissions_pair_unique").on(table.roleId, table.permissionId),
    index("role_permissions_permission_idx").on(table.permissionId),
  ],
);

export const userRoleAssignmentsTable = pgTable(
  "user_role_assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => appUsersTable.id, { onDelete: "cascade" }),
    roleId: uuid("role_id").notNull().references(() => rolesTable.id, { onDelete: "restrict" }),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull().defaultNow(),
    effectiveTo: timestamp("effective_to", { withTimezone: true }),
    status: text("status").notNull().default("active"),
    createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("user_role_assignments_user_status_idx").on(table.userId, table.status),
    index("user_role_assignments_role_idx").on(table.roleId),
  ],
);

export const userDataScopesTable = pgTable(
  "user_data_scopes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => appUsersTable.id, { onDelete: "cascade" }),
    scopeType: text("scope_type").notNull(),
    scopeId: uuid("scope_id"),
    accessLevel: text("access_level").notNull().default("view"),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull().defaultNow(),
    effectiveTo: timestamp("effective_to", { withTimezone: true }),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("user_data_scopes_unique").on(table.userId, table.scopeType, table.scopeId),
    index("user_data_scopes_lookup_idx").on(table.scopeType, table.scopeId, table.status),
  ],
);

/** Access promised to an email address before its owner has an account; claimed at their first verified sign-in. */
export const userInvitationsTable = pgTable(
  "user_invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    roleId: uuid("role_id").notNull().references(() => rolesTable.id, { onDelete: "restrict" }),
    scopeType: text("scope_type").notNull(),
    scopeId: uuid("scope_id"),
    accessLevel: text("access_level").notNull(),
    status: text("status").notNull().default("pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    invitedBy: uuid("invited_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    acceptedBy: uuid("accepted_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedBy: uuid("revoked_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("user_invitations_email_status_idx").on(table.email, table.status),
    check("user_invitations_email_check", sql`${table.email} = lower(${table.email})`),
    check("user_invitations_status_check", sql`${table.status} in ('pending', 'accepted', 'revoked')`),
    check("user_invitations_level_check", sql`${table.accessLevel} in ('VIEW', 'MANAGE', 'ADMIN')`),
    check("user_invitations_scope_check", sql`(${table.scopeType} = 'PLATFORM' and ${table.scopeId} is null) or (${table.scopeType} in ('ORGANIZATION', 'PARTNER', 'BRAND', 'LOCATION') and ${table.scopeId} is not null)`),
  ],
);

/** Only settings changed from their default have a row; the allowed keys and ranges live in the API. */
export const systemSettingsTable = pgTable("system_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<number>().notNull(),
  version: integer("version").notNull().default(1),
  updatedBy: uuid("updated_by").references(() => appUsersTable.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const auditLogsTable = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").references(() => appUsersTable.id, { onDelete: "set null" }),
    portalType: text("portal_type").notNull(),
    organizationId: uuid("organization_id").references(() => organizationsTable.id, { onDelete: "set null" }),
    partnerId: uuid("partner_id").references(() => partnersTable.id, { onDelete: "set null" }),
    brandId: uuid("brand_id").references(() => brandsTable.id, { onDelete: "set null" }),
    locationId: uuid("location_id").references(() => locationsTable.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    module: text("module").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    beforeData: jsonb("before_data").$type<Record<string, unknown> | null>(),
    afterData: jsonb("after_data").$type<Record<string, unknown> | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("audit_logs_user_created_idx").on(table.userId, table.createdAt),
    index("audit_logs_partner_created_idx").on(table.partnerId, table.createdAt),
    index("audit_logs_location_created_idx").on(table.locationId, table.createdAt),
  ],
);

export const insertAppUserSchema = createInsertSchema(appUsersTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertAppUser = z.infer<typeof insertAppUserSchema>;
export type AppUser = typeof appUsersTable.$inferSelect;
export type Role = typeof rolesTable.$inferSelect;
export type Permission = typeof permissionsTable.$inferSelect;
export type UserRoleAssignment = typeof userRoleAssignmentsTable.$inferSelect;
export type UserDataScope = typeof userDataScopesTable.$inferSelect;
