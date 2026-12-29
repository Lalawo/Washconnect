ALTER TABLE "machine_sessions" DROP CONSTRAINT "machine_sessions_status_check";--> statement-breakpoint
ALTER TABLE "machine_sessions" ADD COLUMN "kiosk_device_id" integer;--> statement-breakpoint
ALTER TABLE "machine_sessions" ADD COLUMN "ticket_no" integer;--> statement-breakpoint
ALTER TABLE "machine_sessions" ADD COLUMN "queued_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "machine_sessions" ADD COLUMN "called_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "machine_sessions" ADD COLUMN "missed_calls" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "machine_sessions" ADD COLUMN "planned_seconds" integer;--> statement-breakpoint
ALTER TABLE "machine_sessions" ADD CONSTRAINT "machine_sessions_kiosk_device_id_devices_id_fk" FOREIGN KEY ("kiosk_device_id") REFERENCES "public"."devices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "machine_sessions_station_queue_idx" ON "machine_sessions" USING btree ("location_id","queued_at") WHERE "machine_sessions"."kiosk_device_id" is not null and "machine_sessions"."status" in ('pending_payment', 'paid', 'queued', 'washing');--> statement-breakpoint
ALTER TABLE "machine_sessions" ADD CONSTRAINT "machine_sessions_status_check" CHECK ("machine_sessions"."status" in ('pending_payment', 'paid', 'queued', 'washing', 'completed', 'faulted', 'abandoned', 'cancelled'));