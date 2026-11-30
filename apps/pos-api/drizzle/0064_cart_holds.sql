CREATE TABLE "pos"."cart_holds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"day" date NOT NULL,
	"actor_id" uuid NOT NULL,
	"actor_kind" text NOT NULL,
	"cart" jsonb NOT NULL,
	"item_count" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "cart_holds_tenant_id_id_unique" UNIQUE("tenant_id","id"),
	CONSTRAINT "cart_holds_tenant_day_number_uq" UNIQUE("tenant_id","day","number"),
	CONSTRAINT "cart_holds_item_count_ck" CHECK ("pos"."cart_holds"."item_count" >= 1)
);
--> statement-breakpoint
ALTER TABLE "pos"."cart_holds" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pos"."cart_holds" ADD CONSTRAINT "cart_holds_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cart_holds_tenant_expires_idx" ON "pos"."cart_holds" USING btree ("tenant_id","expires_at");