CREATE TABLE "customer_identity_merges" (
	"id" serial PRIMARY KEY NOT NULL,
	"identity_hash" text NOT NULL,
	"detached_customer_id" integer NOT NULL,
	"retained_customer_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "customer_identity_merges" ADD CONSTRAINT "customer_identity_merges_detached_customer_id_users_id_fk" FOREIGN KEY ("detached_customer_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_identity_merges" ADD CONSTRAINT "customer_identity_merges_retained_customer_id_users_id_fk" FOREIGN KEY ("retained_customer_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "customer_identity_merges_identity_hash_unique" ON "customer_identity_merges" USING btree ("identity_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_identity_merges_detached_customer_unique" ON "customer_identity_merges" USING btree ("detached_customer_id");