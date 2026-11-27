import { sql } from "drizzle-orm";
import { bigint, check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { appUsersTable } from "./accessControl";
import { franchiseLocationMilestonesTable, franchiseLocationProposalsTable } from "./franchise";
import { locationsTable, partnersTable } from "./tenancy";

export const siteDossiersTable = pgTable("site_dossiers", {
  id: uuid("id").primaryKey().defaultRandom(),
  partnerId: uuid("partner_id").notNull().references(() => partnersTable.id, { onDelete: "restrict" }),
  proposalId: uuid("proposal_id").references(() => franchiseLocationProposalsTable.id, { onDelete: "restrict" }),
  locationId: uuid("location_id").references(() => locationsTable.id, { onDelete: "restrict" }),
  createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("site_dossiers_proposal_unique").on(t.proposalId).where(sql`${t.proposalId} is not null`),
  uniqueIndex("site_dossiers_location_unique").on(t.locationId).where(sql`${t.locationId} is not null`),
  check("site_dossiers_target_check", sql`${t.proposalId} is not null or ${t.locationId} is not null`),
  index("site_dossiers_partner_idx").on(t.partnerId),
]);

export const siteCostsTable = pgTable("site_costs", {
  id: uuid("id").primaryKey().defaultRandom(),
  dossierId: uuid("dossier_id").notNull().references(() => siteDossiersTable.id, { onDelete: "restrict" }),
  title: text("title").notNull(),
  category: text("category").notNull(),
  plannedAmount: bigint("planned_amount", { mode: "number" }).notNull(),
  actualAmount: bigint("actual_amount", { mode: "number" }).notNull(),
  milestoneId: uuid("milestone_id").references(() => franchiseLocationMilestonesTable.id, { onDelete: "restrict" }),
  notes: text("notes").notNull().default(""),
  status: text("status").notNull().default("draft"),
  version: integer("version").notNull().default(1),
  reviewNote: text("review_note").notNull().default(""),
  createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
  reviewedBy: uuid("reviewed_by").references(() => appUsersTable.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  index("site_costs_dossier_idx").on(t.dossierId),
  check("site_costs_amount_check", sql`${t.plannedAmount} between 0 and 1000000000000 and ${t.actualAmount} between 0 and 1000000000000`),
  check("site_costs_status_check", sql`${t.status} in ('draft','submitted','approved','rejected')`),
  check("site_costs_category_check", sql`${t.category} in ('land','legal','construction','equipment','technology','staffing','other')`),
  check("site_costs_version_check", sql`${t.version} > 0`),
]);

export const siteDocumentsTable = pgTable("site_documents", {
  id: uuid("id").primaryKey().defaultRandom(),
  dossierId: uuid("dossier_id").notNull().references(() => siteDossiersTable.id, { onDelete: "restrict" }),
  name: text("name").notNull(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  category: text("category").notNull(),
  milestoneId: uuid("milestone_id").references(() => franchiseLocationMilestonesTable.id, { onDelete: "restrict" }),
  objectPath: text("object_path").notNull().unique(),
  status: text("status").notNull().default("uploading"),
  version: integer("version").notNull().default(1),
  reviewNote: text("review_note").notNull().default(""),
  createdBy: uuid("created_by").notNull().references(() => appUsersTable.id, { onDelete: "restrict" }),
  reviewedBy: uuid("reviewed_by").references(() => appUsersTable.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  index("site_documents_dossier_idx").on(t.dossierId),
  check("site_documents_size_check", sql`${t.size} between 1 and 10485760`),
  check("site_documents_type_check", sql`${t.contentType} in ('application/pdf','image/jpeg','image/png')`),
  check("site_documents_category_check", sql`${t.category} in ('legal','construction','quotation','permit','other')`),
  check("site_documents_status_check", sql`${t.status} in ('uploading','submitted','approved','rejected')`),
  check("site_documents_version_check", sql`${t.version} > 0`),
]);

export const siteDossierEventsTable = pgTable("site_dossier_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  dossierId: uuid("dossier_id").notNull().references(() => siteDossiersTable.id, { onDelete: "restrict" }),
  entityId: text("entity_id").notNull(),
  actorId: uuid("actor_id").references(() => appUsersTable.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  note: text("note").notNull().default(""),
  beforeData: jsonb("before_data").$type<Record<string, unknown> | null>(),
  afterData: jsonb("after_data").$type<Record<string, unknown> | null>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [index("site_dossier_events_dossier_created_idx").on(t.dossierId, t.createdAt)]);
