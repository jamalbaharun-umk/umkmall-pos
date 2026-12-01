-- R7 a5-16: the default Kasir role may take a kasbon instalment at the till ("receivables.manage"). Existing stores get
-- it on their Kasir role (matched ignoring case, like the role names are unique); a store whose roles were never used
-- seeds them from DEFAULT_ROLES on first use. Roles a store made itself are left to the owner.
INSERT INTO "pos"."role_permissions" ("tenant_id", "role_id", "permission")
SELECT r."tenant_id", r."id", 'receivables.manage'
FROM "pos"."roles" r
WHERE lower(r."name") = 'kasir'
  AND NOT EXISTS (
    SELECT 1 FROM "pos"."role_permissions" rp
    WHERE rp."role_id" = r."id" AND rp."permission" = 'receivables.manage'
  );
