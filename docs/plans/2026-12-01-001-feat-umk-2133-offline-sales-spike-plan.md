# UMK-2133 spike: cash, debit and kasbon sales without signal

Status: prototype on a branch, no PR. Ship only if the owner says yes (a3-13, a5-14, F7-07).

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

## Open questions for the owner
1. A queued sale has no receipt number until it is sent (numbers are given at completion). Print "Struk menyusul"?
2. Stock and reports do not count a queued sale until it is sent. Acceptable for a few minutes? For a day?
3. Should the shift refuse to close while this device still holds queued sales? (Recommended: yes, a warning with the count.)
4. Kasbon needs the customer's current limit: queue it only for a customer already loaded at the till?
5. How long may a sale wait? After 24 h ask the cashier to check it.

## Not in the prototype
Closing-shift guard, receipt placeholder, expiry, a Playwright pass with the network cut, cross-tab locking (two tabs
could flush the same item; the idempotency key makes that harmless).

## Tests
`-sale-outbox.test.ts` (queue rules, PIN and key kept out of the body, order, actor lock, refusal kept, lost signal).
