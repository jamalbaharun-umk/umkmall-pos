# Asisten POS records with a confirm card (A3)

Epic UMK-1924. Builds on plans 2026-12-11-001 (provider and quota), -002 (chat engine) and -003 (chat screen).
Design 73 v5 (owner approved 2026-12-11), screens 5, 5b and 6: https://claude.ai/artifact/W12qWcb6456sJN9pyTriT6

## Goal

The assistant can prepare a record (an expense, a new product, a new voucher, a new customer) for any staff member
whose role allows it. Nothing is saved until that person taps Simpan on the card. The owner decides with one switch
("Mencatat") whether the assistant may prepare records at all; off, it only reads.

## Rules

- Writes are offered to the model only when the owner's switch is on (`pos.assistant_settings.write_enabled`, no row
  = off) AND the asker holds the tool's permission (`record_expense` expenses.manage, `create_product`
  catalog.manage, `create_voucher` vouchers.manage, `add_customer` members.add).
- A write tool never writes: it checks the input, reads what the card needs over loopback and stores a draft
  (`pos.assistant_drafts`: the route input and the card's labels). The model is told it is not saved.
- Simpan (`POST /assistant/drafts/:id/save`) is the one way a draft is written: only the asker's own draft (404
  otherwise, also across stores), switch still on (403 `assistant_write_off`), permission still held. It claims the
  draft (`pending` -> `saving`, one update) before it calls the route over loopback with the asker's token, and never
  inside a transaction. Saved: `saved` + `assistant_saved` audit row in one transaction. Refused (400, 403, 404, 409, 422): `failed`; 401, 408, 429 or another 4xx: back to `pending` (Simpan again),
  nothing written. No answer: an expense (the route dedupes by `Idempotency-Key = asisten-<draftId>`) goes back to
  `pending` for another Simpan; any other write is never tried again and the screen says where to check.
- Batal closes a pending draft for good. A draft can be saved for 24 hours.
- Never: void or refund, change a price or an existing row, drawer cash. An expense is always "Di luar laci"; a
  voucher keeps the agent's limits (`/vouchers/agent`: at most 30%, new only); a customer is a name only (the phone
  number is added in the POS, never sent to the model provider).
- The owner's switch is `PUT /assistant/settings` (owner only) with `assistant_write_on` / `assistant_write_off`
  audit rows; screen Pengaturan > Asisten POS.

## Definition of Done

- [test] `test/assistant-drafts.e2e-spec.ts`: read-only until the owner turns it on (cashier 403); an expense draft
  saves once outside the drawer with its audit row; two Simpan at once write one product (revert-red: without the
  claim two products are written); the same product name is refused at the preview; Batal closes; a route refusal
  fails the draft and writes nothing; over 30% refused before a draft exists; another person's or store's draft 404;
  a cashier is offered only the writes of their role; switched off after, Simpan answers 403.
- [test] pos-web `-assistant.test.ts`: draft parsing from a tool part, "Dicatat sebagai", step labels.
- [cmd] pos-api and pos-web lint, typecheck, tests, build.
- [qa] Browser, phone and desktop: read-only note with the owner's link, switch on, draft card, Simpan (toast,
  "Tersimpan", expense listed), Batal ("Dibatalkan"), no console errors.

Not in this unit: a sale, stock in or kasbon instalment through the assistant (drawer and shift rules), result cards
and Bagus / Kurang tepat feedback, the desktop side panel for drafts (the card sits in the conversation at every
width), showing "Asisten POS" in other lists (the audit log has it).
