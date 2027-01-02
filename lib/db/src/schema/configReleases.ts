import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { appUsersTable } from "./accessControl";
import { devicesTable } from "./devices";

/** Settings a release may carry. A field that is left out keeps what the device has. Prices and services have their own approval and are not here. */
export type ConfigReleaseSettings = {
  kiosk?: { welcome?: string; notice?: string; idleSeconds?: number; qrExpiresSeconds?: number; disabledMethods?: string[] };
  gateway?: { statusSeconds?: number; commandSeconds?: number };
};
export type ConfigReleaseTarget = { scope: "network" | "partners" | "stations"; partnerIds: string[]; locationIds: string[] };

/** One version of the settings for kiosks and gateways of the network. A published version is never edited. */
export const configReleasesTable = pgTable("config_releases", {
  id: uuid("id").primaryKey().defaultRandom(),
  version: integer("version").notNull().generatedAlwaysAsIdentity(),
  name: text("name").notNull(),
  notes: text("notes").notNull().default(""),
  settings: jsonb("settings").$type<ConfigReleaseSettings>().notNull(),
  target: jsonb("target").$type<ConfigReleaseTarget>().notNull(),
  status: text("status").notNull().default("draft"),
  createdBy: uuid("created_by").references(() => appUsersTable.id, { onDelete: "set null" }),
  publishedBy: uuid("published_by").references(() => appUsersTable.id, { onDelete: "set null" }),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  uniqueIndex("config_releases_version_unique").on(table.version),
  check("config_releases_status_check", sql`${table.status} in ('draft', 'published', 'cancelled')`),
]);

/**
 * A release on one device. pending: waits until the device is connected and free. sent: saved for the device, which has
 * not confirmed yet. applied: the device said so itself.
 */
export const configReleaseDevicesTable = pgTable("config_release_devices", {
  id: uuid("id").primaryKey().defaultRandom(),
  releaseId: uuid("release_id").notNull().references(() => configReleasesTable.id, { onDelete: "restrict" }),
  deviceId: integer("device_id").notNull().references(() => devicesTable.id, { onDelete: "restrict" }),
  status: text("status").notNull().default("pending"),
  message: text("message").notNull().default(""),
  /** What the device had before, for the record and for a way back. */
  previous: jsonb("previous").$type<Record<string, unknown>>(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  appliedAt: timestamp("applied_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  uniqueIndex("config_release_devices_release_device_unique").on(table.releaseId, table.deviceId),
  uniqueIndex("config_release_devices_open_unique").on(table.deviceId).where(sql`${table.status} in ('pending', 'sent')`),
  check("config_release_devices_status_check", sql`${table.status} in ('pending', 'sent', 'applied', 'failed', 'skipped', 'superseded', 'cancelled')`),
]);

export type ConfigRelease = typeof configReleasesTable.$inferSelect;
export type ConfigReleaseDevice = typeof configReleaseDevicesTable.$inferSelect;
