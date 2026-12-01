# R7 retest: till and payments (a2, a3)

Unit: U4 follow-up. Findings: `/mnt/project-files/qa/persona-r7/r7-a2-kasir.json` and `r7-a3-payments.json`
(main 3d79411).

## Goal

The retest's new findings and the partly fixed old ones on the till and payments are closed. No screen leaves the owner
without a next step.

## Definition of Done

- [test] R7-a3-01: a rejected online-payment account shows the gateway's reason, three next steps, "Cek status" and a
  help button. The button opens WhatsApp from `POS_HELP_WHATSAPP` with the store and the reason filled in. Without a
  number it opens `POS_HELP_URL`, or else UMKMall's site (`lib/online-payments.test.ts`).
- [qa] R7-a3-03, R7-a3-05: a method's name shows once. Labels read "Nomor bayar lewat bank" and "Latihan, uang tidak
  sungguhan".
- [qa] R7-a2-01, F2-03: summary tiles are at least 11rem wide and wrap. R7-a3-02: waiting-list rows grow with their
  lines. R7-a2-02: the till's category tabs keep a gap, scroll sideways and fade at the edge.
- [qa] R7-a3-04: a cancelled payment is said once (no toast, no repeated title).
- [test] R7-a2-04, F2-01, a2-11: the receipt's WhatsApp link is a plain link, and the print button gets its handler
  from an inline script, so both work before hydration. `print=1` prints once, and a print is one page
  (`-receipt-print.test.ts`, `lib/whatsapp.test.ts`).
- [qa] a3-11: one "Batalkan transaksi" button and title for every sale. Only where the money goes differs.
- [qa] a2-09: a cashier without the discount permission gets "Minta persetujuan diskon". It holds the cart, and an
  admin or the owner signs in on the till to give the discount (owner ruling: asked in person).
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.

## Not changed

- a3-10 "book the cash to the original shift": the owner ruled on 2026-11-24 that a void's cash leaves the shift open at
  void time, and closed reports never change. The dialog already says so.
- a3-05, a3-07: their open parts are R7-a3-02 and R7-a3-01 above.
