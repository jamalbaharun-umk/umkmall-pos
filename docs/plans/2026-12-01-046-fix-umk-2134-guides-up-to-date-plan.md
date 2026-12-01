---
title: "fix: the screen guides describe today's app"
type: fix
status: done
date: 2026-12-01
unit: U4
---

# The screen guides describe today's app

## Goal

Owner question (1 Dec 2026): "panduan itu sudah di update ke latest?" The step guides (coach marks, `src/guides.ts`, replayed from Pengaturan, Panduan) were written before several features shipped. Each step is checked against the screen it points at. Steps that are out of date are rewritten, and steps that leave out a feature now name it.

## What changed

| Screen | Was | Now |
|---|---|---|
| Dashboard | sales, transactions, profit | also low stock and stock about to expire |
| Kasir, products | tap to add | wholesale price applies by itself |
| Kasir, cart | change or remove | "Tahan keranjang" to serve the next buyer |
| Kasir, pay | "Tunai atau QRIS" | Tunai, Debit, QRIS, Kasbon; Tunai, Debit and Kasbon keep working without signal |
| Riwayat penjualan | details, reprint, void | reprint, send by WhatsApp, void |
| Riwayat kasir | "selisih laci" | "uang kurang atau lebih", the screen's own words |
| Kas toko | "setoran sesi kasir" | money handed in when the till is closed |
| Pelanggan | kasbon, history | wholesale price per customer, phone number |
| Metode pembayaran | Tunai, QRIS | Tunai, Debit on the EDC machine, QRIS |
| Kasbon pelanggan | title "Kasbon" | the menu's name; reminder by WhatsApp |
| Pengeluaran | bills | market shopping; saved without signal and sent later |
| Produk | import, price, unit | wholesale price, variants, Kurangi stok |
| Kategori | delete unused | delete a category with no products (PR 202) |
| Staf | own PIN | PINs are unique |
| Laporan | PDF | PDF or CSV |
| Pengaturan | name and address on the receipt | name, address, phone, owner's name and footer (PR 204) |
| Keamanan | "masuk ulang lewat WhatsApp" | change with the old PIN; a new or forgotten owner PIN needs a WhatsApp code |

Unchanged, checked: Kas laci, Setoran penagih, Pemasok, Pembelian, Hitung stok, Resep, Produksi, Peran, Perangkat kasir, the two report screens, Voucher, Pembayaran online, Perlu ditinjau, Log aktivitas, Panduan, Asisten, and the helper's till guide.

## Definition of Done

- [test] `src/guides.test.ts` gains one test. The till guide must name "Tahan keranjang", every way to pay and selling without signal, and those button labels must still exist in the app. No guide may say "shift". Proved red against the old guide text.
- [test] The existing guide rules still hold: 3 to 5 steps, one sentence, at most 120 characters, and every target exists.
- [cmd] lint, typecheck, pos-web vitest, build.

## Not done

- A person who already saw a guide is not shown the new text again until they press Ulangi in Panduan. Progress is kept by guide key, with no version.
