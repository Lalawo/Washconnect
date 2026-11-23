import {
  boolean,
  check,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { appUsersTable } from "./accessControl";
import { locationsTable, partnersTable } from "./tenancy";

export const paymentMethodsTable = pgTable(
  "payment_methods",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    methodCode: text("method_code").notNull().unique(),
    methodName: text("method_name").notNull(),
    category: text("category").notNull(),
    description: text("description").notNull().default(""),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    check(
      "payment_methods_category_check",
      sql`${table.category} in ('offline', 'bank', 'card', 'wallet', 'package', 'corporate')`,
    ),
    check(
      "payment_methods_status_check",
      sql`${table.status} in ('active', 'suspended')`,
    ),
  ],
);

export const paymentProvidersTable = pgTable(
  "payment_providers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    providerCode: text("provider_code").notNull().unique(),
    providerName: text("provider_name").notNull(),
    providerType: text("provider_type").notNull(),
    environment: text("environment").notNull().default("sandbox"),
    endpointUrl: text("endpoint_url").notNull().default(""),
    credentialSecretRef: text("credential_secret_ref"),
    notes: text("notes").notNull().default(""),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    check(
      "payment_providers_environment_check",
      sql`${table.environment} in ('sandbox', 'production', 'both')`,
    ),
    check(
      "payment_providers_status_check",
      sql`${table.status} in ('active', 'suspended')`,
    ),
    index("payment_providers_status_idx").on(table.status),
  ],
);

export const paymentProviderMethodsTable = pgTable(
  "payment_provider_methods",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    providerId: uuid("provider_id").notNull().references(() => paymentProvidersTable.id, { onDelete: "cascade" }),
    methodId: uuid("method_id").notNull().references(() => paymentMethodsTable.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("payment_provider_methods_pair_unique").on(table.providerId, table.methodId),
    index("payment_provider_methods_method_idx").on(table.methodId),
  ],
);

export const partnerPaymentMethodsTable = pgTable(
  "partner_payment_methods",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    partnerId: uuid("partner_id").notNull().references(() => partnersTable.id, { onDelete: "restrict" }),
    methodId: uuid("method_id").notNull().references(() => paymentMethodsTable.id, { onDelete: "restrict" }),
    providerId: uuid("provider_id").references(() => paymentProvidersTable.id, { onDelete: "restrict" }),
    enabled: boolean("enabled").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("partner_payment_methods_pair_unique").on(table.partnerId, table.methodId),
    index("partner_payment_methods_partner_enabled_idx").on(table.partnerId, table.enabled),
  ],
);

export const locationPaymentMethodsTable = pgTable(
  "location_payment_methods",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    locationId: uuid("location_id").notNull().references(() => locationsTable.id, { onDelete: "restrict" }),
    methodId: uuid("method_id").notNull().references(() => paymentMethodsTable.id, { onDelete: "restrict" }),
    enabled: boolean("enabled").notNull().default(false),
    merchantReference: text("merchant_reference").notNull().default(""),
    terminalReference: text("terminal_reference").notNull().default(""),
    updatedBy: uuid("updated_by").references(() => appUsersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("location_payment_methods_pair_unique").on(table.locationId, table.methodId),
    index("location_payment_methods_location_enabled_idx").on(table.locationId, table.enabled),
  ],
);
