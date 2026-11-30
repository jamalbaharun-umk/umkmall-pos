# Phone till: pay bar and one-line cash chips (UMK-2150, feature 51, part 1)

Goal: on a phone the cashier never has to scroll past the product grid to pay.

Definition of Done
- [cmd] tsc, lint and the kasir tests pass.
- [qa] At 360x640 with items in the cart a bottom bar shows "Pesanan (n)" (scrolls to the cart) and "Bayar Rp…" (same checks as "Lanjut ke pembayaran"); the product grid keeps padding so the bar covers nothing.
- [qa] In the cash step "Uang pas" and the quick amounts sit in one scrolling row, each chip one line and 44px tall.
- Remaining parts of feature 51 and 52 (collector rows, "Sinyal terputus" wording with the code behind Rincian) follow in the next PR.

Files: `apps/pos-web/src/routes/kasir/index.tsx`.
