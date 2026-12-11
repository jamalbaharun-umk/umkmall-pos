# UMK-1924: owner sign-in through Clerk (social login), no UMKMall

Owner decision 2026-12-11 (thread "Replace UMKMall login with social login"): Tokolio no longer signs owners in
through UMKMall. Owners sign in with a social account (Google first) through Clerk. Clerk was chosen over a
self-hosted library knowing it has no WhatsApp code and keeps account data at Clerk.

## Goal

An owner opens app.tokolio.com, presses "Masuk dengan Google", and lands in their store. A new Google account gets
a new store, like the old first WhatsApp sign-in. Everything after the sign-in (POS session token, PIN sign-in of
cashiers, device pairing, helper handover, fresh sign-in for the owner's PIN) works as before.

## Design

- **Clerk proves who the person is; pos-api still issues the POS session.** pos-web runs Clerk in the browser
  (`@clerk/react`). After a Clerk sign-in the page sends the Clerk session token to pos-web, which hands it to
  pos-api `POST /auth/clerk/sign-in`. pos-api verifies it (`@clerk/backend` `verifyToken`, signature, expiry,
  `azp` against `CLERK_AUTHORIZED_PARTIES`) in `src/auth/clerk.ts`, the one file that reads the Clerk keys, and
  answers the usual 15-minute POS session. pos-api never stores a Clerk token.
- **Accounts are the POS's own** (`pos.accounts`): `id` (uuid, the owner's actor id and `tenants.user_id`),
  `clerk_user_id` (unique, null for an account that never used Clerk) and `umkmall_user_id` (unique, FK to
  `public.users`, null for a Clerk account). Migration: one account per existing store with
  `id = umkmall_user_id = tenants.user_id`, then `tenants.user_id` points at `pos.accounts` (RESTRICT). So every
  existing id stays the same: actor ids, the purge, UMKMall's archival read of `pos.tenants (id, user_id)` and the
  agent session keep working for stores made through UMKMall. `accounts` has no `tenant_id` (it is above the
  store, like `tenants`) and is exempt in the RLS and purge guards; RLS is on.
- **Fresh sign-in comes from Clerk's own clock.** The token's `fva[0]` is the minutes since the person last proved
  their first factor. The sign-in route stamps `signedInAt = iat - fva[0] * 60`, so `freshSignIn` keeps meaning "a
  sign-in at most `FRESH_SIGN_IN_SECONDS` ago". The refresh route (`POST /auth/clerk/refresh`) never stamps it.
- **Refresh** uses the Clerk `__session` cookie that Clerk keeps current on the app's own domain: pos-web's `api()`
  sends it on a 401. When it has expired (the tab was closed), the refresh fails and the sign-in page, where Clerk
  renews its session in the browser, continues the sign-in without a click (as a refresh, not a fresh sign-in).
- **Parking** (helper handover, UMK-2124) uses the Clerk session id (`sid`) where it used UMKMall's native session
  id: `nativeSidHash` is its hash, and the Clerk refresh refuses a parked one.
- **Sign-out** (Keluar, Masuk lagi, a cashier's PIN sign-in on the owner's browser) ends the Clerk session:
  pos-web sends the last `__session` token to `POST /auth/clerk/sign-out`, pos-api checks its signature (expiry
  allowed) and revokes that session at Clerk; the sign-in page also signs Clerk out in the browser.
- **The owner's step-up** (first PIN, forgotten PIN) is "Masuk lagi" (sign out, sign in with Google again, land
  on Keamanan), the UMK-2054 path that already exists. The WhatsApp code dialog shows only where Clerk is off.
- **Switch:** Clerk is on in pos-api when `CLERK_SECRET_KEY` is set (`CLERK_JWT_KEY` optional for networkless
  checks; `CLERK_AUTHORIZED_PARTIES` required in production) and in pos-web when `CLERK_PUBLISHABLE_KEY` is set
  (read at run time, so one image serves any environment). Off, the Clerk routes answer 404 and the sign-in page
  says owner sign-in is not set up (the cashier PIN still works).
- **The WhatsApp sign-in is removed** (owner, 2026-12-11 19:13 WIB: "hapus login pakai whatsapp"): the OTP routes, the
  WhatsApp step-up (UMK-2121), UMKMall's native refresh and sign-out, `UMKMALL_API_URL`, and the screens and tests for
  them. The agent session of UMKMall's Teman AI (`/auth/agent/session`) stays as it is.
- **Linking an existing store** to a Clerk account is an operator step (`ops/link-clerk-account.sql`): a store
  made through UMKMall has no Clerk id, and the POS cannot know which Google account is its owner's.
- Which social providers show is set in Clerk's dashboard; the page has one button per provider we list in
  `CLERK_PROVIDERS` (Google by default).

## Definition of Done

- [test] `POST /auth/clerk/sign-in` with a valid token makes an account and a store on first use and answers the
  same store after; a fresh `fva` stamps a sign-in, an old one does not.
- [test] Bad signature, expired token, wrong `azp`, missing `sub` answer 401; Clerk off answers 404.
- [test] `POST /auth/clerk/refresh` never stamps a sign-in and refuses a parked `sid` (403 `session_parked`).
- [test] `POST /auth/clerk/sign-out` revokes the token's session at Clerk (fake Clerk API) and accepts an expired
  token, never a forged one.
- [test] Migration keeps existing stores: their account id equals their old user id; RLS on `accounts`.
- [test] Only `src/auth/clerk.ts` and `config.ts` read the Clerk keys (guard).
- [test] pos-web: the refresh and sign-out send Clerk's token to the right pos-api route; Clerk helpers (unit).
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.
- [manual] With a Clerk development instance: sign in with Google on localhost, reach the dashboard, sign out.

## Files

pos-api: `src/auth/clerk.ts` (new), `src/auth/auth.controller.ts`, `src/config.ts`, `src/db/schema/accounts.ts`
(new), `src/db/schema/tenants.ts`, `src/db/schema/index.ts`, `drizzle/0099_*`, tests
`test/clerk-sign-in.e2e-spec.ts` (new), guard updates. pos-web: `src/lib/clerk.ts`, `src/lib/session.server.ts`,
`src/lib/api.server.ts`, `src/routes/__root.tsx`, `src/routes/-owner-sign-in.tsx`, `src/routes/-clerk-api.ts`
(new), `src/routes/-clerk-sign-in.tsx` (new), `src/routes/masuk/sso.tsx` (new), `src/components/clerk-keep-alive.tsx`
(new), `src/components/owner-code-dialog.tsx`. Docs: `.env.example`,
`CLAUDE.md`, `docs/DEPLOYMENT.md` where it exists, `ops/link-clerk-account.sql`.

## Not in this unit

Account deletion for Clerk accounts (the purge still asks UMKMall, so a
Clerk-only store cannot be purged yet); Clerk's own sign-in widgets; the Android app's owner sign-in.
