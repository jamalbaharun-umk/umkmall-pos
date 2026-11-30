# UMK-2141 item 5: an expired session on a screen without a loader goes to sign-in

UI QA: with an expired session, `/mulai` and `/catalog/products/impor` showed "Anda tidak punya izin" and
`/pengaturan/panduan` an endless skeleton, instead of the sign-in page.

## Cause

Only `api()` (lib/api.server.ts) sends a signed-out visitor to sign in: it refreshes an owner's session once and
redirects when the refresh is refused or there is no session. The root's `getMe` deliberately never redirects (the
root also renders the sign-in page), so it answers `null`. The three screens have no loader of their own: they read
only the shell's `Me` (`useCan` false → "tidak punya izin") or the guide progress (never loaded → skeleton).

## Fix

- `requireSession` (lib/session-gate.ts): a server function that calls `api('/tenant/me')`, so the usual refresh and
  redirect apply. The three screens take `loader: () => requireSession()`.
- Guard `src/session-gate.guard.test.ts`: every page route (`routes/**/*.tsx`, not `-` files) has a `loader` or
  `beforeLoad`, so a new screen cannot repeat this.

## Definition of Done

- [test] Guard passes; revert-red: without the loader on `/pengaturan/panduan` it fails.
- [qa] Playwright at 375 px with a refused session token: before the fix the three screens show "tidak punya izin"
  or stay blank; after, each lands on the sign-in page. Signed in, all three still open.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.
