# QR screen fits a small phone; quick-add code overflow (UMK-2146, UMK-2153)

Goal: Mac QA finding on PR 133 (the QR and "Sisa waktu" were covered by the action buttons at 360x640, and cut in landscape) and the PR 141 review nit (a manual code like PLG99999999999 made every quick add in that store a 500).

Definition of Done
- [qa] 360x640: QR at 256px, "Sisa waktu" and "Cek status pembayaran" visible without scrolling; "Ganti ke tunai" and "Batalkan" share one 44px row. 640x360 landscape: the QR sits beside the text, not under it.
- [test] A store with a manual code `PLG99999999999` still quick-adds `PLG001` (proven red against the old regex).

Files: `apps/pos-web/src/routes/kasir/-online-pay.tsx`, `apps/pos-api/src/members/members.controller.ts`, `test/members-quick.e2e-spec.ts`.

- Owner follow-up: when a new customer's phone already exists, the till shows that customer's name and phone (no points exist for members yet) with a "Pilih pelanggan ini" button; the API answers phone and code on the 409.
