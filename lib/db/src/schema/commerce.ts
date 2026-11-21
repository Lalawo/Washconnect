import {
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { branchesTable } from "./branches";
import { customerPackageEntitlementsTable, servicePackagesTable } from "./packages";
import { usersTable } from "./users";

export const commercialOrdersTable = pgTable(
  "commercial_orders",
  {
    id: serial("id").primaryKey(),
    publicId: text("public_id").notNull().unique(),
    orderType: text("order_type").notNull(),
    status: text("status").notNull().default("pending_payment"),
    customerId: integer("customer_id").notNull().references(() => usersTable.id, { onDelete: "restrict" }),
    branchId: integer("branch_id").references(() => branchesTable.id, { onDelete: "restrict" }),
    packageId: integer("package_id").references(() => servicePackagesTable.id, { onDelete: "restrict" }),
    packageEntitlementId: integer("package_entitlement_id").references(() => customerPackageEntitlementsTable.id, { onDelete: "restrict" }),
    channel: text("channel").notNull().default("admin"),
    currency: text("currency").notNull().default("VND"),
    subtotal: numeric("subtotal", { precision: 15, scale: 2 }).notNull(),
    discountAmount: numeric("discount_amount", { precision: 15, scale: 2 }).notNull().default("0"),
    totalAmount: numeric("total_amount", { precision: 15, scale: 2 }).notNull(),
    paidAmount: numeric("paid_amount", { precision: 15, scale: 2 }).notNull().default("0"),
    dueAmount: numeric("due_amount", { precision: 15, scale: 2 }).notNull(),
    refundedAmount: numeric("refunded_amount", { precision: 15, scale: 2 }).notNull().default("0"),
    termsSnapshot: jsonb("terms_snapshot").$type<Record<string, unknown>>().notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("commercial_orders_idempotency_key_unique").on(table.idempotencyKey),
    index("commercial_orders_customer_created_idx").on(table.customerId, table.createdAt),
    index("commercial_orders_branch_status_idx").on(table.branchId, table.status, table.createdAt),
  ],
);

export const commercialOrderLinesTable = pgTable(
  "commercial_order_lines",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id").notNull().references(() => commercialOrdersTable.id, { onDelete: "restrict" }),
    lineType: text("line_type").notNull(),
    packageId: integer("package_id").references(() => servicePackagesTable.id, { onDelete: "restrict" }),
    serviceCode: text("service_code"),
    title: text("title").notNull(),
    quantity: integer("quantity").notNull(),
    unitPrice: numeric("unit_price", { precision: 15, scale: 2 }).notNull(),
    discountAmount: numeric("discount_amount", { precision: 15, scale: 2 }).notNull().default("0"),
    totalAmount: numeric("total_amount", { precision: 15, scale: 2 }).notNull(),
    paidAmount: numeric("paid_amount", { precision: 15, scale: 2 }).notNull().default("0"),
    refundedAmount: numeric("refunded_amount", { precision: 15, scale: 2 }).notNull().default("0"),
    snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("commercial_order_lines_order_idx").on(table.orderId, table.id),
    index("commercial_order_lines_package_idx").on(table.packageId),
  ],
);

export const paymentReceiptsTable = pgTable(
  "payment_receipts",
  {
    id: serial("id").primaryKey(),
    publicId: text("public_id").notNull().unique(),
    orderId: integer("order_id").notNull().references(() => commercialOrdersTable.id, { onDelete: "restrict" }),
    amount: numeric("amount", { precision: 15, scale: 2 }).notNull(),
    paymentMethod: text("payment_method").notNull(),
    status: text("status").notNull().default("pending_verification"),
    reference: text("reference"),
    verificationNote: text("verification_note"),
    idempotencyKey: text("idempotency_key").notNull(),
    createdBy: text("created_by"),
    verifiedBy: text("verified_by"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("payment_receipts_idempotency_key_unique").on(table.idempotencyKey),
    index("payment_receipts_order_created_idx").on(table.orderId, table.createdAt),
  ],
);

export const paymentAllocationsTable = pgTable(
  "payment_allocations",
  {
    id: serial("id").primaryKey(),
    paymentReceiptId: integer("payment_receipt_id").notNull().references(() => paymentReceiptsTable.id, { onDelete: "restrict" }),
    orderId: integer("order_id").notNull().references(() => commercialOrdersTable.id, { onDelete: "restrict" }),
    orderLineId: integer("order_line_id").notNull().references(() => commercialOrderLinesTable.id, { onDelete: "restrict" }),
    amount: numeric("amount", { precision: 15, scale: 2 }).notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("payment_allocations_idempotency_key_unique").on(table.idempotencyKey),
    index("payment_allocations_line_created_idx").on(table.orderLineId, table.createdAt),
  ],
);

export const refundRequestsTable = pgTable(
  "refund_requests",
  {
    id: serial("id").primaryKey(),
    publicId: text("public_id").notNull().unique(),
    orderId: integer("order_id").notNull().references(() => commercialOrdersTable.id, { onDelete: "restrict" }),
    paymentReceiptId: integer("payment_receipt_id").references(() => paymentReceiptsTable.id, { onDelete: "restrict" }),
    amount: numeric("amount", { precision: 15, scale: 2 }).notNull(),
    status: text("status").notNull().default("requested"),
    reason: text("reason").notNull(),
    decisionNote: text("decision_note"),
    idempotencyKey: text("idempotency_key").notNull(),
    requestedBy: text("requested_by"),
    approvedBy: text("approved_by"),
    processedBy: text("processed_by"),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("refund_requests_idempotency_key_unique").on(table.idempotencyKey),
    index("refund_requests_order_status_idx").on(table.orderId, table.status, table.requestedAt),
  ],
);

export const paymentLedgerTable = pgTable(
  "payment_ledger",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id").notNull().references(() => commercialOrdersTable.id, { onDelete: "restrict" }),
    paymentReceiptId: integer("payment_receipt_id").references(() => paymentReceiptsTable.id, { onDelete: "restrict" }),
    refundRequestId: integer("refund_request_id").references(() => refundRequestsTable.id, { onDelete: "restrict" }),
    action: text("action").notNull(),
    amount: numeric("amount", { precision: 15, scale: 2 }).notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    actorId: text("actor_id"),
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("payment_ledger_idempotency_key_unique").on(table.idempotencyKey),
    index("payment_ledger_order_created_idx").on(table.orderId, table.createdAt),
  ],
);
