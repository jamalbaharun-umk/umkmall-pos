# Antislop audit: dashboard, catalog, stock, purchasing, recipes, reports, settings

Unit: U4 follow-up. Scope: every built route except the till and payment screens (`/kasir/**`,
`/pengaturan/pembayaran-online`, `/metode-pembayaran`, `/perlu-ditinjau`, `/kas-toko`, `/piutang`), which plan
043 covers. The term sweep below runs across all of pos-web and pos-api's messages.

## Goal

Every screen in scope passes the antislop checks at 360, 800 and 1280 px:

- one word for each idea;
- no em dash in user copy, and empty cells say what is missing;
- buttons are 44 px or taller and stay on one line;
- no text under 12 px;
- no horizontal overflow.

Two bugs the persona judge found ride along.

## Definition of Done

- [test] Terms: "kasir" or "sesi kasir" for a shift and "Kasbon" for a receivable, in pos-web and in pos-api's
  messages. Agent tool descriptions stay English. Tests that pin a message are updated.
- [test] `kasir/-cash-helpers.ts` still tags `SHIFT_REQUIRED` after the wording change (`-cash-helpers.test.ts`).
- [qa] Empty cells use a word ("Tanpa", "Belum", "Belum diisi", "Tidak ada") instead of a dash; no em dash in user copy.
- [test] `styles/tap-target.guard.test.ts`: Button (all steps but `compact`), Chip and SegmentedControl segments are
  44 px or taller, and an icon-only Button is 44 x 44. Proved red by setting the minimum to 40 px, then restored.
- [qa] Badges use the medium step (12 px). Report and activity-log tables use `density="comfortable"`.
- [test] An empty category, or one that only deleted products point to, can be deleted, and its name can be made
  again; one with live products keeps the 409 and the count (`test/validation-catalog-staff.e2e-spec.ts`, migration
  `0080_category_soft_delete`).
- [test] The receipt prints the store's footer and paper width (`receiptStoreOf`, `-store-header.test.ts`).
- [qa] Playwright sweep of 45 routes at 3 widths, before and after.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.

## Left alone, and reported

- Library parts in the shell: the sidebar's collapse button (32 px) and the account button (40 px). Brand blue on
  #f6f6f6 is 4.2:1 (the "? Panduan" link and the avatar).
- Select and text fields are 42 px (the library's small step; its other step is larger than the form rows).
- Toolbar toggles at 36 px ("Lihat tabel") are exempt under CLAUDE.md.
- The import body limit drops from 8mb to 4mb (review note on #197).
