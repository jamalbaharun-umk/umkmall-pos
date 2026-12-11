-- Links an existing store to its owner's Clerk account (plan 2026-12-11-009). Run by an operator, as pos_app, once the
-- owner has signed in with Google at least once (that sign-in made a new, empty store for the Clerk user).
--
-- psql -v store=<tenant id of the existing store> -v clerk=<Clerk user id, user_...> -f ops/link-clerk-account.sql
--
-- A store made before Clerk has an account with no Clerk id; the POS cannot know which Google account is its owner's,
-- so this step is manual. The empty store the first Google sign-in made is left as it is: check it has no sales,
-- then remove it with the purge, never by hand.
BEGIN;
-- The Clerk id moves from the empty store's account to the existing store's account.
UPDATE pos.accounts SET clerk_user_id = NULL WHERE clerk_user_id = :'clerk';
UPDATE pos.accounts SET clerk_user_id = :'clerk'
 WHERE id = (SELECT user_id FROM pos.tenants WHERE id = :'store'::uuid)
   AND clerk_user_id IS NULL;
-- Exactly one account must now carry the Clerk id, the existing store's.
SELECT t.id AS store, a.id AS account, a.clerk_user_id
  FROM pos.accounts a JOIN pos.tenants t ON t.user_id = a.id
 WHERE a.clerk_user_id = :'clerk';
COMMIT;
