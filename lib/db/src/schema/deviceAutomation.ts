import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { branchesTable } from "./branches";
import { devicesTable } from "./devices";
import { locationBaysTable } from "./locationMaster";
import { branchTransactionsTable } from "./operationFinance";
import { locationsTable } from "./tenancy";
import { washOrdersTable, washVisitsTable } from "./washVisits";

/**
 * Credentials that let an unattended kiosk/edge agent call the /device API.
 * Only a SHA-256 hash of the secret is stored; the full token is shown once.
 */
export const deviceCredentialsTable = pgTable(
  "device_credentials",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    deviceId: integer("device_id").notNull().references(() => devicesTable.id, { onDelete: "restrict" }),
    label: text("label"),
    tokenPrefix: text("token_prefix").notNull(),
    secretHash: text("secret_hash").notNull(),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedBy: text("revoked_by"),
  },
  (table) => [index("device_credentials_device_idx").on(table.deviceId)],
);

/**
 * One unattended (automatic) wash driven by a kiosk. The visit keeps the
 * shared lifecycle (waiting -> washing -> exited); this row holds the
 * kiosk-specific state: payment window, machine program and outcome.
 */
export const machineSessionsTable = pgTable(
  "machine_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    deviceId: integer("device_id").notNull().references(() => devicesTable.id, { onDelete: "restrict" }),
    branchId: integer("branch_id").notNull().references(() => branchesTable.id, { onDelete: "restrict" }),
    locationId: uuid("location_id").notNull().references(() => locationsTable.id, { onDelete: "restrict" }),
    bayId: uuid("bay_id").references(() => locationBaysTable.id, { onDelete: "restrict" }),
    visitId: integer("visit_id").notNull().references(() => washVisitsTable.id, { onDelete: "restrict" }),
    orderId: integer("order_id").notNull().references(() => washOrdersTable.id, { onDelete: "restrict" }),
    status: text("status").notNull().default("pending_payment"),
    serviceCode: text("service_code").notNull(),
    optionCodes: jsonb("option_codes").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    programId: integer("program_id"),
    optionsMask: integer("options_mask").notNull().default(0),
    sessionSeq: integer("session_seq"),
    createIdempotencyKey: text("create_idempotency_key").notNull(),
    localSessionId: text("local_session_id"),
    customerPhone: text("customer_phone"),
    rating: integer("rating"),
    ratedAt: timestamp("rated_at", { withTimezone: true }),
    paymentExpiresAt: timestamp("payment_expires_at", { withTimezone: true }).notNull(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    paidAmount: numeric("paid_amount", { precision: 15, scale: 2 }),
    paidMethod: text("paid_method"),
    confirmedBy: text("confirmed_by"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    lastStep: text("last_step"),
    remainingSeconds: integer("remaining_seconds"),
    errorCode: text("error_code"),
    counters: jsonb("counters").$type<Record<string, unknown>>(),
    endReason: text("end_reason"),
    /** SELF_WASH or AUTOMATIC_WASH, from the bay at creation time. */
    washModel: text("wash_model"),
    /** Workflow version frozen for this session (see wash_workflow_versions; no FK to keep history immutable). */
    workflowVersionId: uuid("workflow_version_id"),
    workflowSnapshot: jsonb("workflow_snapshot").$type<Record<string, unknown>>(),
    /** Running total reported by the kiosk's bill acceptor. */
    cashReceived: integer("cash_received").notNull().default(0),
    /**
     * Shared station queue (many kiosks, many bays): the kiosk that sold the wash. Null for a kiosk with its own bay.
     * Such a session belongs to the kiosk while the customer pays, waits as `queued`, then moves to the machine of
     * the bay it is called to (deviceId), so one machine never holds two cars.
     */
    kioskDeviceId: integer("kiosk_device_id").references(() => devicesTable.id, { onDelete: "restrict" }),
    ticketNo: integer("ticket_no"),
    queuedAt: timestamp("queued_at", { withTimezone: true }),
    calledAt: timestamp("called_at", { withTimezone: true }),
    missedCalls: integer("missed_calls").notNull().default(0),
    plannedSeconds: integer("planned_seconds"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("machine_sessions_visit_unique").on(table.visitId),
    check(
      "machine_sessions_wash_model_check",
      sql`${table.washModel} is null or ${table.washModel} in ('SELF_WASH', 'AUTOMATIC_WASH')`,
    ),
    check("machine_sessions_cash_received_check", sql`${table.cashReceived} >= 0`),
    uniqueIndex("machine_sessions_create_idempotency_unique").on(table.deviceId, table.createIdempotencyKey),
    uniqueIndex("machine_sessions_device_open_unique")
      .on(table.deviceId)
      .where(sql`${table.status} in ('pending_payment', 'paid', 'washing')`),
    index("machine_sessions_branch_created_idx").on(table.branchId, table.createdAt),
    index("machine_sessions_station_queue_idx")
      .on(table.locationId, table.queuedAt)
      .where(sql`${table.kioskDeviceId} is not null and ${table.status} in ('pending_payment', 'paid', 'queued', 'washing')`),
    check(
      "machine_sessions_status_check",
      sql`${table.status} in ('pending_payment', 'paid', 'queued', 'washing', 'completed', 'faulted', 'abandoned', 'cancelled')`,
    ),
    check("machine_sessions_rating_check", sql`${table.rating} is null or ${table.rating} between 1 and 5`),
  ],
);

/** Remote commands queued for a device; the kiosk pulls them over HTTPS. */
export const machineCommandsTable = pgTable(
  "machine_commands",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    deviceId: integer("device_id").notNull().references(() => devicesTable.id, { onDelete: "restrict" }),
    branchId: integer("branch_id").notNull().references(() => branchesTable.id, { onDelete: "restrict" }),
    commandType: text("command_type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    status: text("status").notNull().default("queued"),
    message: text("message"),
    result: jsonb("result").$type<Record<string, unknown>>(),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [
    index("machine_commands_device_status_idx").on(table.deviceId, table.status, table.createdAt),
    check(
      "machine_commands_status_check",
      sql`${table.status} in ('queued', 'sent', 'acknowledged', 'verified', 'failed', 'rejected', 'expired')`,
    ),
  ],
);

/**
 * A wallet payment request (MoMo, ZaloPay, VNPay-QR) created for a kiosk
 * visit. VietQR bank transfers need no intent: they are matched by memo.
 */
export const paymentIntentsTable = pgTable(
  "payment_intents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    machineSessionId: uuid("machine_session_id").notNull().references(() => machineSessionsTable.id, { onDelete: "restrict" }),
    visitId: integer("visit_id").notNull().references(() => washVisitsTable.id, { onDelete: "restrict" }),
    branchId: integer("branch_id").notNull().references(() => branchesTable.id, { onDelete: "restrict" }),
    provider: text("provider").notNull(),
    providerOrderId: text("provider_order_id").notNull(),
    providerRef: text("provider_ref"),
    status: text("status").notNull().default("pending"),
    amount: numeric("amount", { precision: 15, scale: 2 }).notNull(),
    qrString: text("qr_string"),
    deeplink: text("deeplink"),
    idempotencyKey: text("idempotency_key").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    providerResponse: jsonb("provider_response").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("payment_intents_provider_order_unique").on(table.provider, table.providerOrderId),
    uniqueIndex("payment_intents_session_idempotency_unique").on(table.machineSessionId, table.idempotencyKey),
    index("payment_intents_session_status_idx").on(table.machineSessionId, table.status),
    check("payment_intents_status_check", sql`${table.status} in ('pending', 'paid', 'cancelled', 'expired', 'failed')`),
    check("payment_intents_provider_check", sql`${table.provider} in ('momo', 'zalopay', 'vnpay')`),
  ],
);

/** Every incoming bank-transfer notification from a balance-change gateway. */
export const paymentWebhookEventsTable = pgTable(
  "payment_webhook_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    provider: text("provider").notNull(),
    providerTransactionId: text("provider_transaction_id").notNull(),
    accountNumber: text("account_number"),
    amount: numeric("amount", { precision: 15, scale: 2 }).notNull(),
    content: text("content").notNull().default(""),
    transferredAt: timestamp("transferred_at", { withTimezone: true }),
    direction: text("direction").notNull().default("in"),
    matchStatus: text("match_status").notNull(),
    note: text("note"),
    visitId: integer("visit_id").references(() => washVisitsTable.id, { onDelete: "set null" }),
    branchId: integer("branch_id").references(() => branchesTable.id, { onDelete: "set null" }),
    branchTransactionId: integer("branch_transaction_id").references(() => branchTransactionsTable.id, { onDelete: "set null" }),
    rawPayload: jsonb("raw_payload").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("payment_webhook_events_provider_tx_unique").on(table.provider, table.providerTransactionId),
    index("payment_webhook_events_match_created_idx").on(table.matchStatus, table.createdAt),
    index("payment_webhook_events_visit_idx").on(table.visitId),
  ],
);

/**
 * Money a self-service customer is owed: wash did not happen, payment came
 * late, or the amount did not match. Staff redeem or refund these.
 */
export const kioskCreditsTable = pgTable(
  "kiosk_credits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    publicCode: text("public_code").notNull().unique(),
    branchId: integer("branch_id").notNull().references(() => branchesTable.id, { onDelete: "restrict" }),
    visitId: integer("visit_id").references(() => washVisitsTable.id, { onDelete: "set null" }),
    machineSessionId: uuid("machine_session_id").references(() => machineSessionsTable.id, { onDelete: "set null" }),
    webhookEventId: uuid("webhook_event_id").references(() => paymentWebhookEventsTable.id, { onDelete: "set null" }),
    amount: numeric("amount", { precision: 15, scale: 2 }).notNull(),
    customerPhone: text("customer_phone"),
    plateNumber: text("plate_number"),
    reason: text("reason").notNull(),
    status: text("status").notNull().default("open"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedBy: text("resolved_by"),
  },
  (table) => [
    index("kiosk_credits_branch_status_idx").on(table.branchId, table.status, table.createdAt),
    uniqueIndex("kiosk_credits_session_reason_unique")
      .on(table.machineSessionId, table.reason)
      .where(sql`${table.machineSessionId} is not null and ${table.reason} in ('faulted', 'abandoned')`),
    uniqueIndex("kiosk_credits_webhook_unique")
      .on(table.webhookEventId)
      .where(sql`${table.webhookEventId} is not null`),
    check(
      "kiosk_credits_reason_check",
      sql`${table.reason} in ('faulted', 'abandoned', 'late_payment', 'overpayment', 'underpayment', 'duplicate_payment')`,
    ),
    check("kiosk_credits_status_check", sql`${table.status} in ('open', 'redeemed', 'refunded', 'void')`),
    check("kiosk_credits_amount_check", sql`${table.amount} > 0`),
  ],
);

export type DeviceCredential = typeof deviceCredentialsTable.$inferSelect;
export type MachineSession = typeof machineSessionsTable.$inferSelect;
export type MachineCommand = typeof machineCommandsTable.$inferSelect;
export type PaymentWebhookEvent = typeof paymentWebhookEventsTable.$inferSelect;
export type PaymentIntent = typeof paymentIntentsTable.$inferSelect;
export type KioskCredit = typeof kioskCreditsTable.$inferSelect;
