# One money parser for every rupiah field (UMK-2149, feature 50)

Goal: "20rb" is Rp20.000 everywhere, and nothing that is not a whole rupiah is ever sent. Replaces the PR 131 stopgap that rejected letters.

Definition of Done
- [test] `readMoney`: dot groups thousands, comma is the decimal mark, rb/jt shorthand, "1,5jt" = 1.500.000; "1,5", "20,000", "20.5", "1.5jt", minus signs and stray letters are refused.
- [test] Every amount field (drawer cash, collector deposit, expenses new and edit, supplier pay and refund) reads through it; the debt copy of the parser is gone.
- [cmd] tsc, lint, vitest pass.
- [qa] Fields use a text keyboard, show "contoh 20rb atau 1,5jt" and "rb"/"jt" chips; an unreadable text shows an inline error and sends nothing.
- Also: the shell shows "Isi nama toko" (owner) or "Toko" instead of "Toko Anda" (PR 135 follow-up).

Files: `lib/money-input.ts`, `components/money-shortcuts.tsx`, the six forms, `routes/pengeluaran/-helpers.ts`, `routes/pembelian/-debt.ts`, `components/shell.tsx`, `lib/whatsapp.ts`.
Not in this change: product price fields in the catalog form (they stay numeric).
