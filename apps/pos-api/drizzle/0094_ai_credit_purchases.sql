CREATE TABLE "pos"."ai_credit_purchases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"package_code" text NOT NULL,
	"amount" bigint NOT NULL,
	"credits" integer NOT NULL,
	"method" text NOT NULL,
	"status" text DEFAULT 'awaiting_payment' NOT NULL,
	"actor_kind" text NOT NULL,
	"actor_id" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"payment_id" text,
	"paid_at" timestamp with time zone,
	"credits_expire_at" timestamp with time zone,
	"credits_left" integer DEFAULT 0 NOT NULL,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_credit_purchases_amount_ck" CHECK ("pos"."ai_credit_purchases"."amount" > 0),
	CONSTRAINT "ai_credit_purchases_credits_ck" CHECK ("pos"."ai_credit_purchases"."credits" > 0),
	CONSTRAINT "ai_credit_purchases_left_ck" CHECK ("pos"."ai_credit_purchases"."credits_left" >= 0 and "pos"."ai_credit_purchases"."credits_left" <= "pos"."ai_credit_purchases"."credits"),
	CONSTRAINT "ai_credit_purchases_paid_ck" CHECK (("pos"."ai_credit_purchases"."status" = 'paid') = ("pos"."ai_credit_purchases"."paid_at" is not null)
          and ("pos"."ai_credit_purchases"."status" = 'paid') = ("pos"."ai_credit_purchases"."credits_expire_at" is not null)
          and ("pos"."ai_credit_purchases"."status" = 'paid' or "pos"."ai_credit_purchases"."credits_left" = 0))
);
--> statement-breakpoint
ALTER TABLE "pos"."ai_credit_purchases" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pos"."ai_credit_purchases" ADD CONSTRAINT "ai_credit_purchases_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_credit_purchases_key_uq" ON "pos"."ai_credit_purchases" USING btree ("tenant_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "ai_credit_purchases_tenant_at_idx" ON "pos"."ai_credit_purchases" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE INDEX "ai_credit_purchases_awaiting_idx" ON "pos"."ai_credit_purchases" USING btree ("created_at") WHERE "pos"."ai_credit_purchases"."status" = 'awaiting_payment';--> statement-breakpoint
CREATE INDEX "ai_credit_purchases_lots_idx" ON "pos"."ai_credit_purchases" USING btree ("tenant_id","credits_expire_at") WHERE "pos"."ai_credit_purchases"."credits_left" > 0;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_credit_ledger_purchase_uq" ON "pos"."ai_credit_ledger" USING btree ("tenant_id","ref") WHERE "pos"."ai_credit_ledger"."kind" = 'purchase';