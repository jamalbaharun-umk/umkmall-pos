---
title: "fix: queue an ingredient purchase without signal, ask plainly when ingredient stock goes down (R10 a7)"
type: fix
status: done
date: 2026-12-01
unit: U4
---

# Purchases without signal and the recipe stock question (R10 a7)

## Goal

These findings come from the R10 persona round (`r10-a7-recipes-expenses.json`). It found no blockers and no majors.

- **r10-a7-02 (minor):** saving a purchase whose goods arrived ("Simpan, barang masuk") was refused without signal. The owner had to tap again once the signal returned.
- **r10-a7-01 (polish):** "Cara stok produk ini: Produksi dulu / Jual langsung dari bahan" is jargon that low-literacy owners do not read as a choice.
- **Coordinator:** Produksi is closed while ingredients are taken at each sale. Either allow it or explain it plainly.

## Rulings

- **Purchase outbox.**
  - "Simpan, barang masuk" made without signal is kept on the device in `pos.purchase-outbox.v1`, per signed-in actor and under the form's Idempotency-Key.
  - The shell's flusher sends it when the signal returns or the list changes, so a send whose answer was lost still records one purchase and one payment.
  - A refusal stays in the list with pos-api's words, with "Coba lagi" and "Hapus". A 5xx answer keeps the purchase waiting.
  - The waiting list shows at the top of Pembelian baru and on the purchase list.
  - "Simpan, barang belum datang" and changes to a saved purchase still need signal, and the offline note says so.
- **One plain question.** The switch becomes "Stok bahan berkurang kapan?", with two answers: "Saat masak" and "Saat terjual". The chosen answer is explained in one sentence. The answers are kept short, so each one fits on one line at 360 px. The other places that named the old switch now name the answers: the purchase warning, the production refusal and the zero-stock note.
- **Produksi stays closed for "Saat terjual".** Producing ahead would take the ingredients twice: once when cooked and again at each sale. The recipe page says why in plain words and how to open Produksi: choose "Saat masak". pos-api's refusal on the Produksi page says the same.

## Definition of Done

- [test] `pembelian/-outbox.test.ts` checks four things:
  - one record per key, sent under it;
  - a lost signal keeps everything waiting;
  - a refusal is kept with its words;
  - records are kept per actor, and the copy is checked.
- [test] `resep/-recipe.test.ts` checks the question, the two answers, the text for each, and the production text, with no old jargon.
- [test] `lib/product-search.test.ts` checks that the warning names "Saat masak".
- [qa] Browser, dev server, seeded store, 360 px:
  - A purchase of 2 kg at Rp15.000 with the network cut shows the toast and "Pembelian belum terkirim (1)", and the form starts over.
  - When the network returns, the purchase is sent, and the database holds exactly one order of Rp30.000.
  - The recipe detail asks the question. "Saat masak" opens the Produksi link. "Saat terjual" closes it again and shows the plain reason.
- [cmd] Lint, typecheck, the full pos-web vitest run, the pos-web build, and the pos-api production and recipe specs.
