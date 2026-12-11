CREATE TABLE "pos"."assistant_drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"actor_kind" text NOT NULL,
	"actor_id" text NOT NULL,
	"tool" text NOT NULL,
	"input" jsonb NOT NULL,
	"view" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"result_ref" text,
	"message" text,
	"saving_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pos"."assistant_drafts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pos"."assistant_settings" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"write_enabled" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pos"."assistant_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pos"."assistant_drafts" ADD CONSTRAINT "assistant_drafts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."assistant_settings" ADD CONSTRAINT "assistant_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assistant_drafts_tenant_idx" ON "pos"."assistant_drafts" USING btree ("tenant_id","created_at");