ALTER TABLE "pos"."agent_access" ALTER COLUMN "enabled" SET DEFAULT false;--> statement-breakpoint
ALTER TABLE "pos"."agent_access" ADD COLUMN "write_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- V3-06: a store that existed keeps its state: no row meant on, so it gets a row; "Mencatat" follows "Membaca".
INSERT INTO "pos"."agent_access" ("tenant_id", "enabled") SELECT "id", true FROM "pos"."tenants" ON CONFLICT ("tenant_id") DO NOTHING;--> statement-breakpoint
UPDATE "pos"."agent_access" SET "write_enabled" = "enabled";
