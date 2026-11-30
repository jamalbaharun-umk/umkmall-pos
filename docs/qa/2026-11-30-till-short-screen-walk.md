# QA walk: the till on a short screen (640x360) and a phone (360x640)

Run in a headless browser against a fresh `main` (owner "Masuk (pengembangan)", shift open, a few products with a variant, a dus unit and a recipe).

1. 640x360: open `/kasir`, tap a product. The cart panel scrolls; "Lanjut ke pembayaran" is reachable and whole.
2. 640x360: tap a product with a dus unit. The unit dialog scrolls; its "Tambah" button is reachable.
3. A dus line in the cart reads "1 dus (10 pcs) × Rp…", matching the stock count on the tile.
4. "Tahan keranjang", then open it again: the "Keranjang ditahan (n)" count drops.
5. Purchase form: typing a price shows "Terbaca: Rp…" without moving the other fields of the row.
6. Cashier device (`/kasir/masuk`): pick a cashier, then "Ganti kasir" (44px) returns to the picker. Check at 360x640 and 640x360.
7. No horizontal page scroll at either size.

## Reports with a long product name (360x640, 640x360)

Sold 2 of "Kopi susu gula aren botol besar premium edisi spesial lebaran tanpa pemanis buatan 1000 ml", then opened Laporan penjualan, produk and pembelian for the month.

- No horizontal page scroll at either size on any of the three reports (`scrollWidth - innerWidth` is 0).
- The "Produk terlaris" chart cuts the long name with an ellipsis (it stays inside its card); the full name is in the table below.
- The row table scrolls inside its card; the first columns (struk, waktu, kasir, SKU) show and the rest are one swipe away.
- The date field, quick ranges and the four buttons stack full width at 360.

Not walked here: the phone cards of PR 166 (this run was made on a checkout from before it merged); repeat on current `main`.
