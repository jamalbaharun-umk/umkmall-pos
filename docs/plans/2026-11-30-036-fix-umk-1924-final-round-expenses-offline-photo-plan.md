# Final persona round: expenses without signal, receipt photo, own categories (part 2)

Unit: U4 follow-up (final persona round, area a7). Findings: `/mnt/project-files/qa/persona-final/F-open-a6-a7-a8.md`.

## Goal

An owner can record an expense with no signal, attach a photo of the receipt, use the costs every warung has
(Gas & BBM, Kemasan) or name an own one, and read the drawer question at a glance.

## Definition of Done

- [test] a7-04: categories list `gas_bbm` ("Gas & BBM") and `kemasan` ("Kemasan") before Lainnya; a Lainnya expense
  takes `customCategory` (trimmed, at most 40), shown as its label, totalled as its own row, offered again by
  `GET /expenses/categories` (`custom`, last used first); another category with a name is 422; moving away from
  Lainnya drops the name and the history keeps it (`test/expenses.e2e-spec.ts`).
- [test] a7-05: `POST/GET/DELETE /expenses/:id/photo` attach, read (nosniff), replace and remove a JPG/PNG/WebP of at
  most 2 MB under `tenants/<tenantId>/expenses/<id>/` (the purge removes the prefix); not an image 422; a voided
  expense 409; another store 404 on all three (`test/expenses.e2e-spec.ts`).
- [test] F7-07/a7-11: an expense that cannot reach the server waits on the phone under its idempotency key, is sent
  oldest first when the signal is back, a refusal stays with its reason, a lost signal stops the run
  (`-outbox.test.ts`).
- [test] a6-10/a7-05: a big photo is drawn at most 1600 px on its longest side, a small JPG/PNG/WebP is left alone
  (`lib/shrink-image.test.ts`).
- [qa] 360 x 640: the action card does not float on a short screen (a7-12); the drawer question reads "Uangnya
  diambil dari laci kasir?" Ya, dari laci / Tidak, defaulting to Ya with a shift open (a7-13).
- [qa] Offline in the browser: the form keeps the expense, says so and clears; back online it is sent by itself.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.

## Files

- pos-api: `db/schema/expenses.ts` (two categories, `custom_category`, `photo_key`, `photo_content_type`, checks),
  migration `0072`, `expenses/*`, `test/expenses.e2e-spec.ts`.
- pos-web: `routes/pengeluaran/` (`-outbox.ts`, `-outbox-panel.tsx`, `-category-picker.tsx`, `-photo-field.tsx`,
  `foto.$id.ts`, `baru.tsx`, `$id.tsx`, `index.tsx`, `-api.ts`, `-helpers.ts`), `lib/shrink-image.ts`, route tree.

## Notes

- A receipt photo of an expense kept offline is not queued (a photo can be large); the toast says to add it after.
- The custom name is not part of an old request's idempotency fingerprint: it is added only when sent.
