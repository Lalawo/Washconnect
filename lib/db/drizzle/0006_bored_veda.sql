CREATE TABLE "payment_receipt_attachments" (
	"id" serial PRIMARY KEY NOT NULL,
	"payment_receipt_id" integer NOT NULL,
	"object_path" text NOT NULL,
	"original_name" text NOT NULL,
	"content_type" text NOT NULL,
	"size" integer NOT NULL,
	"uploaded_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "payment_receipt_attachments" ADD CONSTRAINT "payment_receipt_attachments_payment_receipt_id_payment_receipts_id_fk" FOREIGN KEY ("payment_receipt_id") REFERENCES "public"."payment_receipts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payment_receipt_attachments_object_path_unique" ON "payment_receipt_attachments" USING btree ("object_path");--> statement-breakpoint
CREATE INDEX "payment_receipt_attachments_receipt_created_idx" ON "payment_receipt_attachments" USING btree ("payment_receipt_id","created_at");