import {
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { appUsersTable } from "./accessControl";
import {
  brandsTable,
  locationsTable,
  organizationsTable,
  partnersTable,
} from "./tenancy";
import { branchesTable } from "./branches";

export const incidentTicketsTable = pgTable(
  "incident_tickets",
  {
    id: serial("id").primaryKey(),
    ticketNo: text("ticket_no").notNull().unique(),
    branchId: integer("branch_id").references(() => branchesTable.id, { onDelete: "restrict" }),
    organizationId: uuid("organization_id").references(() => organizationsTable.id, { onDelete: "restrict" }),
    partnerId: uuid("partner_id").references(() => partnersTable.id, { onDelete: "restrict" }),
    brandId: uuid("brand_id").references(() => brandsTable.id, { onDelete: "restrict" }),
    locationId: uuid("location_id").references(() => locationsTable.id, { onDelete: "restrict" }),
    sourceType: text("source_type").notNull(),
    sourceId: text("source_id"),
    title: text("title").notNull(),
    description: text("description").notNull(),
    severity: text("severity").notNull(),
    status: text("status").notNull().default("open"),
    reporterId: uuid("reporter_id").notNull().references(() => appUsersTable.id, { onDelete: "restrict" }),
    assigneeId: uuid("assignee_id").references(() => appUsersTable.id, { onDelete: "set null" }),
    slaDueAt: timestamp("sla_due_at", { withTimezone: true }).notNull(),
    resolutionReason: text("resolution_reason"),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closedBy: uuid("closed_by").references(() => appUsersTable.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    index("incident_tickets_branch_status_created_idx").on(table.branchId, table.status, table.createdAt),
    index("incident_tickets_tenant_status_idx").on(table.organizationId, table.partnerId, table.status),
    index("incident_tickets_assignee_status_idx").on(table.assigneeId, table.status),
  ],
);

export const incidentCommentsTable = pgTable(
  "incident_comments",
  {
    id: serial("id").primaryKey(),
    incidentId: integer("incident_id").notNull().references(() => incidentTicketsTable.id, { onDelete: "restrict" }),
    authorId: uuid("author_id").notNull().references(() => appUsersTable.id, { onDelete: "restrict" }),
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("incident_comments_incident_created_idx").on(table.incidentId, table.createdAt)],
);

export const incidentEvidenceTable = pgTable(
  "incident_evidence",
  {
    id: serial("id").primaryKey(),
    incidentId: integer("incident_id").notNull().references(() => incidentTicketsTable.id, { onDelete: "restrict" }),
    url: text("url").notNull(),
    label: text("label").notNull().default("Chứng cứ"),
    addedBy: uuid("added_by").notNull().references(() => appUsersTable.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("incident_evidence_incident_created_idx").on(table.incidentId, table.createdAt)],
);

export const incidentActivityTable = pgTable(
  "incident_activity",
  {
    id: serial("id").primaryKey(),
    incidentId: integer("incident_id").notNull().references(() => incidentTicketsTable.id, { onDelete: "restrict" }),
    eventType: text("event_type").notNull(),
    fromValue: text("from_value"),
    toValue: text("to_value"),
    reason: text("reason").notNull().default(""),
    actorId: uuid("actor_id").notNull().references(() => appUsersTable.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("incident_activity_incident_created_idx").on(table.incidentId, table.createdAt)],
);

export const insertIncidentTicketSchema = createInsertSchema(incidentTicketsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertIncidentTicket = z.infer<typeof insertIncidentTicketSchema>;
export type IncidentTicket = typeof incidentTicketsTable.$inferSelect;
