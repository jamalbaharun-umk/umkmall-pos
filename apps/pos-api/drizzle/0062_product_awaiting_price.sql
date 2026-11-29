ALTER TABLE "pos"."products" ADD COLUMN "awaiting_price" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Products a template made before this column (Rp0, off the till, not an ingredient) keep waiting for "Isi harga".
UPDATE "pos"."products" SET "awaiting_price" = true
WHERE "selling_price" = 0 AND "is_active" = false AND "type" <> 'ingredient' AND "deleted_at" IS NULL;
