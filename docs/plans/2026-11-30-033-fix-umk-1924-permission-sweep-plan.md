# Permission and tenancy sweep of the 30 Nov merges

Unit: U4 follow-up (launch-readiness loop). Coordinator request: check the PIN gates, the cashier and collector roles
on the new screens, the agent's limits and store A vs store B on every route merged on 30 Nov 2026.

## Goal

One spec that knocks on every new door from every other side: another store, a cashier, a collector, UMKMall's
agent. Fix what it finds.

## Found

- No open door. Store B gets 404 on each store A id (variant groups, holds, customer credit, recipe deduction), a
  cashier gets 403 on the owner's and manager's routes, a collector cannot touch holds, and the agent gets 403 on every
  new route and on void, refund, price change, drawer cash, its own switch, the step-up and the PIN.
- The agent cannot pass a kasbon limit: it cannot send `ownerPin` (422) and is not the solo owner (409).
- Another store's owner PIN never approves a kasbon (422 "PIN salah").
- **Gap (copy at the till):** a cashier asking for the owner's PIN (kasbon past the limit, a drawer correction above
  Rp100.000) heard the owner's own words: "Anda belum membuat PIN pembatalan. Buat dulu di Pengaturan, Keamanan." A
  cashier cannot open Keamanan. The till now hears "Pemilik belum punya PIN. Minta pemilik membuatnya di Pengaturan,
  Keamanan." and, when locked, "... atau minta pemilik membuka kuncinya di Pengaturan, Keamanan." The owner's own
  screen keeps its words.

## Definition of Done

- [test] `test/permission-sweep.e2e-spec.ts`: the checks above. Revert-red proven on the till words.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.

## Files

- `src/void/void-pin.ts` (`OwnerPinReader`), `src/sales/sales.service.ts`,
  `src/cash-corrections/cash-corrections.service.ts`, `test/permission-sweep.e2e-spec.ts`.
