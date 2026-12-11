CREATE TABLE "pos"."assistant_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"connector" text NOT NULL,
	"account_ref" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pos"."assistant_connections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pos"."assistant_outbound_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"persona" text,
	"connector" text NOT NULL,
	"action" text NOT NULL,
	"target" text NOT NULL,
	"actor_kind" text NOT NULL,
	"actor_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pos"."assistant_outbound_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pos"."assistant_connections" ADD CONSTRAINT "assistant_connections_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."assistant_outbound_log" ADD CONSTRAINT "assistant_outbound_log_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "assistant_connections_tenant_connector_uq" ON "pos"."assistant_connections" USING btree ("tenant_id","connector");--> statement-breakpoint
CREATE INDEX "assistant_outbound_log_tenant_idx" ON "pos"."assistant_outbound_log" USING btree ("tenant_id","created_at");