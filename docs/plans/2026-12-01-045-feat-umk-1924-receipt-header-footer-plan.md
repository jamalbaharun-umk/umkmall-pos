---
title: "feat: receipt header with the store, who sold, and the store's own footer"
type: feat
status: done
date: 2026-12-01
unit: U4
---

# Receipt header, cashier and footer

## Goal

Owner request (1 Dec 2026), with a screenshot of today's receipt:

- Replace "STRUK PENJUALAN" with the store's own header: the name in capitals, the address, then the date.
- Name the cashier.
- Let the store set the footer itself.

Every receipt-like output should match.

## Rulings

- **Header, centred:**
  - store logo (if set);
  - NAMA TOKO;
  - address;
  - "Telp. …" (if set);
  - `dd/mm/yyyy hh.mm` (Asia/Jakarta);
  - `No. 4 · Kasir: Rina`.
- **Who sold:**
  - a cashier: their staff name;
  - the owner: the new optional profile field **Nama pemilik di struk** (`store_profiles.owner_name`, 1 to 60
    characters, migration 0080), else "Pemilik";
  - a helper: the name given at the handover, else "Pembantu";
  - the agent: unchanged.
- **Footer:** **Tulisan di bawah struk** (already in Profil toko, now on two lines in the form; up to 200
  characters, line breaks kept). An empty field prints "Terima kasih, sampai jumpa lagi".
- **Bug fix:** `loadReceipt` built `store` from only name, address, phone and logo. The footer and the paper width
  never reached the receipt, so it always said "Terima kasih" on 58 mm. `storeHeaderOf` now carries every field.

## Which outputs

| Output | Where | Change |
|---|---|---|
| Printed receipt, 58/80 mm, and its screen preview | `kasir/struk.$id.tsx`, `-store-header.tsx` | new header, footer from the profile |
| Kasbon sale, voided or refunded sale, helper's sale | the same page (ReceiptMark, kasbon lines) | same header |
| WhatsApp receipt text | `lib/whatsapp.ts` `receiptMessage` | same header lines and footer, from `lib/receipt-header.ts` |
| Offline temporary receipt (T-1) | the queue panel ("Build POS features") | not changed: no printed receipt until it is sent |

Kasbon payments and void slips have no printed receipt today, so there is nothing to align for them.

## Definition of Done

- [test] `lib/receipt-header.test.ts` covers four rules:
  - the name in capitals and only the lines the profile has;
  - the Jakarta date and time;
  - "No. n · Kasir: x";
  - the footer with its default.
- [test] `kasir/-store-header.test.ts` covers `storeHeaderOf`, which carries the footer and the paper width. It was
  proved red with the footer dropped.
- [test] `lib/whatsapp.test.ts`: the WhatsApp text opens with the header and ends with the store's line.
- [test] `test/helper-handover.e2e-spec.ts` covers the receipt's cashier:
  - the owner's profile name, kept when the field is left out, cleared when empty, refused at 61 characters;
  - "Pemilik" without the name;
  - "Dina" and "Pembantu" for helpers.

  It was proved red with the owner lookup removed.
- [cmd] lint, typecheck, pos-api and pos-web tests, build.
- [qa] Receipts #7 (debit, EDC code) and #8 (kasbon) checked on screen and in print emulation at 360 px.
