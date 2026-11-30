# "Terbaca: Rp…" under every money field (UMK-2149, feature 50 follow-up)

Goal: a typed shorthand is never a surprise; the person sees what will be saved.

Definition of Done
- [cmd] tsc, lint and vitest pass.
- [qa] Under each money field "Terbaca: Rp20.000" shows once the text reads and is above 0; the hint "contoh 20rb atau 1,5jt" shows otherwise; the rb/jt chips are 44px.

Files: `apps/pos-web/src/components/money-shortcuts.tsx`.
Not in this PR: money-out confirmation dialog and the Rp10.000.000 extra confirmation from design 50, catalog price fields, feature 52's "Penagihan" landing title and "Akses belum ada" card, feature 51's cart sheet.
