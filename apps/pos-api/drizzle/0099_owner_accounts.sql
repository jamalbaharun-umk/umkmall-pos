CREATE TABLE "pos"."accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clerk_user_id" text,
	"umkmall_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "accounts_clerk_user_id_unique" UNIQUE("clerk_user_id"),
	CONSTRAINT "accounts_umkmall_user_id_unique" UNIQUE("umkmall_user_id"),
	CONSTRAINT "accounts_clerk_user_id_ck" CHECK ("pos"."accounts"."clerk_user_id" is null or "pos"."accounts"."clerk_user_id" ~ '^[A-Za-z0-9_]{1,64}$')
);
--> statement-breakpoint
ALTER TABLE "pos"."accounts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pos"."tenants" DROP CONSTRAINT "tenants_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "pos"."accounts" ADD CONSTRAINT "accounts_umkmall_user_id_users_id_fk" FOREIGN KEY ("umkmall_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
-- Every store made before Clerk keeps its id: one account per store, id = umkmall_user_id = tenants.user_id.
INSERT INTO "pos"."accounts" ("id", "umkmall_user_id") SELECT "user_id", "user_id" FROM "pos"."tenants";--> statement-breakpoint
ALTER TABLE "pos"."tenants" ADD CONSTRAINT "tenants_user_id_accounts_id_fk" FOREIGN KEY ("user_id") REFERENCES "pos"."accounts"("id") ON DELETE restrict ON UPDATE no action;