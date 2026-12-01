DROP INDEX "pos"."categories_tenant_name_uq";--> statement-breakpoint
ALTER TABLE "pos"."categories" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "categories_tenant_name_uq" ON "pos"."categories" USING btree ("tenant_id",lower("name")) WHERE "pos"."categories"."deleted_at" is null;