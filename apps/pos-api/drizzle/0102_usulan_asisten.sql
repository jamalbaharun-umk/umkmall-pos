CREATE TABLE "pos"."price_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"old_price" bigint NOT NULL,
	"new_price" bigint NOT NULL,
	"effective_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"applied_at" timestamp with time zone,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "price_changes_ck" CHECK ("pos"."price_changes"."old_price" >= 0 and "pos"."price_changes"."new_price" > 0 and "pos"."price_changes"."status" in ('pending', 'applied', 'undone'))
);
--> statement-breakpoint
ALTER TABLE "pos"."price_changes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pos"."proposal_dismissals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"key" text NOT NULL,
	"until" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "proposal_dismissals_kind_ck" CHECK ("pos"."proposal_dismissals"."kind" in ('price', 'winback', 'kasbon', 'restock'))
);
--> statement-breakpoint
ALTER TABLE "pos"."proposal_dismissals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pos"."proposal_outreach" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"member_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "proposal_outreach_kind_ck" CHECK ("pos"."proposal_outreach"."kind" in ('winback', 'kasbon'))
);
--> statement-breakpoint
ALTER TABLE "pos"."proposal_outreach" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pos"."proposal_settings" (
	"tenant_id" uuid NOT NULL,
	"price_target_percent" integer DEFAULT 10 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "proposal_settings_tenant_id_pk" PRIMARY KEY("tenant_id"),
	CONSTRAINT "proposal_settings_target_ck" CHECK ("pos"."proposal_settings"."price_target_percent" between 1 and 90)
);
--> statement-breakpoint
ALTER TABLE "pos"."proposal_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pos"."price_changes" ADD CONSTRAINT "price_changes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."price_changes" ADD CONSTRAINT "price_changes_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "pos"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."proposal_dismissals" ADD CONSTRAINT "proposal_dismissals_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."proposal_outreach" ADD CONSTRAINT "proposal_outreach_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."proposal_outreach" ADD CONSTRAINT "proposal_outreach_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "pos"."members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."proposal_settings" ADD CONSTRAINT "proposal_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "price_changes_due_idx" ON "pos"."price_changes" USING btree ("status","effective_at");--> statement-breakpoint
CREATE INDEX "price_changes_tenant_idx" ON "pos"."price_changes" USING btree ("tenant_id","product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "proposal_dismissals_key_uq" ON "pos"."proposal_dismissals" USING btree ("tenant_id","kind","key");--> statement-breakpoint
CREATE INDEX "proposal_outreach_member_idx" ON "pos"."proposal_outreach" USING btree ("tenant_id","kind","member_id","created_at");