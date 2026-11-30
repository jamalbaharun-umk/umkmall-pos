# UMK-2169, UMK-2164: purchases paid at once, new supplier in the form, bought per dus (design 61)

Unit: U6 purchasing (follow-up). Design: features 48-66, feature 61 "Pembelian: lunas tunai, pemasok baru, dan beli per
dus", revised after the persona review. Owner decision relayed by the coordinator on 30 Nov 2026: with Tunai, "Lunas
dari laci kasir" is the default.

## Goal

A purchase paid in cash is recorded as paid in the same step, not left as "Belum bayar". A new supplier can be added
from the purchase form with only a name. A line can be bought per dus at the invoice's price, so the stored total
matches the invoice.

## Approach

- `purchase_order_lines` gains `unit_name`, `unit_qty`, `unit_count` and `unit_price` (migration 0071), a snapshot
  like a sale line. A line takes either `{ qty, unitCost }` (base units, as before) or `{ unitId, unitCount, unitPrice }`.
  The server turns the second into `qty = unitCount × unitQty` and `unitCost = ceil(unitPrice / unitQty)`, which is the
  stock batch's cost per pcs and is labelled "dibulatkan" on screen. The line's money, and the purchase total, is
  `unitCount × unitPrice`, the figure on the invoice. Answers carry `lineTotal`. It is hidden like `unitCost` from anyone
  who cannot see costs.
- `POST /purchasing/orders/received` (`purchasing.manage`, Idempotency-Key, not an agent route) writes, receives and,
  with `payment: { source }`, pays the whole purchase in ONE transaction. The payment reuses the "Bayar pemasok" rules
  (`PurchasePaymentsService.payInTx`): drawer permission, shift (solo owner: opened automatically), and enough cash in
  the drawer. Its key is derived from the purchase's key (`<key>:pay`), so a retry finds both and pays nothing twice.
  A refusal rolls back everything, stock included.
- pos-web `pembelian/baru`:
  - "Tambah pemasok baru" opens a dialog (name, optional phone) and selects the new supplier.
  - With no suppliers, the form still opens and adding a supplier is the only action.
  - Each line has "Dibeli per" (the product's base unit or its other units), a price per that unit, "Total baris", and
    "= 80 pcs. Rp2.750 per pcs (dibulatkan)."
  - "Lanjut ke pembayaran" leads to a payment step: total, "Belum dibayar", Lunas or Bayar nanti, and "Dibayar dari"
    (Laci kasir by default). With no open shift it shows "Buka shift" (opens one in place) or "Bayar di luar laci".
  - "Simpan pembelian" ends with the toast "Pembelian dicatat dan lunas". A draft can still be kept, and editing a draft
    is unchanged.
- The purchase detail says "Belum dibayar" instead of "Sisa hutang" (the design's wording).

## Definition of Done

- [test] 2 dus of 40 at Rp110.000: 80 pcs, Rp2.750 per pcs, total Rp220.000, stock 80 (purchase-received e2e).
- [test] A rounded cost per pcs (Rp10.000 / 3) never changes the total.
- [test] Lunas from the drawer: paid in the same step, the drawer's expected cash drops, and a retry with the same key
  pays nothing twice. Revert-red proven by giving the payment a fresh key on each call.
- [test] Drawer payment with no shift in a store with staff: 422 `SHIFT_REQUIRED`, and no purchase or stock is written.
- [test] Paid outside the drawer needs no shift.
- [test] 422 for another product's unit, for a line with both shapes, and for a line with neither.
- [test] Cross-tenant: store B's line with A's unit is 422, and A's purchase is 404 for B. A cashier without
  `purchasing.manage` gets 403.
- [test] pos-web: base quantity and rounded cost, request body per shape, payment defaults, when "Buka shift" shows,
  "Belum dibayar", and the refusal hints (`-received.test.ts`).
- [qa] 360x640 and 1280x800 Playwright walk: add a supplier, a dus line, the payment step, the drawer refusal dialog,
  then a save outside the drawer. Lunas on the detail page, no overflow, no console errors.

## Not in this change

Choosing the unit for a draft that is approved later works as before (the saved snapshot is kept). The agent's
`stock_in` is unchanged and never pays.
