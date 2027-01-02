CREATE TABLE "franchise_location_milestones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"proposal_id" uuid NOT NULL,
	"name" text NOT NULL,
	"planned_date" date NOT NULL,
	"status" text DEFAULT 'planned' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "franchise_location_milestones_status_check" CHECK ("franchise_location_milestones"."status" in ('planned', 'in_progress', 'completed'))
);
--> statement-breakpoint
CREATE TABLE "franchise_location_proposal_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"proposal_id" uuid NOT NULL,
	"actor_id" uuid,
	"action" text NOT NULL,
	"before_data" jsonb,
	"after_data" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "franchise_location_proposals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_id" uuid NOT NULL,
	"location_id" uuid,
	"location_name" text NOT NULL,
	"address" text NOT NULL,
	"province_id" uuid NOT NULL,
	"district_id" uuid,
	"ward_id" uuid,
	"planned_opening_date" date NOT NULL,
	"status" text DEFAULT 'submitted' NOT NULL,
	"proposal_notes" text DEFAULT '' NOT NULL,
	"review_notes" text DEFAULT '' NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reviewed_at" timestamp with time zone,
	"reviewed_by" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "franchise_location_proposals_status_check" CHECK ("franchise_location_proposals"."status" in ('submitted', 'needs_information', 'approved', 'rejected')),
	CONSTRAINT "franchise_location_proposals_district_required_for_ward_check" CHECK ("franchise_location_proposals"."ward_id" is null or "franchise_location_proposals"."district_id" is not null)
);
--> statement-breakpoint
ALTER TABLE "franchise_location_milestones" ADD CONSTRAINT "franchise_location_milestones_proposal_id_franchise_location_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."franchise_location_proposals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_location_milestones" ADD CONSTRAINT "franchise_location_milestones_updated_by_app_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_location_proposal_events" ADD CONSTRAINT "franchise_location_proposal_events_proposal_id_franchise_location_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."franchise_location_proposals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_location_proposal_events" ADD CONSTRAINT "franchise_location_proposal_events_actor_id_app_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD CONSTRAINT "franchise_location_proposals_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD CONSTRAINT "franchise_location_proposals_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD CONSTRAINT "franchise_location_proposals_province_id_provinces_id_fk" FOREIGN KEY ("province_id") REFERENCES "public"."provinces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD CONSTRAINT "franchise_location_proposals_reviewed_by_app_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD CONSTRAINT "franchise_location_proposals_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD CONSTRAINT "franchise_location_proposals_district_province_fk" FOREIGN KEY ("district_id","province_id") REFERENCES "public"."districts"("id","province_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_location_proposals" ADD CONSTRAINT "franchise_location_proposals_ward_district_fk" FOREIGN KEY ("ward_id","district_id") REFERENCES "public"."wards"("id","district_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "franchise_location_milestones_proposal_date_idx" ON "franchise_location_milestones" USING btree ("proposal_id","planned_date");--> statement-breakpoint
CREATE INDEX "franchise_location_proposal_events_proposal_created_idx" ON "franchise_location_proposal_events" USING btree ("proposal_id","created_at");--> statement-breakpoint
CREATE INDEX "franchise_location_proposals_partner_status_idx" ON "franchise_location_proposals" USING btree ("partner_id","status","created_at");--> statement-breakpoint
CREATE INDEX "franchise_location_proposals_province_status_idx" ON "franchise_location_proposals" USING btree ("province_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "franchise_location_proposals_location_unique" ON "franchise_location_proposals" USING btree ("location_id");