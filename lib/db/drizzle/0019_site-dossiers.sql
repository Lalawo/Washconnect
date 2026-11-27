CREATE TABLE "site_costs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dossier_id" uuid NOT NULL,
	"title" text NOT NULL,
	"category" text NOT NULL,
	"planned_amount" bigint NOT NULL,
	"actual_amount" bigint NOT NULL,
	"milestone_id" uuid,
	"notes" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"review_note" text DEFAULT '' NOT NULL,
	"created_by" uuid,
	"reviewed_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_costs_amount_check" CHECK ("site_costs"."planned_amount" between 0 and 1000000000000 and "site_costs"."actual_amount" between 0 and 1000000000000),
	CONSTRAINT "site_costs_status_check" CHECK ("site_costs"."status" in ('draft','submitted','approved','rejected')),
	CONSTRAINT "site_costs_category_check" CHECK ("site_costs"."category" in ('land','legal','construction','equipment','technology','staffing','other')),
	CONSTRAINT "site_costs_version_check" CHECK ("site_costs"."version" > 0)
);
--> statement-breakpoint
CREATE TABLE "site_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dossier_id" uuid NOT NULL,
	"name" text NOT NULL,
	"content_type" text NOT NULL,
	"size" integer NOT NULL,
	"category" text NOT NULL,
	"milestone_id" uuid,
	"object_path" text NOT NULL,
	"status" text DEFAULT 'uploading' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"review_note" text DEFAULT '' NOT NULL,
	"created_by" uuid NOT NULL,
	"reviewed_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_documents_object_path_unique" UNIQUE("object_path"),
	CONSTRAINT "site_documents_size_check" CHECK ("site_documents"."size" between 1 and 10485760),
	CONSTRAINT "site_documents_type_check" CHECK ("site_documents"."content_type" in ('application/pdf','image/jpeg','image/png')),
	CONSTRAINT "site_documents_category_check" CHECK ("site_documents"."category" in ('legal','construction','quotation','permit','other')),
	CONSTRAINT "site_documents_status_check" CHECK ("site_documents"."status" in ('uploading','submitted','approved','rejected')),
	CONSTRAINT "site_documents_version_check" CHECK ("site_documents"."version" > 0)
);
--> statement-breakpoint
CREATE TABLE "site_dossier_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dossier_id" uuid NOT NULL,
	"entity_id" text NOT NULL,
	"actor_id" uuid,
	"action" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"before_data" jsonb,
	"after_data" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_dossiers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_id" uuid NOT NULL,
	"proposal_id" uuid,
	"location_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_dossiers_target_check" CHECK ("site_dossiers"."proposal_id" is not null or "site_dossiers"."location_id" is not null)
);
--> statement-breakpoint
ALTER TABLE "site_costs" ADD CONSTRAINT "site_costs_dossier_id_site_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."site_dossiers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_costs" ADD CONSTRAINT "site_costs_milestone_id_franchise_location_milestones_id_fk" FOREIGN KEY ("milestone_id") REFERENCES "public"."franchise_location_milestones"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_costs" ADD CONSTRAINT "site_costs_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_costs" ADD CONSTRAINT "site_costs_reviewed_by_app_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_documents" ADD CONSTRAINT "site_documents_dossier_id_site_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."site_dossiers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_documents" ADD CONSTRAINT "site_documents_milestone_id_franchise_location_milestones_id_fk" FOREIGN KEY ("milestone_id") REFERENCES "public"."franchise_location_milestones"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_documents" ADD CONSTRAINT "site_documents_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_documents" ADD CONSTRAINT "site_documents_reviewed_by_app_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_dossier_events" ADD CONSTRAINT "site_dossier_events_dossier_id_site_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."site_dossiers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_dossier_events" ADD CONSTRAINT "site_dossier_events_actor_id_app_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_dossiers" ADD CONSTRAINT "site_dossiers_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_dossiers" ADD CONSTRAINT "site_dossiers_proposal_id_franchise_location_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."franchise_location_proposals"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_dossiers" ADD CONSTRAINT "site_dossiers_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_dossiers" ADD CONSTRAINT "site_dossiers_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "site_costs_dossier_idx" ON "site_costs" USING btree ("dossier_id");--> statement-breakpoint
CREATE INDEX "site_documents_dossier_idx" ON "site_documents" USING btree ("dossier_id");--> statement-breakpoint
CREATE INDEX "site_dossier_events_dossier_created_idx" ON "site_dossier_events" USING btree ("dossier_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "site_dossiers_proposal_unique" ON "site_dossiers" USING btree ("proposal_id") WHERE "site_dossiers"."proposal_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "site_dossiers_location_unique" ON "site_dossiers" USING btree ("location_id") WHERE "site_dossiers"."location_id" is not null;--> statement-breakpoint
CREATE INDEX "site_dossiers_partner_idx" ON "site_dossiers" USING btree ("partner_id");