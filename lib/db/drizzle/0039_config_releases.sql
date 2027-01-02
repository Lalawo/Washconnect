CREATE TABLE "config_release_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"release_id" uuid NOT NULL,
	"device_id" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"message" text DEFAULT '' NOT NULL,
	"previous" jsonb,
	"sent_at" timestamp with time zone,
	"applied_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "config_release_devices_status_check" CHECK ("config_release_devices"."status" in ('pending', 'sent', 'applied', 'failed', 'skipped', 'superseded', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "config_releases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version" integer GENERATED ALWAYS AS IDENTITY (sequence name "config_releases_version_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"settings" jsonb NOT NULL,
	"target" jsonb NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_by" uuid,
	"published_by" uuid,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "config_releases_status_check" CHECK ("config_releases"."status" in ('draft', 'published', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "sync_state" jsonb;--> statement-breakpoint
ALTER TABLE "config_release_devices" ADD CONSTRAINT "config_release_devices_release_id_config_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."config_releases"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "config_release_devices" ADD CONSTRAINT "config_release_devices_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "config_releases" ADD CONSTRAINT "config_releases_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "config_releases" ADD CONSTRAINT "config_releases_published_by_app_users_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "config_release_devices_release_device_unique" ON "config_release_devices" USING btree ("release_id","device_id");--> statement-breakpoint
CREATE UNIQUE INDEX "config_release_devices_open_unique" ON "config_release_devices" USING btree ("device_id") WHERE "config_release_devices"."status" in ('pending', 'sent');--> statement-breakpoint
CREATE UNIQUE INDEX "config_releases_version_unique" ON "config_releases" USING btree ("version");