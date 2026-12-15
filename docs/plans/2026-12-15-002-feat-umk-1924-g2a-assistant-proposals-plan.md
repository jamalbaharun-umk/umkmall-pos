# G2a Usulan asisten: proposals the owner approves

Unit G2a of the growth plan (owner 2026-12-15, "lakukan semua poin"; PRD and units in the project's
`tokolio-growth-10000x` note). Design 84 (persona round 2, findings fixed). Refs: UMK-1924 U5.

## Goal

The POS notices four things an owner usually finds too late and proposes one action for each. Nothing changes
until a person presses a button, and the POS never sends a message itself.

1. **Harga**: the last approved purchase of a product cost more than the one before it (within 60 days) and its
   margin fell under the store's target (default 10% of the selling price). Proposal: the lowest price, rounded up
   to Rp500, that reaches the target. **Sekarang** or **Besok pagi** (05.00 store time); **Urungkan** for 15 minutes
   while nobody changed the price since. At most 5 cards, the thinnest margin first.
2. **Pelanggan lama**: a customer with 3 or more visit days who has been gone for 3 weeks and 3 times their usual
   gap (at most 120 days). The owner picks people, edits one message and opens WhatsApp per person; an opt-in
   Rp5.000 voucher (14 days, quota = people picked) is made through `POST /vouchers`. A person is proposed again only
   30 days after a message was opened.
3. **Kasbon**: open kasbon past its due date for 7 days or more, per customer, not reminded in the last 7 days.
   Per-person editable reminder. Younger overdue kasbon is counted, not listed.
4. **Belanja**: the G1a restock list for 3 days, linked to **Daftar belanja**.

Rules, not AI: free, no credits. Never a judgement of staff. **Abaikan 14 hari** hides a card (price cards per
`product:price`, so a new price brings a new card).

## Access

- `GET /proposals`: `reports.view` sees price and (with `purchasing.manage`) restock, and with `members.manage` the
  win-back card (it lists names and phones); `receivables.manage` sees kasbon. Neither: 403.
- Dismiss and outreach follow the card's permission; `POST /proposals/price` and its undo need `catalog.manage`;
  settings: read `reports.view`, write `catalog.manage`; `GET /proposals/price-changes/recent` (till tag) needs
  `sales.create`.

## Data

Migration `0102_usulan_asisten`: `proposal_settings`, `proposal_dismissals`, `proposal_outreach`, `price_changes`
(pending/applied/undone). All in `pos`, RLS, `tenant_id` FK (purge covers them). A pending change is applied by a job
(`POS_PRICE_CHANGE_INTERVAL_SECONDS`, 60 by default, 0 in tests) under `for update skip locked`.

## Review follow-up (PR 325)

- The job drops a scheduled change (status `undone`) when the product's price no longer equals `old_price` (changed by
  hand) or the product was deleted, never writing over the newer price.
- Audit events `price_change` (now, scheduled, and applied by the job, by the approver) and `price_change_undo`,
  written in the action's transaction; shown in Log aktivitas.

## Screens

- `/usulan` (nav **Usulan asisten**, `reports.view`, guide entry): tabs with counts, the four cards, loading, empty
  and error states, people lists paged with `ListPager`.
- Till: **Harga baru** badge on a product whose price changed in the last 24 hours.

## Definition of Done

- [test] `proposals/rules.spec.ts`: margin, proposed price, lapsed rule.
- [test] `test/proposals.e2e-spec.ts`: price now and undo, tomorrow and the job, dismiss and undo, win-back with
  outreach, kasbon (7-day rule, young count), cashier sees kasbon only and is refused price and dismiss, 422s,
  target, cross-tenant 404s.
- [test] pos-web `-usulan.test.ts`: tab counts, greeting, messages with and without voucher, voucher dates, paging.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.
- [qa] Mac browser QA on a copy database (never `pos_local`): each card, phone and desktop, owner and cashier.
- [manual] README feature row and how-to step.

## Not in this unit

Dashboard card for proposals; agent tool; sending messages by API (WhatsApp stays wa.me).
