CREATE TABLE "pos"."catalog_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"code" text NOT NULL,
	"buyer_name" text NOT NULL,
	"delivery" boolean NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"lines" jsonb NOT NULL,
	"item_count" integer NOT NULL,
	"total" bigint NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"reject_reason" text,
	"hold_id" uuid,
	"address_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"decided_at" timestamp with time zone,
	"decided_by" uuid,
	CONSTRAINT "catalog_orders_tenant_id_id_unique" UNIQUE("tenant_id","id"),
	CONSTRAINT "catalog_orders_tenant_code_uq" UNIQUE("tenant_id","code"),
	CONSTRAINT "catalog_orders_item_count_ck" CHECK ("pos"."catalog_orders"."item_count" >= 1),
	CONSTRAINT "catalog_orders_total_ck" CHECK ("pos"."catalog_orders"."total" >= 0)
);
--> statement-breakpoint
ALTER TABLE "pos"."catalog_orders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pos"."catalog_settings" (
	"tenant_id" uuid NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"slug" text NOT NULL,
	"wa_phone" text,
	"delivery" boolean DEFAULT true NOT NULL,
	"show_out_of_stock" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "catalog_settings_tenant_id_pk" PRIMARY KEY("tenant_id"),
	CONSTRAINT "catalog_settings_slug_uq" UNIQUE("slug"),
	CONSTRAINT "catalog_settings_slug_ck" CHECK ("pos"."catalog_settings"."slug" ~ '^[a-z0-9][a-z0-9-]{2,40}$')
);
--> statement-breakpoint
ALTER TABLE "pos"."catalog_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pos"."catalog_orders" ADD CONSTRAINT "catalog_orders_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."catalog_settings" ADD CONSTRAINT "catalog_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "catalog_orders_tenant_status_idx" ON "pos"."catalog_orders" USING btree ("tenant_id","status","created_at");