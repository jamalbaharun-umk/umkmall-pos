# UMK-2084: a POS refusal after UMKMall's verify ends the native session and says why

Found in the local OTP test (26 Nov 2026). UMKMall verified the code and opened a native session (31 days), then
pos-api refused because the UMKMall user has no `public.users` row in the POS database (split or misconfigured
databases). The native session stayed open, and pos-web showed the 401 text "Demi keamanan, sesi Anda berakhir".

## Goal

When pos-api refuses after a successful verify, the session UMKMall just opened is ended and the owner reads the
real reason.

## Design

- `POST /auth/otp/verify`: everything after UMKMall's answer that can still refuse (store lookup or creation, token
  issue) runs in one `try`. On any failure pos-api calls `DELETE /mobile/v1/auth/session` with the native access
  token it just got (as it already does for a refused consent record or a missing refresh token), then rethrows.
- The missing account answers 409 `umkmall_account_missing` "Akun UMKMall ini belum terhubung ke POS." instead of
  401: a 401 means an expired session to every client. The refresh keeps its 401 (there the session does end).
- pos-web: `describeError` gives the code its own text and next step (sign in with the store owner's number, or
  quote the code to UMKMall support), no "Masuk lagi" button.

## Definition of Done

- [test] Verify for a UMKMall user with no users row: 409 with the code, no session in the answer, exactly one
  `DELETE /mobile/v1/auth/session` with the native access token (replaces the old "401, not a 500" test).
- [test] Revert-red: without the DELETE the test fails.
- [test] pos-web: the code is described without "sesi berakhir" and with no sign-in action.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.

## Not covered

- Against a real UMKMall apps/api: the fake native server in `test/otp-sign-in.e2e-spec.ts` stands in.
