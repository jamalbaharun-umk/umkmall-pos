# "Resep" and "Produksi" shortcuts on the product page; drawer expense retry race test

Goal: two items left from earlier review notes.

## Definition of Done

- [test] Two simultaneous drawer expenses with the same Idempotency-Key both answer 201 with one id, one expense and one ledger entry (`test/expenses.e2e-spec.ts`). Finding: the key is claimed by the unique index after the shift lock, and an expense has no balance check after that lock, so the loser's cash-out rolls back and replays; no code change was needed, only this test.
- [cmd] pos-web tsc, lint, vitest (guides test included) pass.
- [manual] A product that has a recipe shows "Resep" and "Produksi" in its page actions (for `catalog.manage` holders); "Produksi" opens `/produksi/baru` with that recipe chosen. A product without a recipe, or an actor who may not read recipes, sees neither.

## Files

`apps/pos-api/test/expenses.e2e-spec.ts`, `apps/pos-web/src/routes/catalog/-api.ts`, `routes/catalog/products/$id/index.tsx`.
