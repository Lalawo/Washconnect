ALTER TABLE "partners" ADD COLUMN "tax_code" text;--> statement-breakpoint
ALTER TABLE "partners" ADD CONSTRAINT "partners_tax_code_unique" UNIQUE("tax_code");