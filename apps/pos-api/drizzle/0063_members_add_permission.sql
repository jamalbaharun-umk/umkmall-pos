-- UMK-2153: the new permission "members.add" (add a customer at the till). Existing stores get it on their
-- Kasir, Admin and Pemilik roles (matched ignoring case, like the role names are unique); a store whose roles were
-- never used seeds them from DEFAULT_ROLES on first use. Roles a store made itself are left to the owner.
INSERT INTO "pos"."role_permissions" ("tenant_id", "role_id", "permission")
SELECT r."tenant_id", r."id", 'members.add'
FROM "pos"."roles" r
WHERE lower(r."name") IN ('kasir', 'admin', 'pemilik')
  AND NOT EXISTS (
    SELECT 1 FROM "pos"."role_permissions" rp
    WHERE rp."role_id" = r."id" AND rp."permission" = 'members.add'
  );
