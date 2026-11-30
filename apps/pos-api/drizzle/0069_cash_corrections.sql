CREATE TABLE "pos"."cash_corrections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"target_type" text NOT NULL,
	"target_id" uuid NOT NULL,
	"shift_id" uuid,
	"mode" text NOT NULL,
	"original_amount" bigint NOT NULL,
	"corrected_amount" bigint NOT NULL,
	"adjustment" bigint NOT NULL,
	"lands" text NOT NULL,
	"reason_code" text NOT NULL,
	"note" text,
	"approved_by" uuid,
	"actor_id" uuid NOT NULL,
	"actor_kind" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"request_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_corrections_ck" CHECK ("pos"."cash_corrections"."original_amount" > 0 and "pos"."cash_corrections"."corrected_amount" >= 0
          and "pos"."cash_corrections"."corrected_amount" <> "pos"."cash_corrections"."original_amount" and "pos"."cash_corrections"."adjustment" <> 0
          and ("pos"."cash_corrections"."mode" = 'correct' or "pos"."cash_corrections"."corrected_amount" = 0))
);
--> statement-breakpoint
ALTER TABLE "pos"."cash_corrections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pos"."cash_corrections" ADD CONSTRAINT "cash_corrections_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cash_corrections_shift_idx" ON "pos"."cash_corrections" USING btree ("tenant_id","shift_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cash_corrections_tenant_key_uq" ON "pos"."cash_corrections" USING btree ("tenant_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "cash_corrections_target_uq" ON "pos"."cash_corrections" USING btree ("tenant_id","target_type","target_id");