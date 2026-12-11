CREATE TABLE "pos"."ai_credit_accounts" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"free_credits" integer DEFAULT 0 NOT NULL,
	"free_period" text,
	"paid_credits" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_credit_accounts_free_ck" CHECK ("pos"."ai_credit_accounts"."free_credits" >= 0),
	CONSTRAINT "ai_credit_accounts_paid_ck" CHECK ("pos"."ai_credit_accounts"."paid_credits" >= 0)
);
--> statement-breakpoint
ALTER TABLE "pos"."ai_credit_accounts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pos"."ai_credit_holds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"actor_kind" text NOT NULL,
	"actor_id" text NOT NULL,
	"credits" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_credit_holds_credits_ck" CHECK ("pos"."ai_credit_holds"."credits" > 0)
);
--> statement-breakpoint
ALTER TABLE "pos"."ai_credit_holds" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pos"."ai_credit_ledger" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"free_delta" integer DEFAULT 0 NOT NULL,
	"paid_delta" integer DEFAULT 0 NOT NULL,
	"actor_kind" text,
	"actor_id" text,
	"provider" text,
	"model" text,
	"input_tokens" integer,
	"output_tokens" integer,
	"cache_read_tokens" integer,
	"cache_write_tokens" integer,
	"cost_micro_usd" bigint,
	"credits_due" integer,
	"ref" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pos"."ai_credit_ledger" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pos"."ai_credit_accounts" ADD CONSTRAINT "ai_credit_accounts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."ai_credit_holds" ADD CONSTRAINT "ai_credit_holds_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."ai_credit_ledger" ADD CONSTRAINT "ai_credit_ledger_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_credit_holds_tenant_idx" ON "pos"."ai_credit_holds" USING btree ("tenant_id","expires_at");--> statement-breakpoint
CREATE INDEX "ai_credit_ledger_tenant_at_idx" ON "pos"."ai_credit_ledger" USING btree ("tenant_id","created_at");