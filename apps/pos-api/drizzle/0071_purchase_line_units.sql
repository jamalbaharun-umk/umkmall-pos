ALTER TABLE "pos"."purchase_order_lines" ADD COLUMN "unit_name" text;--> statement-breakpoint
ALTER TABLE "pos"."purchase_order_lines" ADD COLUMN "unit_qty" integer;--> statement-breakpoint
ALTER TABLE "pos"."purchase_order_lines" ADD COLUMN "unit_count" integer;--> statement-breakpoint
ALTER TABLE "pos"."purchase_order_lines" ADD COLUMN "unit_price" bigint;--> statement-breakpoint
ALTER TABLE "pos"."purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_unit_ck" CHECK (("pos"."purchase_order_lines"."unit_name" is null and "pos"."purchase_order_lines"."unit_qty" is null and "pos"."purchase_order_lines"."unit_count" is null and "pos"."purchase_order_lines"."unit_price" is null)
          or ("pos"."purchase_order_lines"."unit_name" is not null and "pos"."purchase_order_lines"."unit_qty" >= 2 and "pos"."purchase_order_lines"."unit_count" > 0 and "pos"."purchase_order_lines"."unit_price" >= 0
              and "pos"."purchase_order_lines"."qty" = "pos"."purchase_order_lines"."unit_count" * "pos"."purchase_order_lines"."unit_qty"));