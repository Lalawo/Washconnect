CREATE TABLE "vehicle_classification_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"device_id" integer,
	"external_event_id" text NOT NULL,
	"anpr_event_id" uuid,
	"bay_id" uuid,
	"lane_code" text,
	"engine_code" text NOT NULL,
	"simulated" boolean DEFAULT false NOT NULL,
	"label" text NOT NULL,
	"vehicle_type_code" text,
	"confidence" integer NOT NULL,
	"status" text NOT NULL,
	"image_path" text,
	"captured_at" timestamp with time zone NOT NULL,
	"confirmed_type_code" text,
	"confirmed_source" text,
	"confirmed_by" uuid,
	"confirmed_at" timestamp with time zone,
	"note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vehicle_classification_results_confidence_check" CHECK ("vehicle_classification_results"."confidence" between 0 and 100),
	CONSTRAINT "vehicle_classification_results_status_check" CHECK ("vehicle_classification_results"."status" in ('recognized', 'needs_confirmation', 'unmapped', 'confirmed')),
	CONSTRAINT "vehicle_classification_results_confirmed_check" CHECK (("vehicle_classification_results"."confirmed_type_code" is null) = ("vehicle_classification_results"."confirmed_source" is null) and ("vehicle_classification_results"."confirmed_source" is null or "vehicle_classification_results"."confirmed_source" in ('customer', 'staff')))
);
--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "software_version" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "wash_visits" ADD COLUMN "vehicle_type_code" text;--> statement-breakpoint
ALTER TABLE "anpr_events" ADD COLUMN "image_path" text;--> statement-breakpoint
ALTER TABLE "vehicle_classification_results" ADD CONSTRAINT "vehicle_classification_results_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_classification_results" ADD CONSTRAINT "vehicle_classification_results_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_classification_results" ADD CONSTRAINT "vehicle_classification_results_vehicle_type_code_vehicle_types_type_code_fk" FOREIGN KEY ("vehicle_type_code") REFERENCES "public"."vehicle_types"("type_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_classification_results" ADD CONSTRAINT "vehicle_classification_results_confirmed_type_code_vehicle_types_type_code_fk" FOREIGN KEY ("confirmed_type_code") REFERENCES "public"."vehicle_types"("type_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_classification_results" ADD CONSTRAINT "vehicle_classification_results_confirmed_by_app_users_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_classification_results" ADD CONSTRAINT "vehicle_classification_results_event_location_fk" FOREIGN KEY ("anpr_event_id","location_id") REFERENCES "public"."anpr_events"("id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "vehicle_classification_results_external_unique" ON "vehicle_classification_results" USING btree ("device_id","external_event_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vehicle_classification_results_anpr_unique" ON "vehicle_classification_results" USING btree ("anpr_event_id") WHERE "vehicle_classification_results"."anpr_event_id" is not null;--> statement-breakpoint
CREATE INDEX "vehicle_classification_results_location_idx" ON "vehicle_classification_results" USING btree ("location_id","status","captured_at");--> statement-breakpoint
ALTER TABLE "wash_visits" ADD CONSTRAINT "wash_visits_vehicle_type_code_vehicle_types_type_code_fk" FOREIGN KEY ("vehicle_type_code") REFERENCES "public"."vehicle_types"("type_code") ON DELETE restrict ON UPDATE no action;