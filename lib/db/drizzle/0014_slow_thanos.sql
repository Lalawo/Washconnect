ALTER TABLE "locations" ADD COLUMN "google_maps_url" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "contact_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "contact_phone" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "contact_email" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD COLUMN "google_maps_url" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD COLUMN "contact_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD COLUMN "contact_phone" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD COLUMN "contact_email" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD COLUMN "wash_model_id" uuid;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD CONSTRAINT "franchise_location_proposals_wash_model_id_wash_models_id_fk" FOREIGN KEY ("wash_model_id") REFERENCES "public"."wash_models"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "franchise_location_proposals_wash_model_idx" ON "franchise_location_proposals" USING btree ("wash_model_id","status");