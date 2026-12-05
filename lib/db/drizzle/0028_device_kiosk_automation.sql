CREATE TABLE "device_credentials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"device_id" integer NOT NULL,
	"label" text,
	"token_prefix" text NOT NULL,
	"secret_hash" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"revoked_by" text
);
--> statement-breakpoint
CREATE TABLE "kiosk_credits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"public_code" text NOT NULL,
	"branch_id" integer NOT NULL,
	"visit_id" integer,
	"machine_session_id" uuid,
	"webhook_event_id" uuid,
	"amount" numeric(15, 2) NOT NULL,
	"customer_phone" text,
	"plate_number" text,
	"reason" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolved_by" text,
	CONSTRAINT "kiosk_credits_public_code_unique" UNIQUE("public_code"),
	CONSTRAINT "kiosk_credits_reason_check" CHECK ("kiosk_credits"."reason" in ('faulted', 'abandoned', 'late_payment', 'overpayment', 'underpayment', 'duplicate_payment')),
	CONSTRAINT "kiosk_credits_status_check" CHECK ("kiosk_credits"."status" in ('open', 'redeemed', 'refunded', 'void')),
	CONSTRAINT "kiosk_credits_amount_check" CHECK ("kiosk_credits"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "machine_commands" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"device_id" integer NOT NULL,
	"branch_id" integer NOT NULL,
	"command_type" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"message" text,
	"result" jsonb,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"sent_at" timestamp with time zone,
	"acknowledged_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	CONSTRAINT "machine_commands_status_check" CHECK ("machine_commands"."status" in ('queued', 'sent', 'acknowledged', 'verified', 'failed', 'rejected', 'expired'))
);
--> statement-breakpoint
CREATE TABLE "machine_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"device_id" integer NOT NULL,
	"branch_id" integer NOT NULL,
	"location_id" uuid NOT NULL,
	"bay_id" uuid,
	"visit_id" integer NOT NULL,
	"order_id" integer NOT NULL,
	"status" text DEFAULT 'pending_payment' NOT NULL,
	"service_code" text NOT NULL,
	"option_codes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"program_id" integer,
	"options_mask" integer DEFAULT 0 NOT NULL,
	"session_seq" integer,
	"create_idempotency_key" text NOT NULL,
	"local_session_id" text,
	"customer_phone" text,
	"rating" integer,
	"rated_at" timestamp with time zone,
	"payment_expires_at" timestamp with time zone NOT NULL,
	"paid_at" timestamp with time zone,
	"paid_amount" numeric(15, 2),
	"paid_method" text,
	"confirmed_by" text,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"last_step" text,
	"remaining_seconds" integer,
	"error_code" text,
	"counters" jsonb,
	"end_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "machine_sessions_status_check" CHECK ("machine_sessions"."status" in ('pending_payment', 'paid', 'washing', 'completed', 'faulted', 'abandoned', 'cancelled')),
	CONSTRAINT "machine_sessions_rating_check" CHECK ("machine_sessions"."rating" is null or "machine_sessions"."rating" between 1 and 5)
);
--> statement-breakpoint
CREATE TABLE "payment_intents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"machine_session_id" uuid NOT NULL,
	"visit_id" integer NOT NULL,
	"branch_id" integer NOT NULL,
	"provider" text NOT NULL,
	"provider_order_id" text NOT NULL,
	"provider_ref" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"amount" numeric(15, 2) NOT NULL,
	"qr_string" text,
	"deeplink" text,
	"idempotency_key" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"provider_response" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"paid_at" timestamp with time zone,
	CONSTRAINT "payment_intents_status_check" CHECK ("payment_intents"."status" in ('pending', 'paid', 'cancelled', 'expired', 'failed')),
	CONSTRAINT "payment_intents_provider_check" CHECK ("payment_intents"."provider" in ('momo', 'zalopay', 'vnpay'))
);
--> statement-breakpoint
CREATE TABLE "payment_webhook_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"provider_transaction_id" text NOT NULL,
	"account_number" text,
	"amount" numeric(15, 2) NOT NULL,
	"content" text DEFAULT '' NOT NULL,
	"transferred_at" timestamp with time zone,
	"direction" text DEFAULT 'in' NOT NULL,
	"match_status" text NOT NULL,
	"note" text,
	"visit_id" integer,
	"branch_id" integer,
	"branch_transaction_id" integer,
	"raw_payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "device_credentials" ADD CONSTRAINT "device_credentials_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kiosk_credits" ADD CONSTRAINT "kiosk_credits_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kiosk_credits" ADD CONSTRAINT "kiosk_credits_visit_id_wash_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."wash_visits"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kiosk_credits" ADD CONSTRAINT "kiosk_credits_machine_session_id_machine_sessions_id_fk" FOREIGN KEY ("machine_session_id") REFERENCES "public"."machine_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kiosk_credits" ADD CONSTRAINT "kiosk_credits_webhook_event_id_payment_webhook_events_id_fk" FOREIGN KEY ("webhook_event_id") REFERENCES "public"."payment_webhook_events"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_commands" ADD CONSTRAINT "machine_commands_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_commands" ADD CONSTRAINT "machine_commands_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_sessions" ADD CONSTRAINT "machine_sessions_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_sessions" ADD CONSTRAINT "machine_sessions_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_sessions" ADD CONSTRAINT "machine_sessions_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_sessions" ADD CONSTRAINT "machine_sessions_bay_id_location_bays_id_fk" FOREIGN KEY ("bay_id") REFERENCES "public"."location_bays"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_sessions" ADD CONSTRAINT "machine_sessions_visit_id_wash_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."wash_visits"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_sessions" ADD CONSTRAINT "machine_sessions_order_id_wash_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."wash_orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_intents" ADD CONSTRAINT "payment_intents_machine_session_id_machine_sessions_id_fk" FOREIGN KEY ("machine_session_id") REFERENCES "public"."machine_sessions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_intents" ADD CONSTRAINT "payment_intents_visit_id_wash_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."wash_visits"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_intents" ADD CONSTRAINT "payment_intents_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_webhook_events" ADD CONSTRAINT "payment_webhook_events_visit_id_wash_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."wash_visits"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_webhook_events" ADD CONSTRAINT "payment_webhook_events_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_webhook_events" ADD CONSTRAINT "payment_webhook_events_branch_transaction_id_branch_transactions_id_fk" FOREIGN KEY ("branch_transaction_id") REFERENCES "public"."branch_transactions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "device_credentials_device_idx" ON "device_credentials" USING btree ("device_id");--> statement-breakpoint
