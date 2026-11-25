import { integer, pgTable, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

export const customerIdentityMergesTable = pgTable(
  "customer_identity_merges",
  {
    id: serial("id").primaryKey(),
    identityHash: text("identity_hash").notNull(),
    detachedCustomerId: integer("detached_customer_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "restrict" }),
    retainedCustomerId: integer("retained_customer_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("customer_identity_merges_identity_hash_unique").on(table.identityHash),
    uniqueIndex("customer_identity_merges_detached_customer_unique").on(table.detachedCustomerId),
  ],
);
