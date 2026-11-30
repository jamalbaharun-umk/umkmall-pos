---
title: "feat: phone cards for the remaining wide tables (design 58), PR 159 review follow-ups"
type: feat
status: done
date: 2026-11-30
unit: U1
issues: UMK-2159, UMK-2160 (design 58)
---

# Phone cards for the remaining wide tables

PR 151 turned Produk, Piutang and Riwayat shift into cards on a phone (`components/mobile-cards.tsx`); PR 159 did
Laporan kasir. This does the rest of design 58 ("Produk, Piutang, Riwayat shift, Laporan kasir, dan laporan lain
di HP") and the PR 159 review follow-ups.

## Goal

- **Every report in Laporan** (penjualan, produk, kasir, pembelian) is a list of cards below `md`. Each report names
  its card in `REPORTS` (`card: { title, subtitle, facts }`); `cardLayout` places the columns, the `cashDiff`
  column becomes the badge and every other column opens under "Rincian". Print keeps the table.
- **Other wide lists**, with `MobileCard`: Riwayat penjualan (13 columns: number, date, cashier, total, method,
  status), Staf (Ubah and Hapus visible), Pemasok (Ubah and Hapus visible), Stok opname detail (difference
  in words: "Kurang 3", "Lebih 2", "Pas"), Perangkat kasir and its sessions (Cabut / Keluarkan visible).
- Tables of three columns or fewer (Pelanggan, Kategori, Penjualan dan pengeluaran) stay as they are: they fit.
  Kas toko got its phone list with feature 62 (on main already); Pengeluaran is a list, not a table.

## PR 159 review follow-ups

- The cash difference no longer nets a surplus against a shortage: the summary and each cashier show "Kurang RpX"
  and "Lebih RpY" apart (`CashierSummary.short` / `over`), and the largest shortage leads.
- With a cashier picked, the hint says the totals below still cover every cashier.
- "shift" stays: it is the word the whole app uses (Buka shift, Riwayat shift).

## Definition of Done

- [test] `cardLayout`: every report places each column once; the shift card's badge is the difference; solo mode
  titles a shift by its opening time.
- [test] `cashierSummary` keeps shortage and surplus apart and orders by shortage.
- [test] `src/action-row.guard.test.ts` passes (card actions are `ActionRow stacked`).
- [qa] At 360: cards and no table, no horizontal scroll, on the four reports, Riwayat penjualan, Staf, Pemasok,
  Perangkat. At 1280: the table and no cards. (Laporan pembelian and Stok opname had no rows in the dev
  store; their empty states are unchanged.)
- [cmd] `npm run lint && npm run typecheck && PGTEST_DB=pos_eb npm test && npm run build`.

## Files

`routes/laporan/-reports.ts` (+ test), `routes/laporan/$jenis.tsx`, `routes/kasir/riwayat.index.tsx`,
`routes/staf/index.tsx`, `routes/pemasok/index.tsx`, `routes/stok-opname/$id.tsx`,
`routes/staf/perangkat.tsx`.
