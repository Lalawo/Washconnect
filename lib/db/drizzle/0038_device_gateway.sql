ALTER TABLE "devices" ADD COLUMN "gateway_device_id" integer;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "simulated" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "live_state" jsonb;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_gateway_device_id_devices_id_fk" FOREIGN KEY ("gateway_device_id") REFERENCES "public"."devices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "devices_gateway_idx" ON "devices" USING btree ("gateway_device_id");--> statement-breakpoint
INSERT INTO "communication_protocols" ("code", "name", "transport", "description", "sort_order") VALUES
  ('WC_MCU', 'WashConnect MCU', 'ethernet', 'Giao thức WC-MCU/1 cho MCU Ethernet tự phát triển.', 25) ON CONFLICT DO NOTHING;
