CREATE TABLE "pos"."product_variant_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"sizes" text[] DEFAULT '{}'::text[] NOT NULL,
	"colors" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pos"."product_variant_groups" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pos"."products" ADD COLUMN "variant_group_id" uuid;--> statement-breakpoint
ALTER TABLE "pos"."products" ADD COLUMN "variant_size" text;--> statement-breakpoint
ALTER TABLE "pos"."products" ADD COLUMN "variant_color" text;--> statement-breakpoint
ALTER TABLE "pos"."product_variant_groups" ADD CONSTRAINT "product_variant_groups_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_variant_groups_tenant_idx" ON "pos"."product_variant_groups" USING btree ("tenant_id");--> statement-breakpoint
ALTER TABLE "pos"."products" ADD CONSTRAINT "products_variant_group_id_product_variant_groups_id_fk" FOREIGN KEY ("variant_group_id") REFERENCES "pos"."product_variant_groups"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "products_variant_uq" ON "pos"."products" USING btree ("variant_group_id",lower(coalesce("variant_size", '')),lower(coalesce("variant_color", ''))) WHERE "pos"."products"."deleted_at" is null and "pos"."products"."variant_group_id" is not null;--> statement-breakpoint
ALTER TABLE "pos"."products" ADD CONSTRAINT "products_variant_ck" CHECK ("pos"."products"."variant_group_id" is null and "pos"."products"."variant_size" is null and "pos"."products"."variant_color" is null or "pos"."products"."variant_group_id" is not null and ("pos"."products"."variant_size" is not null or "pos"."products"."variant_color" is not null));