CREATE INDEX "kiosk_credits_branch_status_idx" ON "kiosk_credits" USING btree ("branch_id","status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "kiosk_credits_session_reason_unique" ON "kiosk_credits" USING btree ("machine_session_id","reason") WHERE "kiosk_credits"."machine_session_id" is not null and "kiosk_credits"."reason" in ('faulted', 'abandoned');--> statement-breakpoint
CREATE UNIQUE INDEX "kiosk_credits_webhook_unique" ON "kiosk_credits" USING btree ("webhook_event_id") WHERE "kiosk_credits"."webhook_event_id" is not null;--> statement-breakpoint
CREATE INDEX "machine_commands_device_status_idx" ON "machine_commands" USING btree ("device_id","status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "machine_sessions_visit_unique" ON "machine_sessions" USING btree ("visit_id");--> statement-breakpoint
CREATE UNIQUE INDEX "machine_sessions_create_idempotency_unique" ON "machine_sessions" USING btree ("device_id","create_idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "machine_sessions_device_open_unique" ON "machine_sessions" USING btree ("device_id") WHERE "machine_sessions"."status" in ('pending_payment', 'paid', 'washing');--> statement-breakpoint
CREATE INDEX "machine_sessions_branch_created_idx" ON "machine_sessions" USING btree ("branch_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_intents_provider_order_unique" ON "payment_intents" USING btree ("provider","provider_order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_intents_session_idempotency_unique" ON "payment_intents" USING btree ("machine_session_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "payment_intents_session_status_idx" ON "payment_intents" USING btree ("machine_session_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_webhook_events_provider_tx_unique" ON "payment_webhook_events" USING btree ("provider","provider_transaction_id");--> statement-breakpoint
CREATE INDEX "payment_webhook_events_match_created_idx" ON "payment_webhook_events" USING btree ("match_status","created_at");--> statement-breakpoint
CREATE INDEX "payment_webhook_events_visit_idx" ON "payment_webhook_events" USING btree ("visit_id");