ALTER TABLE "pos"."cart_holds" ADD COLUMN "taken_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pos"."cart_holds" ADD COLUMN "taken_by" uuid;--> statement-breakpoint
ALTER TABLE "pos"."cart_holds" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
ALTER TABLE "pos"."cart_holds" ADD CONSTRAINT "cart_holds_tenant_key_uq" UNIQUE("tenant_id","idempotency_key");