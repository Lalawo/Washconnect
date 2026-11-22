CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"clerk_user_id" text,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"email" text,
	"password_hash" text NOT NULL,
	"role" text DEFAULT 'customer' NOT NULL,
	"customer_type" text DEFAULT 'individual' NOT NULL,
	"membership_tier" text DEFAULT 'bronze' NOT NULL,
	"wallet_balance" numeric(15, 2) DEFAULT '0' NOT NULL,
	"points" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_phone_unique" UNIQUE("phone")
);
--> statement-breakpoint
CREATE TABLE "branches" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"address" text NOT NULL,
	"district" text,
	"status" text DEFAULT 'open' NOT NULL,
	"total_boxes" integer DEFAULT 0 NOT NULL,
	"available_boxes" integer DEFAULT 0 NOT NULL,
	"lat" numeric(10, 7),
	"lng" numeric(10, 7),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wash_boxes" (
	"id" serial PRIMARY KEY NOT NULL,
	"box_code" text NOT NULL,
	"branch_id" integer NOT NULL,
	"box_type" text DEFAULT 'unclassified' NOT NULL,
	"status" text DEFAULT 'available' NOT NULL,
	"current_session_id" integer,
	"current_mode" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wash_sessions" (
	"id" serial PRIMARY KEY NOT NULL,
	"box_id" integer NOT NULL,
	"box_code" text NOT NULL,
	"user_id" integer,
	"plate_number" text,
	"status" text DEFAULT 'active' NOT NULL,
	"current_mode" text,
	"start_time" timestamp with time zone DEFAULT now() NOT NULL,
	"end_time" timestamp with time zone,
	"duration_seconds" integer DEFAULT 0 NOT NULL,
	"total_amount" numeric(15, 2) DEFAULT '0' NOT NULL,
	"remaining_balance" numeric(15, 2) DEFAULT '0' NOT NULL,
	"pressure" numeric(6, 2),
	"water_temp" numeric(5, 2),
	"water_flow" numeric(6, 2),
	"chemical_level" numeric(5, 2),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_steps" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"name_vi" text NOT NULL,
	"code" text NOT NULL,
	"device_code" text NOT NULL,
	"price_per_minute" numeric(10, 2) DEFAULT '0' NOT NULL,
	"sequence" integer NOT NULL,
	"icon" text,
	"description" text,
	CONSTRAINT "service_steps_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "device_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"device_id" integer NOT NULL,
	"branch_id" integer NOT NULL,
	"event_type" text NOT NULL,
	"severity" text DEFAULT 'info' NOT NULL,
	"message" text NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"source" text DEFAULT 'system' NOT NULL,
	"simulated" boolean DEFAULT false NOT NULL,
	"idempotency_key" text,
	"actor_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "device_maintenance" (
	"id" serial PRIMARY KEY NOT NULL,
	"device_id" integer NOT NULL,
	"branch_id" integer NOT NULL,
	"maintenance_type" text DEFAULT 'preventive' NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"scheduled_at" timestamp with time zone NOT NULL,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "devices" (
	"id" serial PRIMARY KEY NOT NULL,
	"branch_id" integer NOT NULL,
	"box_id" integer,
	"device_type" text NOT NULL,
	"iot_topic" text NOT NULL,
	"status" text DEFAULT 'online' NOT NULL,
	"last_online" timestamp with time zone,
	"pressure" numeric(6, 2),
	"temperature" numeric(5, 2),
	"flow_rate" numeric(6, 2),
	"manufacturer" text DEFAULT '' NOT NULL,
	"model" text DEFAULT '' NOT NULL,
	"serial_number" text,
	"firmware_version" text DEFAULT '' NOT NULL,
	"installed_at" timestamp with time zone,
	"configuration" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "transactions" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"type" text NOT NULL,
	"amount" numeric(15, 2) NOT NULL,
	"description" text,
	"actor_id" text,
	"idempotency_key" text,
	"balance_after" numeric(15, 2),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "memberships" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"card_number" text,
	"tier" text DEFAULT 'bronze' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"points" integer DEFAULT 0 NOT NULL,
	"total_washes" integer DEFAULT 0 NOT NULL,
	"covered_vehicle_types" text[] DEFAULT ARRAY['motorcycle', 'car', 'commercial']::text[] NOT NULL,
	"covered_modes" text[] DEFAULT ARRAY['manual', 'self', 'automatic']::text[] NOT NULL,
	"expiry_date" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memberships_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "alerts" (
	"id" serial PRIMARY KEY NOT NULL,
	"level" text DEFAULT 'info' NOT NULL,
	"message" text NOT NULL,
	"branch_name" text,
	"device_type" text,
	"resolved" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "incident_activity" (
	"id" serial PRIMARY KEY NOT NULL,
	"incident_id" integer NOT NULL,
	"event_type" text NOT NULL,
	"from_value" text,
	"to_value" text,
	"reason" text DEFAULT '' NOT NULL,
	"actor_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "incident_comments" (
	"id" serial PRIMARY KEY NOT NULL,
	"incident_id" integer NOT NULL,
	"author_id" uuid NOT NULL,
	"content" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "incident_evidence" (
	"id" serial PRIMARY KEY NOT NULL,
	"incident_id" integer NOT NULL,
	"url" text NOT NULL,
	"label" text DEFAULT 'Chứng cứ' NOT NULL,
	"added_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "incident_tickets" (
	"id" serial PRIMARY KEY NOT NULL,
	"ticket_no" text NOT NULL,
	"branch_id" integer,
	"organization_id" uuid,
	"partner_id" uuid,
	"brand_id" uuid,
	"location_id" uuid,
	"source_type" text NOT NULL,
	"source_id" text,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"severity" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"reporter_id" uuid NOT NULL,
	"assignee_id" uuid,
	"sla_due_at" timestamp with time zone NOT NULL,
	"resolution_reason" text,
	"closed_at" timestamp with time zone,
	"closed_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "incident_tickets_ticket_no_unique" UNIQUE("ticket_no")
);
--> statement-breakpoint
CREATE TABLE "vehicles" (
	"id" serial PRIMARY KEY NOT NULL,
	"customer_id" integer NOT NULL,
	"plate_number" text NOT NULL,
	"vehicle_type" text DEFAULT 'motorcycle' NOT NULL,
	"brand" text,
	"model" text,
	"color" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wash_orders" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" text NOT NULL,
	"visit_id" integer NOT NULL,
	"membership_id" integer,
	"customer_package_id" integer,
	"services" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"total_amount" numeric(12, 2) DEFAULT '0' NOT NULL,
	"payment_method" text NOT NULL,
	"payment_status" text DEFAULT 'unpaid' NOT NULL,
	"package_held" boolean DEFAULT false NOT NULL,
	"confirmed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wash_orders_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
CREATE TABLE "wash_visit_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"visit_id" integer NOT NULL,
	"event_type" text NOT NULL,
	"message" text NOT NULL,
	"actor_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wash_visits" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" text NOT NULL,
	"branch_id" integer NOT NULL,
	"plate_number" text NOT NULL,
	"detected_plate" text,
	"confidence" integer DEFAULT 100 NOT NULL,
	"lane" text NOT NULL,
	"vehicle_type" text NOT NULL,
	"customer_name" text NOT NULL,
	"customer_kind" text NOT NULL,
	"customer_id" integer,
	"vehicle_id" integer,
	"wash_mode" text NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"handover_confirmed" boolean DEFAULT false NOT NULL,
	"rework_count" integer DEFAULT 0 NOT NULL,
	"arrived_at" timestamp with time zone DEFAULT now() NOT NULL,
	"exited_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wash_visits_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
CREATE TABLE "wash_services" (
	"id" serial PRIMARY KEY NOT NULL,
	"branch_id" integer,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"price" numeric(12, 2) DEFAULT '0' NOT NULL,
	"vehicle_types" text[] DEFAULT ARRAY['car']::text[] NOT NULL,
	"modes" text[] DEFAULT ARRAY['manual']::text[] NOT NULL,
	"pricing_rules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "brands" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"brand_code" text NOT NULL,
	"brand_name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "brands_brand_code_unique" UNIQUE("brand_code")
);
--> statement-breakpoint
CREATE TABLE "locations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_id" uuid,
	"brand_id" uuid,
	"province_id" uuid,
	"legacy_branch_id" integer,
	"location_code" text NOT NULL,
	"location_name" text NOT NULL,
	"address" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'unassigned' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_code" text NOT NULL,
	"organization_name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organizations_organization_code_unique" UNIQUE("organization_code")
);
--> statement-breakpoint
CREATE TABLE "partner_brands" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_id" uuid NOT NULL,
	"brand_id" uuid NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "partners" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"partner_code" text NOT NULL,
	"partner_name" text NOT NULL,
	"contact_name" text DEFAULT '' NOT NULL,
	"contact_email" text DEFAULT '' NOT NULL,
	"contact_phone" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "partners_partner_code_unique" UNIQUE("partner_code")
);
--> statement-breakpoint
CREATE TABLE "provinces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"region_id" uuid NOT NULL,
	"province_code" text NOT NULL,
	"province_name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "provinces_province_code_unique" UNIQUE("province_code")
);
--> statement-breakpoint
CREATE TABLE "regions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"region_code" text NOT NULL,
	"region_name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "regions_region_code_unique" UNIQUE("region_code")
);
--> statement-breakpoint
CREATE TABLE "app_users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clerk_user_id" text NOT NULL,
	"email" text NOT NULL,
	"display_name" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_users_clerk_user_id_unique" UNIQUE("clerk_user_id")
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"portal_type" text NOT NULL,
	"organization_id" uuid,
	"partner_id" uuid,
	"brand_id" uuid,
	"location_id" uuid,
	"action" text NOT NULL,
	"module" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"before_data" jsonb,
	"after_data" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "permissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"permission_code" text NOT NULL,
	"module" text NOT NULL,
	"action" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "permissions_permission_code_unique" UNIQUE("permission_code")
);
--> statement-breakpoint
CREATE TABLE "role_permissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"role_id" uuid NOT NULL,
	"permission_id" uuid NOT NULL,
	"allowed" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"role_code" text NOT NULL,
	"role_name" text NOT NULL,
	"portal_type" text NOT NULL,
	"scope_type" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "roles_role_code_unique" UNIQUE("role_code")
);
--> statement-breakpoint
CREATE TABLE "user_data_scopes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"scope_type" text NOT NULL,
	"scope_id" uuid,
	"access_level" text DEFAULT 'view' NOT NULL,
	"effective_from" timestamp with time zone DEFAULT now() NOT NULL,
	"effective_to" timestamp with time zone,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_role_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"role_id" uuid NOT NULL,
	"effective_from" timestamp with time zone DEFAULT now() NOT NULL,
	"effective_to" timestamp with time zone,
	"status" text DEFAULT 'active' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customer_business_departments" (
	"id" serial PRIMARY KEY NOT NULL,
	"business_id" integer NOT NULL,
	"department_name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customer_business_locations" (
	"id" serial PRIMARY KEY NOT NULL,
	"business_id" integer NOT NULL,
	"location_name" text NOT NULL,
	"address" text NOT NULL,
	"contact_name" text DEFAULT '' NOT NULL,
	"contact_phone" text DEFAULT '' NOT NULL,
	"linked_branch_id" integer,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customer_business_members" (
	"id" serial PRIMARY KEY NOT NULL,
	"business_id" integer NOT NULL,
	"customer_id" integer NOT NULL,
	"department_id" integer,
	"member_role" text DEFAULT 'driver' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"effective_from" timestamp with time zone DEFAULT now() NOT NULL,
	"effective_to" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customer_business_vehicles" (
	"id" serial PRIMARY KEY NOT NULL,
	"business_id" integer NOT NULL,
	"vehicle_id" integer NOT NULL,
	"assigned_customer_id" integer,
	"location_id" integer,
	"status" text DEFAULT 'active' NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customer_businesses" (
	"id" serial PRIMARY KEY NOT NULL,
	"legal_name" text NOT NULL,
	"tax_code" text,
	"contact_name" text DEFAULT '' NOT NULL,
	"contact_email" text DEFAULT '' NOT NULL,
	"contact_phone" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_businesses_tax_code_unique" UNIQUE("tax_code")
);
--> statement-breakpoint
CREATE TABLE "vehicle_customer_links" (
	"id" serial PRIMARY KEY NOT NULL,
	"vehicle_id" integer NOT NULL,
	"customer_id" integer NOT NULL,
	"relationship_type" text DEFAULT 'owner' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"effective_from" timestamp with time zone DEFAULT now() NOT NULL,
	"effective_to" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vehicle_plate_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"vehicle_id" integer NOT NULL,
	"plate_number" text NOT NULL,
	"normalized_plate" text NOT NULL,
	"effective_from" timestamp with time zone DEFAULT now() NOT NULL,
	"effective_to" timestamp with time zone,
	"source" text DEFAULT 'manual' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customer_package_entitlements" (
	"id" serial PRIMARY KEY NOT NULL,
	"customer_id" integer NOT NULL,
	"business_id" integer,
	"vehicle_id" integer,
	"business_location_id" integer,
	"package_id" integer NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"total_uses" integer NOT NULL,
	"remaining_uses" integer NOT NULL,
	"reserved_uses" integer DEFAULT 0 NOT NULL,
	"covered_vehicle_types" text[] DEFAULT '{"motorcycle","car","commercial"}' NOT NULL,
	"covered_modes" text[] DEFAULT '{"manual","self","automatic"}' NOT NULL,
	"branch_ids" integer[] DEFAULT '{}' NOT NULL,
	"package_snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"valid_from" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"issue_key" text NOT NULL,
	"voucher_code" text,
	CONSTRAINT "customer_package_entitlements_issue_key_unique" UNIQUE("issue_key")
);
--> statement-breakpoint
CREATE TABLE "loyalty_program_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"program_id" integer NOT NULL,
	"version" integer NOT NULL,
	"event_type" text NOT NULL,
	"actor_id" text,
	"note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "loyalty_program_versions" (
	"id" serial PRIMARY KEY NOT NULL,
	"program_id" integer NOT NULL,
	"version" integer NOT NULL,
	"status" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "loyalty_programs" (
	"id" serial PRIMARY KEY NOT NULL,
	"program_code" text NOT NULL,
	"program_name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"program_type" text DEFAULT 'loyalty' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"target_audience" text[] DEFAULT '{"individual"}' NOT NULL,
	"covered_vehicle_types" text[] DEFAULT '{"motorcycle","car","commercial"}' NOT NULL,
	"service_codes" text[] DEFAULT '{}' NOT NULL,
	"partner_ids" text[] DEFAULT '{}' NOT NULL,
	"branch_ids" integer[] DEFAULT '{}' NOT NULL,
	"sales_channels" text[] DEFAULT '{"admin"}' NOT NULL,
	"conditions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_by" text,
	"submitted_by" text,
	"approved_by" text,
	"approved_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loyalty_programs_program_code_unique" UNIQUE("program_code")
);
--> statement-breakpoint
CREATE TABLE "membership_benefits" (
	"id" serial PRIMARY KEY NOT NULL,
	"tier" text NOT NULL,
	"benefit_code" text NOT NULL,
	"benefit_name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"benefit_type" text DEFAULT 'text' NOT NULL,
	"value" numeric(12, 2),
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "package_ledger" (
	"id" serial PRIMARY KEY NOT NULL,
	"entitlement_id" integer NOT NULL,
	"action" text NOT NULL,
	"remaining_delta" integer NOT NULL,
	"reserved_delta" integer DEFAULT 0 NOT NULL,
	"remaining_after" integer NOT NULL,
	"reserved_after" integer NOT NULL,
	"visit_id" integer,
	"branch_id" integer,
	"idempotency_key" text NOT NULL,
	"actor_id" text,
	"reason" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "package_ledger_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "package_voucher_redemptions" (
	"id" serial PRIMARY KEY NOT NULL,
	"voucher_id" integer NOT NULL,
	"customer_id" integer NOT NULL,
	"entitlement_id" integer NOT NULL,
	"idempotency_key" text NOT NULL,
	"redeemed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "package_voucher_redemptions_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "package_vouchers" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"package_id" integer NOT NULL,
	"max_redemptions" integer,
	"redeemed_count" integer DEFAULT 0 NOT NULL,
	"starts_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "package_vouchers_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "service_package_branches" (
	"id" serial PRIMARY KEY NOT NULL,
	"package_id" integer NOT NULL,
	"branch_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_packages" (
	"id" serial PRIMARY KEY NOT NULL,
	"program_id" integer,
	"package_code" text NOT NULL,
	"package_name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"commerce_type" text DEFAULT 'wash_uses' NOT NULL,
	"price" numeric(15, 2) DEFAULT '0' NOT NULL,
	"included_uses" integer NOT NULL,
	"valid_days" integer,
	"covered_vehicle_types" text[] DEFAULT '{"motorcycle","car","commercial"}' NOT NULL,
	"covered_modes" text[] DEFAULT '{"manual","self","automatic"}' NOT NULL,
	"target_audience" text[] DEFAULT '{"individual"}' NOT NULL,
	"sales_channels" text[] DEFAULT '{"admin"}' NOT NULL,
	"benefits" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_packages_package_code_unique" UNIQUE("package_code")
);
--> statement-breakpoint
CREATE TABLE "branch_settlement_terms" (
	"branch_id" integer PRIMARY KEY NOT NULL,
	"platform_fee_percent" numeric(5, 2) NOT NULL,
	"partner_share_percent" numeric(5, 2) NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "branch_transactions" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" text NOT NULL,
	"branch_id" integer NOT NULL,
	"shift_id" integer,
	"visit_id" integer,
	"order_id" integer,
	"session_id" integer,
	"customer_id" integer,
	"original_transaction_id" integer,
	"transaction_type" text NOT NULL,
	"payment_method" text NOT NULL,
	"amount" numeric(15, 2) NOT NULL,
	"status" text DEFAULT 'recorded' NOT NULL,
	"idempotency_key" text,
	"actor_id" text,
	"reason" text,
	"reference" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "branch_transactions_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
CREATE TABLE "daily_settlements" (
	"id" serial PRIMARY KEY NOT NULL,
	"branch_id" integer NOT NULL,
	"business_date" date NOT NULL,
	"platform_fee_percent" numeric(5, 2) NOT NULL,
	"partner_share_percent" numeric(5, 2) NOT NULL,
	"gross_collected" numeric(15, 2) NOT NULL,
	"refunds" numeric(15, 2) NOT NULL,
	"adjustments" numeric(15, 2) NOT NULL,
	"receivables" numeric(15, 2) NOT NULL,
	"net_collected" numeric(15, 2) NOT NULL,
	"platform_fee" numeric(15, 2) NOT NULL,
	"partner_share" numeric(15, 2) NOT NULL,
	"payout_due" numeric(15, 2) NOT NULL,
	"status" text DEFAULT 'closed' NOT NULL,
	"prepared_by" text,
	"closed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"paid_by" text,
	"paid_at" timestamp with time zone,
	"payout_reference" text
);
--> statement-breakpoint
CREATE TABLE "operation_shifts" (
	"id" serial PRIMARY KEY NOT NULL,
	"branch_id" integer NOT NULL,
	"staff_user_id" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"opening_cash" numeric(15, 2) DEFAULT '0' NOT NULL,
	"expected_cash" numeric(15, 2),
	"counted_cash" numeric(15, 2),
	"variance" numeric(15, 2),
	"opening_note" text,
	"closing_note" text,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "commercial_order_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" integer NOT NULL,
	"line_type" text NOT NULL,
	"package_id" integer,
	"service_code" text,
	"title" text NOT NULL,
	"quantity" integer NOT NULL,
	"unit_price" numeric(15, 2) NOT NULL,
	"discount_amount" numeric(15, 2) DEFAULT '0' NOT NULL,
	"total_amount" numeric(15, 2) NOT NULL,
	"paid_amount" numeric(15, 2) DEFAULT '0' NOT NULL,
	"refunded_amount" numeric(15, 2) DEFAULT '0' NOT NULL,
	"snapshot" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "commercial_orders" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" text NOT NULL,
	"order_type" text NOT NULL,
	"status" text DEFAULT 'pending_payment' NOT NULL,
	"customer_id" integer NOT NULL,
	"branch_id" integer,
	"package_id" integer,
	"package_entitlement_id" integer,
	"channel" text DEFAULT 'admin' NOT NULL,
	"currency" text DEFAULT 'VND' NOT NULL,
	"subtotal" numeric(15, 2) NOT NULL,
	"discount_amount" numeric(15, 2) DEFAULT '0' NOT NULL,
	"total_amount" numeric(15, 2) NOT NULL,
	"paid_amount" numeric(15, 2) DEFAULT '0' NOT NULL,
	"due_amount" numeric(15, 2) NOT NULL,
	"refunded_amount" numeric(15, 2) DEFAULT '0' NOT NULL,
	"terms_snapshot" jsonb NOT NULL,
	"idempotency_key" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "commercial_orders_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
CREATE TABLE "payment_allocations" (
	"id" serial PRIMARY KEY NOT NULL,
	"payment_receipt_id" integer NOT NULL,
	"order_id" integer NOT NULL,
	"order_line_id" integer NOT NULL,
	"amount" numeric(15, 2) NOT NULL,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_ledger" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" integer NOT NULL,
	"payment_receipt_id" integer,
	"refund_request_id" integer,
	"action" text NOT NULL,
	"amount" numeric(15, 2) NOT NULL,
	"idempotency_key" text NOT NULL,
	"actor_id" text,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_receipts" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" text NOT NULL,
	"order_id" integer NOT NULL,
	"amount" numeric(15, 2) NOT NULL,
	"payment_method" text NOT NULL,
	"status" text DEFAULT 'pending_verification' NOT NULL,
	"reference" text,
	"verification_note" text,
	"idempotency_key" text NOT NULL,
	"created_by" text,
	"verified_by" text,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_receipts_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
CREATE TABLE "refund_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" text NOT NULL,
	"order_id" integer NOT NULL,
	"payment_receipt_id" integer,
	"amount" numeric(15, 2) NOT NULL,
	"status" text DEFAULT 'requested' NOT NULL,
	"reason" text NOT NULL,
	"decision_note" text,
	"idempotency_key" text NOT NULL,
	"requested_by" text,
	"approved_by" text,
	"processed_by" text,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"approved_at" timestamp with time zone,
	"processed_at" timestamp with time zone,
	CONSTRAINT "refund_requests_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
ALTER TABLE "wash_boxes" ADD CONSTRAINT "wash_boxes_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_events" ADD CONSTRAINT "device_events_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_maintenance" ADD CONSTRAINT "device_maintenance_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_activity" ADD CONSTRAINT "incident_activity_incident_id_incident_tickets_id_fk" FOREIGN KEY ("incident_id") REFERENCES "public"."incident_tickets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_activity" ADD CONSTRAINT "incident_activity_actor_id_app_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_comments" ADD CONSTRAINT "incident_comments_incident_id_incident_tickets_id_fk" FOREIGN KEY ("incident_id") REFERENCES "public"."incident_tickets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_comments" ADD CONSTRAINT "incident_comments_author_id_app_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_evidence" ADD CONSTRAINT "incident_evidence_incident_id_incident_tickets_id_fk" FOREIGN KEY ("incident_id") REFERENCES "public"."incident_tickets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_evidence" ADD CONSTRAINT "incident_evidence_added_by_app_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_tickets" ADD CONSTRAINT "incident_tickets_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_tickets" ADD CONSTRAINT "incident_tickets_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_tickets" ADD CONSTRAINT "incident_tickets_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_tickets" ADD CONSTRAINT "incident_tickets_brand_id_brands_id_fk" FOREIGN KEY ("brand_id") REFERENCES "public"."brands"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_tickets" ADD CONSTRAINT "incident_tickets_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_tickets" ADD CONSTRAINT "incident_tickets_reporter_id_app_users_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_tickets" ADD CONSTRAINT "incident_tickets_assignee_id_app_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_tickets" ADD CONSTRAINT "incident_tickets_closed_by_app_users_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_orders" ADD CONSTRAINT "wash_orders_visit_id_wash_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."wash_visits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_orders" ADD CONSTRAINT "wash_orders_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_orders" ADD CONSTRAINT "wash_orders_customer_package_id_customer_package_entitlements_id_fk" FOREIGN KEY ("customer_package_id") REFERENCES "public"."customer_package_entitlements"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_visit_events" ADD CONSTRAINT "wash_visit_events_visit_id_wash_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."wash_visits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_visits" ADD CONSTRAINT "wash_visits_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_visits" ADD CONSTRAINT "wash_visits_customer_id_users_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_visits" ADD CONSTRAINT "wash_visits_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wash_services" ADD CONSTRAINT "wash_services_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_brand_id_brands_id_fk" FOREIGN KEY ("brand_id") REFERENCES "public"."brands"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_province_id_provinces_id_fk" FOREIGN KEY ("province_id") REFERENCES "public"."provinces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_legacy_branch_id_branches_id_fk" FOREIGN KEY ("legacy_branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_brands" ADD CONSTRAINT "partner_brands_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_brands" ADD CONSTRAINT "partner_brands_brand_id_brands_id_fk" FOREIGN KEY ("brand_id") REFERENCES "public"."brands"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partners" ADD CONSTRAINT "partners_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provinces" ADD CONSTRAINT "provinces_region_id_regions_id_fk" FOREIGN KEY ("region_id") REFERENCES "public"."regions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_app_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_brand_id_brands_id_fk" FOREIGN KEY ("brand_id") REFERENCES "public"."brands"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_permissions_id_fk" FOREIGN KEY ("permission_id") REFERENCES "public"."permissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_data_scopes" ADD CONSTRAINT "user_data_scopes_user_id_app_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_role_assignments" ADD CONSTRAINT "user_role_assignments_user_id_app_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_role_assignments" ADD CONSTRAINT "user_role_assignments_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_role_assignments" ADD CONSTRAINT "user_role_assignments_created_by_app_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_business_departments" ADD CONSTRAINT "customer_business_departments_business_id_customer_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."customer_businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_business_locations" ADD CONSTRAINT "customer_business_locations_business_id_customer_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."customer_businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_business_locations" ADD CONSTRAINT "customer_business_locations_linked_branch_id_branches_id_fk" FOREIGN KEY ("linked_branch_id") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_business_members" ADD CONSTRAINT "customer_business_members_business_id_customer_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."customer_businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_business_members" ADD CONSTRAINT "customer_business_members_customer_id_users_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_business_members" ADD CONSTRAINT "customer_business_members_department_id_customer_business_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."customer_business_departments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_business_vehicles" ADD CONSTRAINT "customer_business_vehicles_business_id_customer_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."customer_businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_business_vehicles" ADD CONSTRAINT "customer_business_vehicles_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_business_vehicles" ADD CONSTRAINT "customer_business_vehicles_assigned_customer_id_users_id_fk" FOREIGN KEY ("assigned_customer_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_business_vehicles" ADD CONSTRAINT "customer_business_vehicles_location_id_customer_business_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."customer_business_locations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_customer_links" ADD CONSTRAINT "vehicle_customer_links_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_customer_links" ADD CONSTRAINT "vehicle_customer_links_customer_id_users_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_plate_history" ADD CONSTRAINT "vehicle_plate_history_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_package_entitlements" ADD CONSTRAINT "customer_package_entitlements_customer_id_users_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_package_entitlements" ADD CONSTRAINT "customer_package_entitlements_business_id_customer_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."customer_businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_package_entitlements" ADD CONSTRAINT "customer_package_entitlements_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_package_entitlements" ADD CONSTRAINT "customer_package_entitlements_business_location_id_customer_business_locations_id_fk" FOREIGN KEY ("business_location_id") REFERENCES "public"."customer_business_locations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_package_entitlements" ADD CONSTRAINT "customer_package_entitlements_package_id_service_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."service_packages"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_program_events" ADD CONSTRAINT "loyalty_program_events_program_id_loyalty_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."loyalty_programs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_program_versions" ADD CONSTRAINT "loyalty_program_versions_program_id_loyalty_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."loyalty_programs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "package_ledger" ADD CONSTRAINT "package_ledger_entitlement_id_customer_package_entitlements_id_fk" FOREIGN KEY ("entitlement_id") REFERENCES "public"."customer_package_entitlements"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "package_ledger" ADD CONSTRAINT "package_ledger_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "package_voucher_redemptions" ADD CONSTRAINT "package_voucher_redemptions_voucher_id_package_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."package_vouchers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "package_voucher_redemptions" ADD CONSTRAINT "package_voucher_redemptions_customer_id_users_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "package_voucher_redemptions" ADD CONSTRAINT "package_voucher_redemptions_entitlement_id_customer_package_entitlements_id_fk" FOREIGN KEY ("entitlement_id") REFERENCES "public"."customer_package_entitlements"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "package_vouchers" ADD CONSTRAINT "package_vouchers_package_id_service_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."service_packages"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_package_branches" ADD CONSTRAINT "service_package_branches_package_id_service_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."service_packages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_package_branches" ADD CONSTRAINT "service_package_branches_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_packages" ADD CONSTRAINT "service_packages_program_id_loyalty_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."loyalty_programs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_settlement_terms" ADD CONSTRAINT "branch_settlement_terms_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_transactions" ADD CONSTRAINT "branch_transactions_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_transactions" ADD CONSTRAINT "branch_transactions_shift_id_operation_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."operation_shifts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_transactions" ADD CONSTRAINT "branch_transactions_visit_id_wash_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."wash_visits"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_transactions" ADD CONSTRAINT "branch_transactions_order_id_wash_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."wash_orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_transactions" ADD CONSTRAINT "branch_transactions_session_id_wash_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."wash_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_transactions" ADD CONSTRAINT "branch_transactions_customer_id_users_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_settlements" ADD CONSTRAINT "daily_settlements_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operation_shifts" ADD CONSTRAINT "operation_shifts_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commercial_order_lines" ADD CONSTRAINT "commercial_order_lines_order_id_commercial_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."commercial_orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commercial_order_lines" ADD CONSTRAINT "commercial_order_lines_package_id_service_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."service_packages"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commercial_orders" ADD CONSTRAINT "commercial_orders_customer_id_users_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commercial_orders" ADD CONSTRAINT "commercial_orders_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commercial_orders" ADD CONSTRAINT "commercial_orders_package_id_service_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."service_packages"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commercial_orders" ADD CONSTRAINT "commercial_orders_package_entitlement_id_customer_package_entitlements_id_fk" FOREIGN KEY ("package_entitlement_id") REFERENCES "public"."customer_package_entitlements"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_payment_receipt_id_payment_receipts_id_fk" FOREIGN KEY ("payment_receipt_id") REFERENCES "public"."payment_receipts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_order_id_commercial_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."commercial_orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_order_line_id_commercial_order_lines_id_fk" FOREIGN KEY ("order_line_id") REFERENCES "public"."commercial_order_lines"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_ledger" ADD CONSTRAINT "payment_ledger_order_id_commercial_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."commercial_orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_ledger" ADD CONSTRAINT "payment_ledger_payment_receipt_id_payment_receipts_id_fk" FOREIGN KEY ("payment_receipt_id") REFERENCES "public"."payment_receipts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_ledger" ADD CONSTRAINT "payment_ledger_refund_request_id_refund_requests_id_fk" FOREIGN KEY ("refund_request_id") REFERENCES "public"."refund_requests"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_receipts" ADD CONSTRAINT "payment_receipts_order_id_commercial_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."commercial_orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refund_requests" ADD CONSTRAINT "refund_requests_order_id_commercial_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."commercial_orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refund_requests" ADD CONSTRAINT "refund_requests_payment_receipt_id_payment_receipts_id_fk" FOREIGN KEY ("payment_receipt_id") REFERENCES "public"."payment_receipts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "users_clerk_user_id_unique" ON "users" USING btree ("clerk_user_id");--> statement-breakpoint
CREATE INDEX "device_events_device_created_idx" ON "device_events" USING btree ("device_id","created_at");--> statement-breakpoint
CREATE INDEX "device_events_branch_created_idx" ON "device_events" USING btree ("branch_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "device_events_idempotency_unique" ON "device_events" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "device_maintenance_branch_status_idx" ON "device_maintenance" USING btree ("branch_id","status");--> statement-breakpoint
CREATE INDEX "device_maintenance_scheduled_idx" ON "device_maintenance" USING btree ("scheduled_at");--> statement-breakpoint
CREATE INDEX "devices_branch_status_idx" ON "devices" USING btree ("branch_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "devices_serial_number_unique" ON "devices" USING btree ("serial_number") WHERE "devices"."serial_number" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "transactions_idempotency_key_unique" ON "transactions" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "incident_activity_incident_created_idx" ON "incident_activity" USING btree ("incident_id","created_at");--> statement-breakpoint
CREATE INDEX "incident_comments_incident_created_idx" ON "incident_comments" USING btree ("incident_id","created_at");--> statement-breakpoint
CREATE INDEX "incident_evidence_incident_created_idx" ON "incident_evidence" USING btree ("incident_id","created_at");--> statement-breakpoint
CREATE INDEX "incident_tickets_branch_status_created_idx" ON "incident_tickets" USING btree ("branch_id","status","created_at");--> statement-breakpoint
CREATE INDEX "incident_tickets_tenant_status_idx" ON "incident_tickets" USING btree ("organization_id","partner_id","status");--> statement-breakpoint
CREATE INDEX "incident_tickets_assignee_status_idx" ON "incident_tickets" USING btree ("assignee_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "wash_orders_visit_unique" ON "wash_orders" USING btree ("visit_id");--> statement-breakpoint
CREATE INDEX "wash_visit_events_visit_created_idx" ON "wash_visit_events" USING btree ("visit_id","created_at");--> statement-breakpoint
CREATE INDEX "wash_visits_branch_status_idx" ON "wash_visits" USING btree ("branch_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "wash_visits_open_plate_unique" ON "wash_visits" USING btree (regexp_replace(upper("plate_number"), '[^A-Z0-9]', '', 'g')) WHERE "wash_visits"."exited_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "wash_services_global_code_unique" ON "wash_services" USING btree ("code") WHERE "wash_services"."branch_id" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "wash_services_branch_code_unique" ON "wash_services" USING btree ("branch_id","code") WHERE "wash_services"."branch_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "locations_partner_code_unique" ON "locations" USING btree ("partner_id","location_code");--> statement-breakpoint
CREATE UNIQUE INDEX "locations_legacy_branch_unique" ON "locations" USING btree ("legacy_branch_id");--> statement-breakpoint
CREATE INDEX "locations_partner_status_idx" ON "locations" USING btree ("partner_id","status");--> statement-breakpoint
CREATE INDEX "locations_province_idx" ON "locations" USING btree ("province_id");--> statement-breakpoint
CREATE UNIQUE INDEX "partner_brands_pair_unique" ON "partner_brands" USING btree ("partner_id","brand_id");--> statement-breakpoint
CREATE INDEX "partner_brands_brand_idx" ON "partner_brands" USING btree ("brand_id");--> statement-breakpoint
CREATE INDEX "partners_organization_idx" ON "partners" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "provinces_region_idx" ON "provinces" USING btree ("region_id");--> statement-breakpoint
CREATE INDEX "app_users_status_idx" ON "app_users" USING btree ("status");--> statement-breakpoint
CREATE INDEX "audit_logs_user_created_idx" ON "audit_logs" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_partner_created_idx" ON "audit_logs" USING btree ("partner_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_location_created_idx" ON "audit_logs" USING btree ("location_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "role_permissions_pair_unique" ON "role_permissions" USING btree ("role_id","permission_id");--> statement-breakpoint
CREATE INDEX "role_permissions_permission_idx" ON "role_permissions" USING btree ("permission_id");--> statement-breakpoint
CREATE UNIQUE INDEX "user_data_scopes_unique" ON "user_data_scopes" USING btree ("user_id","scope_type","scope_id");--> statement-breakpoint
CREATE INDEX "user_data_scopes_lookup_idx" ON "user_data_scopes" USING btree ("scope_type","scope_id","status");--> statement-breakpoint
CREATE INDEX "user_role_assignments_user_status_idx" ON "user_role_assignments" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "user_role_assignments_role_idx" ON "user_role_assignments" USING btree ("role_id");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_business_department_name_unique" ON "customer_business_departments" USING btree ("business_id","department_name");--> statement-breakpoint
CREATE INDEX "customer_business_departments_business_idx" ON "customer_business_departments" USING btree ("business_id","status");--> statement-breakpoint
CREATE INDEX "customer_business_locations_business_idx" ON "customer_business_locations" USING btree ("business_id","status");--> statement-breakpoint
CREATE INDEX "customer_business_locations_branch_idx" ON "customer_business_locations" USING btree ("linked_branch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_business_member_unique" ON "customer_business_members" USING btree ("business_id","customer_id","member_role") WHERE "customer_business_members"."status" = 'active';--> statement-breakpoint
CREATE INDEX "customer_business_members_customer_idx" ON "customer_business_members" USING btree ("customer_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_business_vehicle_active_unique" ON "customer_business_vehicles" USING btree ("vehicle_id") WHERE "customer_business_vehicles"."status" = 'active';--> statement-breakpoint
CREATE INDEX "customer_business_vehicles_business_idx" ON "customer_business_vehicles" USING btree ("business_id","status");--> statement-breakpoint
CREATE INDEX "customer_business_vehicles_assigned_idx" ON "customer_business_vehicles" USING btree ("assigned_customer_id","status");--> statement-breakpoint
CREATE INDEX "customer_businesses_status_idx" ON "customer_businesses" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "vehicle_customer_link_unique" ON "vehicle_customer_links" USING btree ("vehicle_id","customer_id","relationship_type") WHERE "vehicle_customer_links"."status" = 'active';--> statement-breakpoint
CREATE INDEX "vehicle_customer_links_customer_idx" ON "vehicle_customer_links" USING btree ("customer_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "vehicle_plate_history_version_unique" ON "vehicle_plate_history" USING btree ("vehicle_id","normalized_plate","effective_from");--> statement-breakpoint
CREATE UNIQUE INDEX "vehicle_plate_history_active_unique" ON "vehicle_plate_history" USING btree ("normalized_plate") WHERE "vehicle_plate_history"."effective_to" is null;--> statement-breakpoint
CREATE INDEX "vehicle_plate_history_lookup_idx" ON "vehicle_plate_history" USING btree ("normalized_plate","effective_to");--> statement-breakpoint
CREATE INDEX "customer_package_entitlements_customer_idx" ON "customer_package_entitlements" USING btree ("customer_id","status");--> statement-breakpoint
CREATE INDEX "customer_package_entitlements_package_idx" ON "customer_package_entitlements" USING btree ("package_id");--> statement-breakpoint
CREATE INDEX "loyalty_program_events_program_created_idx" ON "loyalty_program_events" USING btree ("program_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_program_versions_program_version_unique" ON "loyalty_program_versions" USING btree ("program_id","version");--> statement-breakpoint
CREATE INDEX "loyalty_program_versions_program_created_idx" ON "loyalty_program_versions" USING btree ("program_id","created_at");--> statement-breakpoint
CREATE INDEX "loyalty_programs_status_idx" ON "loyalty_programs" USING btree ("status");--> statement-breakpoint
CREATE INDEX "loyalty_programs_type_status_idx" ON "loyalty_programs" USING btree ("program_type","status");--> statement-breakpoint
CREATE UNIQUE INDEX "membership_benefit_tier_code_unique" ON "membership_benefits" USING btree ("tier","benefit_code");--> statement-breakpoint
CREATE INDEX "membership_benefits_tier_idx" ON "membership_benefits" USING btree ("tier","status");--> statement-breakpoint
CREATE INDEX "package_ledger_entitlement_idx" ON "package_ledger" USING btree ("entitlement_id","created_at");--> statement-breakpoint
CREATE INDEX "package_ledger_visit_idx" ON "package_ledger" USING btree ("visit_id");--> statement-breakpoint
CREATE UNIQUE INDEX "package_voucher_customer_unique" ON "package_voucher_redemptions" USING btree ("voucher_id","customer_id");--> statement-breakpoint
CREATE INDEX "package_vouchers_status_idx" ON "package_vouchers" USING btree ("status","expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "service_package_branch_unique" ON "service_package_branches" USING btree ("package_id","branch_id");--> statement-breakpoint
CREATE INDEX "service_package_branches_branch_idx" ON "service_package_branches" USING btree ("branch_id");--> statement-breakpoint
CREATE INDEX "service_packages_status_idx" ON "service_packages" USING btree ("status");--> statement-breakpoint
CREATE INDEX "branch_transactions_branch_created_idx" ON "branch_transactions" USING btree ("branch_id","created_at");--> statement-breakpoint
CREATE INDEX "branch_transactions_shift_idx" ON "branch_transactions" USING btree ("shift_id");--> statement-breakpoint
CREATE INDEX "branch_transactions_order_idx" ON "branch_transactions" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "branch_transactions_original_idx" ON "branch_transactions" USING btree ("original_transaction_id");--> statement-breakpoint
CREATE UNIQUE INDEX "branch_transactions_idempotency_unique" ON "branch_transactions" USING btree ("idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "daily_settlements_branch_date_unique" ON "daily_settlements" USING btree ("branch_id","business_date");--> statement-breakpoint
CREATE INDEX "daily_settlements_branch_date_idx" ON "daily_settlements" USING btree ("branch_id","business_date");--> statement-breakpoint
CREATE INDEX "operation_shifts_branch_status_idx" ON "operation_shifts" USING btree ("branch_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "operation_shifts_open_staff_unique" ON "operation_shifts" USING btree ("branch_id","staff_user_id") WHERE "operation_shifts"."status" = 'open';--> statement-breakpoint
CREATE INDEX "commercial_order_lines_order_idx" ON "commercial_order_lines" USING btree ("order_id","id");--> statement-breakpoint
CREATE INDEX "commercial_order_lines_package_idx" ON "commercial_order_lines" USING btree ("package_id");--> statement-breakpoint
CREATE UNIQUE INDEX "commercial_orders_idempotency_key_unique" ON "commercial_orders" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "commercial_orders_customer_created_idx" ON "commercial_orders" USING btree ("customer_id","created_at");--> statement-breakpoint
CREATE INDEX "commercial_orders_branch_status_idx" ON "commercial_orders" USING btree ("branch_id","status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_allocations_idempotency_key_unique" ON "payment_allocations" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "payment_allocations_line_created_idx" ON "payment_allocations" USING btree ("order_line_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_ledger_idempotency_key_unique" ON "payment_ledger" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "payment_ledger_order_created_idx" ON "payment_ledger" USING btree ("order_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_receipts_idempotency_key_unique" ON "payment_receipts" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "payment_receipts_order_created_idx" ON "payment_receipts" USING btree ("order_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "refund_requests_idempotency_key_unique" ON "refund_requests" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "refund_requests_order_status_idx" ON "refund_requests" USING btree ("order_id","status","requested_at");