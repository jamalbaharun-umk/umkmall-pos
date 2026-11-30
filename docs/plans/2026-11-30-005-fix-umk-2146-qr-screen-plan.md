# Dynamic QRIS screen on a small phone (UMK-2146, feature 48)

Goal: the cashier can scan, check and cancel on a 360x640 phone.

Definition of Done
- [cmd] The waiting screen keeps its countdown as "Sisa waktu mm:ss" read from payment-api's `expiresAt`.
- [cmd] tsc, lint and the kasir tests pass.
- [qa] At 360x640 the QR is at least 240px wide and "Cek status pembayaran" stays on screen while the QR scrolls.

Files: `apps/pos-web/src/routes/kasir/-online-pay.tsx` (QR no longer shrinks in the flex column, action stack sticks to the bottom, dialog uses the full height on phones).
