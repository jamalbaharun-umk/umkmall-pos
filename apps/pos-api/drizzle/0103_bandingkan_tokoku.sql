CREATE TABLE "pos"."benchmark_members" (
	"tenant_id" uuid NOT NULL,
	"province" text NOT NULL,
	"city" text NOT NULL,
	"district" text NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"joined_by" uuid NOT NULL,
	"checked_at" timestamp with time zone,
	CONSTRAINT "benchmark_members_tenant_id_pk" PRIMARY KEY("tenant_id")
);
--> statement-breakpoint
ALTER TABLE "pos"."benchmark_members" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pos"."benchmark_snapshots" (
	"tenant_id" uuid NOT NULL,
	"business_type" text NOT NULL,
	"computed_at" timestamp with time zone NOT NULL,
	"month_to" text NOT NULL,
	"growth_pct" integer,
	"margin_pct" integer,
	"basket" bigint,
	"stock_days" integer,
	"qris_pct" integer,
	"peak_hour" integer,
	CONSTRAINT "benchmark_snapshots_tenant_id_pk" PRIMARY KEY("tenant_id"),
	CONSTRAINT "benchmark_snapshots_peak_ck" CHECK ("pos"."benchmark_snapshots"."peak_hour" is null or "pos"."benchmark_snapshots"."peak_hour" between 0 and 22)
);
--> statement-breakpoint
ALTER TABLE "pos"."benchmark_snapshots" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pos"."benchmark_members" ADD CONSTRAINT "benchmark_members_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."benchmark_snapshots" ADD CONSTRAINT "benchmark_snapshots_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "pos"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "benchmark_members_region_ix" ON "pos"."benchmark_members" USING btree ("province","city","district");