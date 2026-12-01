# Wholesale customer price (a6-18)

Unit: U4 follow-up (final persona round, area a6). Finding a6-18 in
`/mnt/project-files/qa/persona-final/F-open-a6-a7-a8.md`: wholesale prices depend only on quantity, so a building
project or a reseller who buys a few at a time pays retail.

## Goal

The owner marks a customer "Harga grosir". At the till, that customer pays each product's lowest wholesale tier price at
any quantity. There is still one set of tiers per product, so no new price lists are needed.

## Rules

- `members.wholesale` (boolean, default false). The owner or an admin sets it on the customer form (`members.manage`).
  A cashier adding a customer at the till (`POST /members/quick`) cannot set it.
- Pricing (`catalog/pricing.ts`, `priceLines(..., { wholesale })`): when the sale has a wholesale customer, a base-unit
  line takes the product's cheapest tier, and there is no "Tambah N lagi" hint. Another unit (a dus) keeps its fixed
  price. A product without tiers keeps its normal price.
- The server reads the flag from the sale's `memberId`, scoped to the session's tenant, inside the sale's transaction.
  `POST /sales/quote` takes `memberId` for the same answer. Another store's member gives no wholesale price, and the sale
  is refused as before.
- The applied tier is stored on the line as usual, so the receipt shows "Harga grosir" and what it saved. The 30% PIN
  gate measures against this server price.
- Migration `0075_member_wholesale` (a column with a default; safe for a rolling deploy).

## Definition of Done

- [test] `pricing.spec.ts`: wholesale takes the cheapest tier at qty 1, a dus keeps its price, no tiers means no change.
  Proven by revert-red.
- [test] `test/units-wholesale.e2e-spec.ts`:
  - The quote and the sale price a wholesale customer at 3,200 for 2 pcs, while a retail customer pays 3,500.
  - Switching the flag off restores retail pricing.
  - Another store's member gives no price, and the sale is refused with 422.
  - The quick-add route refuses `wholesale` with 422.
- [test] pos-web `-form.test.ts`: the yes/no field is sent as a boolean.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.

## Files

- pos-api: `db/schema/members.ts`, `drizzle/0075_member_wholesale.sql`, `members/members.controller.ts`,
  `catalog/pricing.ts`, `sales/sales.service.ts`, `sales/sales.schemas.ts`, tests above.
- pos-web: `routes/pelanggan/` (form field, list column, `yesno` field type), `routes/kasir/` (quote sends the customer).
