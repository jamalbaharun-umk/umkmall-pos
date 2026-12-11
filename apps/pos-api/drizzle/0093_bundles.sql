CREATE TABLE "pos"."bundle_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"bundle_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"qty" integer DEFAULT 1 NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bundle_items_qty_ck" CHECK ("pos"."bundle_items"."qty" between 1 and 1000),
	CONSTRAINT "bundle_items_self_ck" CHECK ("pos"."bundle_items"."bundle_id" <> "pos"."bundle_items"."product_id")
);
--> statement-breakpoint
ALTER TABLE "pos"."bundle_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pos"."sale_line_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"sale_id" uuid NOT NULL,
	"sale_line_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"name" text NOT NULL,
	"qty" integer NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "sale_line_items_qty_ck" CHECK ("pos"."sale_line_items"."qty" > 0)
);
--> statement-breakpoint
ALTER TABLE "pos"."sale_line_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pos"."products" DROP CONSTRAINT "products_type_ck";--> statement-breakpoint
ALTER TABLE "pos"."options" ADD COLUMN "product_id" uuid;--> statement-breakpoint
ALTER TABLE "pos"."options" ADD COLUMN "product_qty" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "pos"."sale_line_options" ADD COLUMN "product_id" uuid;--> statement-breakpoint
ALTER TABLE "pos"."sale_line_options" ADD COLUMN "product_qty" integer;--> statement-breakpoint
ALTER TABLE "pos"."bundle_items" ADD CONSTRAINT "bundle_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."bundle_items" ADD CONSTRAINT "bundle_items_bundle_id_products_id_fk" FOREIGN KEY ("bundle_id") REFERENCES "pos"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."bundle_items" ADD CONSTRAINT "bundle_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "pos"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."sale_line_items" ADD CONSTRAINT "sale_line_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."sale_line_items" ADD CONSTRAINT "sale_line_items_sale_line_id_sale_lines_id_fk" FOREIGN KEY ("sale_line_id") REFERENCES "pos"."sale_lines"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."sale_line_items" ADD CONSTRAINT "sale_line_items_tenant_id_sale_id_sales_tenant_id_id_fk" FOREIGN KEY ("tenant_id","sale_id") REFERENCES "pos"."sales"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bundle_items_uq" ON "pos"."bundle_items" USING btree ("bundle_id","product_id");--> statement-breakpoint
CREATE INDEX "bundle_items_tenant_idx" ON "pos"."bundle_items" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "bundle_items_product_idx" ON "pos"."bundle_items" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "sale_line_items_line_idx" ON "pos"."sale_line_items" USING btree ("sale_line_id");--> statement-breakpoint
CREATE INDEX "sale_line_items_tenant_sale_idx" ON "pos"."sale_line_items" USING btree ("tenant_id","sale_id");--> statement-breakpoint
ALTER TABLE "pos"."options" ADD CONSTRAINT "options_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "pos"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."options" ADD CONSTRAINT "options_product_qty_ck" CHECK ("pos"."options"."product_qty" between 1 and 100000);--> statement-breakpoint
ALTER TABLE "pos"."products" ADD CONSTRAINT "products_type_ck" CHECK ("pos"."products"."type" in ('product', 'service', 'non_stock', 'ingredient', 'bundle'));