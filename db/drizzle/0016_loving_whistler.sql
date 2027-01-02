CREATE TABLE "site_development_task_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"task_id" uuid NOT NULL,
	"actor_id" uuid,
	"action" text NOT NULL,
	"before_data" jsonb,
	"after_data" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_development_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_id" uuid NOT NULL,
	"proposal_id" uuid,
	"location_id" uuid,
	"task_type" text NOT NULL,
	"code" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'not_started' NOT NULL,
	"priority" text DEFAULT 'normal' NOT NULL,
	"required" boolean DEFAULT true NOT NULL,
	"assigned_to_name" text DEFAULT '' NOT NULL,
	"due_date" date,
	"completed_at" timestamp with time zone,
	"completion_note" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_development_tasks_target_check" CHECK ("site_development_tasks"."proposal_id" is not null or "site_development_tasks"."location_id" is not null),
	CONSTRAINT "site_development_tasks_type_check" CHECK ("site_development_tasks"."task_type" in ('development', 'launch_checklist')),
	CONSTRAINT "site_development_tasks_status_check" CHECK ("site_development_tasks"."status" in ('not_started', 'in_progress', 'blocked', 'completed', 'cancelled')),
	CONSTRAINT "site_development_tasks_priority_check" CHECK ("site_development_tasks"."priority" in ('low', 'normal', 'high', 'urgent')),
	CONSTRAINT "site_development_tasks_sort_order_check" CHECK ("site_development_tasks"."sort_order" >= 0)
);
--> statement-breakpoint
ALTER TABLE "site_development_task_events" ADD CONSTRAINT "site_development_task_events_task_id_site_development_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."site_development_tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_development_task_events" ADD CONSTRAINT "site_development_task_events_actor_id_app_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_development_tasks" ADD CONSTRAINT "site_development_tasks_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_development_tasks" ADD CONSTRAINT "site_development_tasks_proposal_id_franchise_location_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."franchise_location_proposals"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_development_tasks" ADD CONSTRAINT "site_development_tasks_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_development_tasks" ADD CONSTRAINT "site_development_tasks_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_development_tasks" ADD CONSTRAINT "site_development_tasks_updated_by_app_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "site_development_task_events_task_created_idx" ON "site_development_task_events" USING btree ("task_id","created_at");--> statement-breakpoint
CREATE INDEX "site_development_tasks_partner_status_due_idx" ON "site_development_tasks" USING btree ("partner_id","status","due_date");--> statement-breakpoint
CREATE INDEX "site_development_tasks_location_type_idx" ON "site_development_tasks" USING btree ("location_id","task_type","sort_order");--> statement-breakpoint
CREATE INDEX "site_development_tasks_proposal_type_idx" ON "site_development_tasks" USING btree ("proposal_id","task_type","sort_order");--> statement-breakpoint
CREATE UNIQUE INDEX "site_development_tasks_location_code_unique" ON "site_development_tasks" USING btree ("location_id","task_type","code") WHERE "site_development_tasks"."location_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "site_development_tasks_proposal_code_unique" ON "site_development_tasks" USING btree ("proposal_id","task_type","code") WHERE "site_development_tasks"."proposal_id" is not null;