CREATE TABLE "customer_addresses" (
	"id" serial PRIMARY KEY NOT NULL,
	"customer_id" integer NOT NULL,
	"address_type" text NOT NULL,
	"label" text DEFAULT '' NOT NULL,
	"recipient_name" text DEFAULT '' NOT NULL,
	"recipient_phone" text DEFAULT '' NOT NULL,
	"address_line" text NOT NULL,
	"ward" text DEFAULT '' NOT NULL,
	"district" text DEFAULT '' NOT NULL,
	"province" text DEFAULT '' NOT NULL,
	"postal_code" text DEFAULT '' NOT NULL,
	"country" text DEFAULT 'Việt Nam' NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_addresses_type_check" CHECK ("customer_addresses"."address_type" in ('home', 'billing', 'work', 'other'))
);
--> statement-breakpoint
CREATE TABLE "customer_consents" (
	"id" serial PRIMARY KEY NOT NULL,
	"customer_id" integer NOT NULL,
	"purpose" text NOT NULL,
	"policy_version" text NOT NULL,
	"decision" text NOT NULL,
	"source" text NOT NULL,
	"actor_id" text NOT NULL,
	"previous_consent_id" integer,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_consents_decision_check" CHECK ("customer_consents"."decision" in ('granted', 'denied', 'withdrawn'))
);
--> statement-breakpoint
ALTER TABLE "customer_addresses" ADD CONSTRAINT "customer_addresses_customer_id_users_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_consents" ADD CONSTRAINT "customer_consents_customer_id_users_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_consents" ADD CONSTRAINT "customer_consents_previous_consent_id_customer_consents_id_fk" FOREIGN KEY ("previous_consent_id") REFERENCES "public"."customer_consents"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "customer_addresses_customer_idx" ON "customer_addresses" USING btree ("customer_id","address_type");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_addresses_default_unique" ON "customer_addresses" USING btree ("customer_id","address_type") WHERE "customer_addresses"."is_default" = true;--> statement-breakpoint
CREATE INDEX "customer_consents_customer_purpose_time_idx" ON "customer_consents" USING btree ("customer_id","purpose","occurred_at");--> statement-breakpoint
CREATE INDEX "customer_consents_previous_idx" ON "customer_consents" USING btree ("previous_consent_id");