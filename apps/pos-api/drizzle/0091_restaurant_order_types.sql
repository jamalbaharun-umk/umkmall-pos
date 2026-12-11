CREATE TABLE "pos"."restaurant_settings" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"menu_options" boolean DEFAULT true NOT NULL,
	"line_notes" boolean DEFAULT true NOT NULL,
	"order_types" boolean DEFAULT true NOT NULL,
	"bundles" boolean DEFAULT true NOT NULL,
	"kitchen_tickets" boolean DEFAULT true NOT NULL,
	"queue_numbers" boolean DEFAULT true NOT NULL,
	"dine_in" boolean DEFAULT true NOT NULL,
	"takeaway" boolean DEFAULT true NOT NULL,
	"ojol" boolean DEFAULT true NOT NULL,
	"default_order_type" text DEFAULT 'dine_in' NOT NULL,
	"last_queue_number" integer DEFAULT 0 NOT NULL,
	"queue_day" date,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "restaurant_settings_order_type_ck" CHECK ("pos"."restaurant_settings"."default_order_type" in ('dine_in', 'takeaway', 'ojol')),
	CONSTRAINT "restaurant_settings_types_ck" CHECK (("pos"."restaurant_settings"."dine_in" or "pos"."restaurant_settings"."takeaway" or "pos"."restaurant_settings"."ojol")
          and ("pos"."restaurant_settings"."default_order_type" <> 'dine_in' or "pos"."restaurant_settings"."dine_in")
          and ("pos"."restaurant_settings"."default_order_type" <> 'takeaway' or "pos"."restaurant_settings"."takeaway")
          and ("pos"."restaurant_settings"."default_order_type" <> 'ojol' or "pos"."restaurant_settings"."ojol"))
);
--> statement-breakpoint
ALTER TABLE "pos"."restaurant_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pos"."payment_methods" DROP CONSTRAINT "payment_methods_kind_ck";--> statement-breakpoint
ALTER TABLE "pos"."products" ADD COLUMN "ojol_price" bigint;--> statement-breakpoint
ALTER TABLE "pos"."payment_methods" ADD COLUMN "is_platform" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pos"."sales" ADD COLUMN "order_type" text;--> statement-breakpoint
ALTER TABLE "pos"."sales" ADD COLUMN "ojol_app" text;--> statement-breakpoint
ALTER TABLE "pos"."sales" ADD COLUMN "ojol_ref" text;--> statement-breakpoint
ALTER TABLE "pos"."sales" ADD COLUMN "table_label" text;--> statement-breakpoint
ALTER TABLE "pos"."sales" ADD COLUMN "queue_number" integer;--> statement-breakpoint
ALTER TABLE "pos"."sales" ADD COLUMN "queue_day" date;--> statement-breakpoint
ALTER TABLE "pos"."restaurant_settings" ADD CONSTRAINT "restaurant_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payment_methods_tenant_platform_uq" ON "pos"."payment_methods" USING btree ("tenant_id") WHERE "pos"."payment_methods"."is_platform" and "pos"."payment_methods"."deleted_at" is null;--> statement-breakpoint
ALTER TABLE "pos"."products" ADD CONSTRAINT "products_ojol_price_ck" CHECK ("pos"."products"."ojol_price" is null or "pos"."products"."ojol_price" > 0);--> statement-breakpoint
ALTER TABLE "pos"."payment_methods" ADD CONSTRAINT "payment_methods_kind_ck" CHECK ("pos"."payment_methods"."is_cash"::int + "pos"."payment_methods"."is_debit"::int + "pos"."payment_methods"."is_credit"::int + "pos"."payment_methods"."is_wallet"::int + "pos"."payment_methods"."is_online"::int + "pos"."payment_methods"."is_platform"::int = 1);--> statement-breakpoint
ALTER TABLE "pos"."sales" ADD CONSTRAINT "sales_order_type_ck" CHECK (("pos"."sales"."order_type" is null or "pos"."sales"."order_type" in ('dine_in', 'takeaway', 'ojol'))
          and coalesce("pos"."sales"."order_type" = 'ojol', false) = ("pos"."sales"."ojol_app" is not null)
          and ("pos"."sales"."ojol_app" is null or "pos"."sales"."ojol_app" in ('gofood', 'grabfood', 'shopeefood'))
          and ("pos"."sales"."ojol_ref" is null or "pos"."sales"."ojol_app" is not null)
          and ("pos"."sales"."ojol_ref" is null or char_length("pos"."sales"."ojol_ref") between 1 and 40)
          and ("pos"."sales"."table_label" is null or char_length("pos"."sales"."table_label") between 1 and 20)
          and ("pos"."sales"."queue_number" is null) = ("pos"."sales"."queue_day" is null));