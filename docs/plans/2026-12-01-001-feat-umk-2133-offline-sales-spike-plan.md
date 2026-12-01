# UMK-2133 spike: cash, debit and kasbon sales without signal

Status: shipping (owner said yes 2026-12-01). Findings a3-13, a5-14, F7-07.

## Goal
A cash, debit or kasbon sale that gets no answer can be kept on the device and is sent by itself when the signal is
back, without ever recording twice. QRIS, VA and link payments need the signal and are never queued.

## What the prototype does
- `lib/outbox.ts`: generic outbox (localStorage, locked to the signed-in actor, one record per Idempotency-Key, oldest
  first, a refusal is kept with its message, a lost signal stops the run). The expense outbox is the same pattern and can
  move onto it later.
- `routes/kasir/-sale-outbox.ts`: the queued sale (request body without key and without the owner PIN, label, amount).
- Pay sheet: after a request that got NO answer (status 0) on a cash, debit or kasbon method, "Simpan tanpa sinyal"
  keeps the same request under the same key, clears the cart and closes the sheet.
- `-sale-outbox-panel.tsx` above the product grid: "Penjualan belum terkirim (n)", flushed on open, on `online` and
  after a save; "Ditolak" rows show pos-api's words with Hapus / Coba kirim lagi.

## Why replay is safe
pos-api's `POST /sales` already replays a known Idempotency-Key and returns the first result, so a sale whose answer was
lost, or that is sent twice, is one sale. pos-api prices the cart again on arrival.

## What can still be refused on arrival (kept in the list with its words)
price or stock changed, shift closed, a line's discount PIN approval expired, voucher used up, kasbon past the
customer's limit (the owner PIN is never stored), a recipe ingredient short.

## Owner rulings (2026-12-01)
1. A queued sale shows a temporary receipt number (`T-n`) marked "Menunggu sinyal"; the real number replaces it once sent.
2. Stock and reports may lag until the sale is sent; the till shows "N penjualan belum terkirim".
3. A shift cannot close while this device holds queued sales; the close screen offers "Kirim sekarang".
4. Kasbon is queued only for a customer already loaded at the till.
5. A sale refused on arrival stays in the list with pos-api's words (Hapus / Coba kirim lagi).

6. A queued sale is recorded at send time, in the shift open then (that is why the shift cannot close while the queue
   holds items). A refused sale is skipped by "Kirim sekarang"; the close screen names it and links to the till, where
   Hapus (after a confirm) and Coba kirim lagi live.

## Verified in a browser (network cut)
Cash sale with the network off: error dialog, then "Simpan tanpa sinyal" keeps it as T-1 "Menunggu sinyal". Back online it is
sent by itself ("Struk T-1 sudah terkirim, sekarang Struk #1") and the day total counts it. With sends refused, the close
screen shows the warning and "Kirim sekarang" and "Lanjut" is disabled; after a successful send the warning is gone.

## Not in the prototype
Expiry after 24 h, cross-tab locking (two tabs
could flush the same item; the idempotency key makes that harmless).

## Tests
`-sale-outbox.test.ts` (queue rules, PIN and key kept out of the body, order, actor lock, refusal kept, lost signal).
