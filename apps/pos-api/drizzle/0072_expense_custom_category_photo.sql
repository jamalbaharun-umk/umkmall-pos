ALTER TABLE "pos"."expenses" ADD COLUMN "custom_category" text;--> statement-breakpoint
ALTER TABLE "pos"."expenses" ADD COLUMN "photo_key" text;--> statement-breakpoint
ALTER TABLE "pos"."expenses" ADD COLUMN "photo_content_type" text;--> statement-breakpoint
ALTER TABLE "pos"."expenses" ADD CONSTRAINT "expenses_custom_ck" CHECK ("pos"."expenses"."custom_category" is null or "pos"."expenses"."category" = 'lainnya');--> statement-breakpoint
ALTER TABLE "pos"."expenses" ADD CONSTRAINT "expenses_photo_ck" CHECK (("pos"."expenses"."photo_key" is null) = ("pos"."expenses"."photo_content_type" is null));