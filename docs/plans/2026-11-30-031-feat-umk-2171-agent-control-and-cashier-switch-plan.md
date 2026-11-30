# UMK-2171, UMK-2172: Asisten UMKMall controls and "Ganti kasir" (design 64)

Unit: U4/U9 follow-up from the launch-readiness loop (persona-approved design 64,
https://claude.ai/artifact/MNmBFWoR26f9aLkSqmLVnR).

## Goal

1. The owner sees what UMKMall's agent did and can turn it off or on from one screen. Every agent action that changes
   the store is in Log aktivitas under a new group, "Asisten".
2. A cashier hands the till to the next cashier without closing the shift ("Ganti kasir"), and a long cashier list
   gets a name search.

## Decisions

- The agent's actions are recorded with the existing audit log (`recordAudit` in the action's transaction), group
  `agent`: `agent_sale`, `agent_stock_in`, `agent_product_create`, `agent_receivable_payment`. The owner's switch
  records `agent_access_off` / `agent_access_on` under `access`. The owner's own actions write no agent row.
- A stock-in replay (same idempotency key) writes no second row: the row is written only when the order was received
  in this call.
- The screen is owner only. The menu entry uses `payments.manage` (held by Pemilik alone by default); pos-api checks
  the session kind on `/agent/access` too.
- "Ganti kasir" is the existing `/keluar` POST with `ke=kasir`, which lands on `/kasir/masuk`. The shift is not closed;
  a cashier session has no server-side record to end, so clearing the cookie is the sign-out. A cashier on "Buka laci
  kas" gets the same button instead of "Kembali ke dasbor" (a dashboard they cannot open).
- An unpaid cart is never dropped (coordinator 2026-11-30): "Ganti kasir" and "Keluar" with items in the cart ask
  "Keranjang belum dibayar. Tahan keranjang dulu?" with "Kembali" and "Tahan dan ganti kasir" / "Tahan dan keluar",
  which holds the cart (UMK-2155) and leaves only once the hold is saved.
- The picker shows "Cari nama" when there are more than 6 cashiers; every word typed must be in the name.

## Definition of Done

- [test] `test/agent-audit.e2e-spec.ts`: agent product, stock-in (with a replay), sale and instalment are logged once
  each in group `agent` with actor kind `agent`; the owner's own actions are not; revoke and enable are logged under
  `access` and a revoked agent gets 401. Revert-red proven on `agent_sale`.
- [test] `-log-helpers.test.ts`: labels and detail text for the new events, the "Asisten" filter.
- [test] `-asisten.test.ts`: today's count, clock in the store timezone, latest action text.
- [test] `lib/sign-in.test.ts`: `afterSignOut` lands "Ganti kasir" on the picker and anything unknown on the sign-in.
- [test] `-picker.test.ts`: the name filter.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.
- [qa] Pengaturan > Asisten UMKMall at 375 px and 1280 px: on, off, error, today's actions; the till's "Ganti kasir".

## Files

- pos-api: `src/audit/events.ts`, `src/agent/usage.ts`, `src/agent/access.controller.ts`, `src/sales/sales.service.ts`,
  `src/receivables/receivables.controller.ts`, `src/catalog/catalog.{service,controller}.ts`,
  `src/purchasing/purchasing.{service,controller}.ts`, `test/agent-audit.e2e-spec.ts`.
- pos-web: `routes/pengaturan/asisten.tsx`, `-asisten.ts`, `-asisten-api.ts`, `-log-helpers.ts`, `log-aktivitas.tsx`,
  `nav.ts`, `routes/keluar.ts`, `lib/sign-in.ts`, `components/shell.tsx` (`useIsCashier`),
  `routes/kasir/index.tsx`, `-cashier-switch.tsx`, `masuk.tsx`, `-picker.ts`.
