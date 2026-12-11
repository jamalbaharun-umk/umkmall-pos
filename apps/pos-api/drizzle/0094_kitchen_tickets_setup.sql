CREATE TABLE "pos"."kitchen_station_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"station_id" uuid NOT NULL,
	"category_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pos"."kitchen_station_categories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pos"."kitchen_stations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pos"."kitchen_stations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pos"."kitchen_ticket_prints" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"sale_id" uuid NOT NULL,
	"station_id" uuid NOT NULL,
	"printed_at" timestamp with time zone,
	"void_printed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "pos"."kitchen_ticket_prints" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pos"."store_profiles" DROP CONSTRAINT "store_profiles_business_type_ck";--> statement-breakpoint
ALTER TABLE "pos"."restaurant_settings" ADD COLUMN "order_types_set_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pos"."restaurant_settings" ADD COLUMN "printer_ready_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pos"."kitchen_station_categories" ADD CONSTRAINT "kitchen_station_categories_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."kitchen_station_categories" ADD CONSTRAINT "kitchen_station_categories_station_id_kitchen_stations_id_fk" FOREIGN KEY ("station_id") REFERENCES "pos"."kitchen_stations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."kitchen_station_categories" ADD CONSTRAINT "kitchen_station_categories_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "pos"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."kitchen_stations" ADD CONSTRAINT "kitchen_stations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."kitchen_ticket_prints" ADD CONSTRAINT "kitchen_ticket_prints_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."kitchen_ticket_prints" ADD CONSTRAINT "kitchen_ticket_prints_tenant_id_sale_id_sales_tenant_id_id_fk" FOREIGN KEY ("tenant_id","sale_id") REFERENCES "pos"."sales"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "kitchen_station_categories_category_uq" ON "pos"."kitchen_station_categories" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "kitchen_station_categories_station_idx" ON "pos"."kitchen_station_categories" USING btree ("station_id");--> statement-breakpoint
CREATE INDEX "kitchen_station_categories_tenant_idx" ON "pos"."kitchen_station_categories" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "kitchen_stations_tenant_name_uq" ON "pos"."kitchen_stations" USING btree ("tenant_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "kitchen_ticket_prints_uq" ON "pos"."kitchen_ticket_prints" USING btree ("sale_id","station_id");--> statement-breakpoint
CREATE INDEX "kitchen_ticket_prints_tenant_idx" ON "pos"."kitchen_ticket_prints" USING btree ("tenant_id");--> statement-breakpoint
ALTER TABLE "pos"."store_profiles" ADD CONSTRAINT "store_profiles_business_type_ck" CHECK ("pos"."store_profiles"."business_type" in ('retail', 'wholesale', 'fnb', 'fashion', 'pharmacy', 'other', 'restaurant', 'cafe', 'bakery', 'catering'));