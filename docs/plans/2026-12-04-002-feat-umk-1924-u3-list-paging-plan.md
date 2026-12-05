# UMK-1924 U3: every table and list pages (design 71)

Owner rule (4 Dec 2026): every table and list in pos-web pages with `Pagination` from `@umkmall/ui`, and no list
loads all its data at once. Design 71 (designer, same day) sets the pattern. Audit:
`/mnt/project-files/paging/paging-audit-and-pattern.md` (project files).

## Goal

One list footer, `ListPager` (`apps/pos-web/src/components/list-pager.tsx`), under every table and list:
"Menampilkan 21 sampai 40 dari 134 pembelian", the rows-per-page choice and the page buttons. Lists that grow
are paged by pos-api; short lists the server answers whole are paged in the screen.

## Design 71 decisions

1. Range text with "sampai", no dash.
2. A page past the end moves to the last page.
3. Phone: Sebelumnya, "3 dari 7", Berikutnya (no row of numbers), then the count, then "Per halaman". From 640 px
   one row with the numbered `Pagination`. Default 10 rows on a phone (by user agent), 20 elsewhere; options
   10/20/50, products 25/50/100; the server refuses above 100.
4. Ten rows or fewer: no footer. One page: the count alone.
5. Report tables: server paging, totals from all rows (follow-up change).
6. Pickers and assistant lookups: search plus the first results (follow-up change).
7. "Muat lebih banyak" replaced by the footer (activity log, stock history).
8. While loading the controls are inert and the rows stay.
9. Page in the URL (`?page=`); a new filter, search or rows-per-page goes back to page 1.

## Definition of Done

- [test] `GET /purchasing/orders`, `/stock-opnames`, `/stock/products/:id/movements` always answer one page
  `{ data, total, page, perPage }` with their filters done in SQL; 422 above 100.
- [test] `GET /suppliers`, `/vouchers`, `/recipes` answer one page with `page` (search `q`), and the whole list
  without it (the pickers and the agent read it whole until change 6).
- [test] Every paged route counts only the session's store.
- [test] `lib/paging.ts`: range text, footer kinds, moving past the end, phone user agents.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.
- [qa] Phone and desktop footers on Pembelian, Pemasok, Produk, Log aktivitas.

## Screens

- Server paged: Produk, Riwayat penjualan, Pelanggan, Kasbon, Sesi kasir, Kas toko, Setoran, Produksi, Perlu
  ditinjau, Log aktivitas, Pengeluaran, riwayat stok, Pembelian, Pemasok, Stok opname, Resep, Voucher.
- Paged in the screen (short lists): Kategori, Staf, Peran, Perangkat and sesi masuk, penagih kas toko, batch stok,
  metode pembayaran (ResourcePage).
- Not paged: lines inside one document (one receipt, purchase, stock count, kasbon, one cashier session's drawer
  cash), forms, the till's product grid (server paged since PR 252).

## Follow-up (next change)

- Reports (`/laporan/*`, kasbon report): server paging at 20, totals and charts from all rows, note
  "Total dan grafik dihitung dari semua N baris".
- Pickers: search plus the first 20.
- Categories by the server if a store's list ever grows past a few hundred.
- Done: guard `apps/pos-web/src/list-paging.guard.test.ts` fails a `<TableBody` file without `ListPager` that is not
  on its not-paged list. The import preview (up to 500 rows) and the sales-and-expenses detail table page in the screen.
