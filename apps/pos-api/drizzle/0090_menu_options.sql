CREATE TABLE "pos"."option_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"min_select" integer DEFAULT 0 NOT NULL,
	"max_select" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "option_groups_select_ck" CHECK ("pos"."option_groups"."min_select" >= 0 and "pos"."option_groups"."max_select" >= 1 and "pos"."option_groups"."min_select" <= "pos"."option_groups"."max_select" and "pos"."option_groups"."max_select" <= 10)
);
--> statement-breakpoint
ALTER TABLE "pos"."option_groups" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pos"."options" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"name" text NOT NULL,
	"price" bigint DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "options_price_ck" CHECK ("pos"."options"."price" >= 0)
);
--> statement-breakpoint
ALTER TABLE "pos"."options" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pos"."product_option_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pos"."product_option_groups" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pos"."sale_line_options" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"sale_id" uuid NOT NULL,
	"sale_line_id" uuid NOT NULL,
	"option_id" uuid,
	"group_name" text NOT NULL,
	"name" text NOT NULL,
	"price" bigint NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "sale_line_options_price_ck" CHECK ("pos"."sale_line_options"."price" >= 0)
);
--> statement-breakpoint
ALTER TABLE "pos"."sale_line_options" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pos"."sale_lines" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "pos"."sale_lines" ADD COLUMN "options_price" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "pos"."option_groups" ADD CONSTRAINT "option_groups_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."options" ADD CONSTRAINT "options_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."options" ADD CONSTRAINT "options_group_id_option_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "pos"."option_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."product_option_groups" ADD CONSTRAINT "product_option_groups_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."product_option_groups" ADD CONSTRAINT "product_option_groups_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "pos"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."product_option_groups" ADD CONSTRAINT "product_option_groups_group_id_option_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "pos"."option_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."sale_line_options" ADD CONSTRAINT "sale_line_options_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."sale_line_options" ADD CONSTRAINT "sale_line_options_sale_line_id_sale_lines_id_fk" FOREIGN KEY ("sale_line_id") REFERENCES "pos"."sale_lines"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."sale_line_options" ADD CONSTRAINT "sale_line_options_tenant_id_sale_id_sales_tenant_id_id_fk" FOREIGN KEY ("tenant_id","sale_id") REFERENCES "pos"."sales"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "option_groups_tenant_name_uq" ON "pos"."option_groups" USING btree ("tenant_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "options_group_name_uq" ON "pos"."options" USING btree ("group_id",lower("name"));--> statement-breakpoint
CREATE INDEX "options_tenant_idx" ON "pos"."options" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_option_groups_uq" ON "pos"."product_option_groups" USING btree ("product_id","group_id");--> statement-breakpoint
CREATE INDEX "product_option_groups_group_idx" ON "pos"."product_option_groups" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "product_option_groups_tenant_idx" ON "pos"."product_option_groups" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "sale_line_options_line_idx" ON "pos"."sale_line_options" USING btree ("sale_line_id");--> statement-breakpoint
CREATE INDEX "sale_line_options_tenant_sale_idx" ON "pos"."sale_line_options" USING btree ("tenant_id","sale_id");