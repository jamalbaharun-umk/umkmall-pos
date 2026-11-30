CREATE TABLE "pos"."stock_write_offs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"qty" integer NOT NULL,
	"reason" text NOT NULL,
	"note" text,
	"cost_total" bigint NOT NULL,
	"actor_id" uuid NOT NULL,
	"idempotency_key" text NOT NULL,
	"request_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_write_offs_tenant_id_id_unique" UNIQUE("tenant_id","id"),
	CONSTRAINT "stock_write_offs_qty_ck" CHECK ("pos"."stock_write_offs"."qty" > 0),
	CONSTRAINT "stock_write_offs_cost_ck" CHECK ("pos"."stock_write_offs"."cost_total" >= 0),
	CONSTRAINT "stock_write_offs_reason_ck" CHECK ("pos"."stock_write_offs"."reason" in ('damaged', 'lost', 'expired', 'own_use'))
);
--> statement-breakpoint
ALTER TABLE "pos"."stock_write_offs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pos"."stock_movements" DROP CONSTRAINT "stock_movements_reason_ck";--> statement-breakpoint
ALTER TABLE "pos"."stock_write_offs" ADD CONSTRAINT "stock_write_offs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."stock_write_offs" ADD CONSTRAINT "stock_write_offs_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "pos"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "stock_write_offs_key_uq" ON "pos"."stock_write_offs" USING btree ("tenant_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "stock_write_offs_tenant_time_idx" ON "pos"."stock_write_offs" USING btree ("tenant_id","created_at");--> statement-breakpoint
ALTER TABLE "pos"."stock_movements" ADD CONSTRAINT "stock_movements_reason_ck" CHECK ("pos"."stock_movements"."reason" in ('opening', 'sale', 'sale_void', 'purchase', 'opname', 'purchase_return', 'purchase_return_reversal', 'production', 'production_use', 'write_off'));