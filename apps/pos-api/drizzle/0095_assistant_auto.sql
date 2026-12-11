CREATE TABLE "pos"."assistant_auto_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"day" date NOT NULL,
	"status" text NOT NULL,
	"body" text,
	"facts" jsonb NOT NULL,
	"credits" integer DEFAULT 0 NOT NULL,
	"reason" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_try_at" timestamp with time zone,
	"draft_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assistant_auto_messages_credits_ck" CHECK ("pos"."assistant_auto_messages"."credits" >= 0)
);
--> statement-breakpoint
ALTER TABLE "pos"."assistant_auto_messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pos"."assistant_auto_seen" (
	"tenant_id" uuid NOT NULL,
	"actor_kind" text NOT NULL,
	"actor_id" text NOT NULL,
	"seen_at" timestamp with time zone NOT NULL,
	CONSTRAINT "assistant_auto_seen_tenant_id_actor_kind_actor_id_pk" PRIMARY KEY("tenant_id","actor_kind","actor_id")
);
--> statement-breakpoint
ALTER TABLE "pos"."assistant_auto_seen" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pos"."assistant_settings" ADD COLUMN "auto_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pos"."assistant_settings" ADD COLUMN "auto_summary" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pos"."assistant_settings" ADD COLUMN "auto_alerts" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pos"."assistant_settings" ADD COLUMN "auto_promo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pos"."assistant_settings" ADD COLUMN "auto_hour" integer DEFAULT 7 NOT NULL;--> statement-breakpoint
ALTER TABLE "pos"."assistant_settings" ADD COLUMN "auto_alert_kinds" text[] DEFAULT '{stock_low,kasbon_due,sales_drop,cash_diff}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "pos"."assistant_settings" ADD COLUMN "auto_monthly_cap" integer DEFAULT 40 NOT NULL;--> statement-breakpoint
ALTER TABLE "pos"."assistant_settings" ADD COLUMN "auto_prompt_dismissed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pos"."assistant_auto_messages" ADD CONSTRAINT "assistant_auto_messages_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."assistant_auto_seen" ADD CONSTRAINT "assistant_auto_seen_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "assistant_auto_messages_day_uq" ON "pos"."assistant_auto_messages" USING btree ("tenant_id","kind","day");