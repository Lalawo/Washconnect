import { createInsertSchema } from "drizzle-zod";
import { index, integer, pgTable, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { paymentReceiptsTable } from "./commerce";

export const paymentReceiptAttachmentsTable = pgTable(
  "payment_receipt_attachments",
  {
    id: serial("id").primaryKey(),
    paymentReceiptId: integer("payment_receipt_id")
      .notNull()
      .references(() => paymentReceiptsTable.id, { onDelete: "restrict" }),
    objectPath: text("object_path").notNull(),
    originalName: text("original_name").notNull(),
    contentType: text("content_type").notNull(),
    size: integer("size").notNull(),
    uploadedBy: text("uploaded_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("payment_receipt_attachments_object_path_unique").on(table.objectPath),
    index("payment_receipt_attachments_receipt_created_idx").on(table.paymentReceiptId, table.createdAt),
  ],
);

export const insertPaymentReceiptAttachmentSchema = createInsertSchema(paymentReceiptAttachmentsTable);
export type InsertPaymentReceiptAttachment = typeof paymentReceiptAttachmentsTable.$inferInsert;
export type PaymentReceiptAttachment = typeof paymentReceiptAttachmentsTable.$inferSelect;
