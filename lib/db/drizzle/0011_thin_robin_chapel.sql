ALTER TABLE "users" ADD COLUMN "merged_into_customer_id" integer;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "merged_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "vehicles" ADD COLUMN "merged_into_vehicle_id" integer;--> statement-breakpoint
ALTER TABLE "vehicles" ADD COLUMN "merged_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_merged_into_customer_id_users_id_fk" FOREIGN KEY ("merged_into_customer_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_merged_into_vehicle_id_vehicles_id_fk" FOREIGN KEY ("merged_into_vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_cannot_merge_into_self" CHECK ("users"."merged_into_customer_id" is null or "users"."merged_into_customer_id" <> "users"."id");--> statement-breakpoint
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_cannot_merge_into_self" CHECK ("vehicles"."merged_into_vehicle_id" is null or "vehicles"."merged_into_vehicle_id" <> "vehicles"."id");