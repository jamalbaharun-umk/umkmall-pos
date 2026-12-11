# Asisten otomatis: the assistant works without being asked (A5)

Epic UMK-1924. Builds on plans 2026-12-11-001 (provider and quota), -002 (chat engine), -004 (drafts) and -006 (buying
credits). Design 81 v3 (owner approved 2026-12-11, "setujuuu, gasss kerjakan"):
https://claude.ai/artifact/XYmydukczKcnbg6docH1Gf

## Goal

Three light jobs the assistant does by itself, shown on the home page and in "Kotak masuk asisten": a morning summary,
the day's business alerts, and a weekly promo idea. Rules find the facts. The light model only writes the words from
those facts. The owner switches each kind on, and every message says what it cost.

## Rules

- **Off by default.** Everything is off (`pos.assistant_settings.auto_*`, no row = off). The owner is asked once on the
  home page ("Nyalakan ringkasan pagi?": Nanti saja, Atur dulu, Nyalakan). Saving the settings also answers that
  question. Only the owner changes the settings (`PUT /assistant/auto`, audit `assistant_auto_settings`).
- **Fixed cost per message.** Summary 1 credit a day. Alerts 1 credit a day, as one combined message. Ide promo
  2 credits a week, on Monday (store time). An unsaved promo draft still costs 2. A message is charged once, after it
  is made: `QuotaService.holdAuto` holds the credits under the account lock, `settleFlat` charges the fixed price,
  free credits first then the oldest paid lot. The usage row's `ref` is `auto:<message id>`, unique per store, so a
  second settle charges nothing.
- **Reserve and cap.** A message is not made when it would leave fewer than `AUTO_RESERVE_CREDITS` (30 since 2026-12-11, was 20) for questions
  (reason `quota`, card "Beli kuota"), or when the month's automatic credits would pass the owner's cap (default 40;
  reason `cap`, card "Naikkan batas"). In both cases the alerts still show, from the rules alone, without the
  assistant's words. The summary and the ide promo are paused.
- **Failures are free.** If the provider fails or answers nothing, the hold is released, the row is `failed`
  (attempts + 1) and the job tries again every hour until 10.00 store time, then once at 19.00, then not that day
  (`retryAfter`). The owner's "Coba lagi" (`POST /assistant/auto/messages/:id/retry`) makes it now and charges only
  when it is made. Only today's failed or paused rows can be retried.
- **Data to the model.** Only counts, totals and product names (`AutoFacts`). Never a customer's name, phone number
  or note, and never a staff name. The kasbon alert is a count and a total.
- **Who sees what** (`AutoService.viewOf`, read time). The owner sees everything. A staff member with `reports.view`
  sees the summary and all alerts, but never a failed or paused card and never the ide promo. Anyone else sees only
  the stock and kasbon alerts, without the assistant's words. The quota line is the owner's only.
- **The job.** `ASSISTANT_AUTO_INTERVAL_SECONDS` (300; 0 in tests). Each tick, for each store with the master switch
  on, at or after the owner's hour: one message per enabled kind per store day (unique `(tenant, kind, day)`). A
  message is made again only when it failed and its `next_try_at` has passed. A tick never throws.
- **Ide promo.** A `create_voucher` draft for the owner: 10% off, starting tomorrow, for 7 days, kuota 100, code
  `PROMO<MMDD>`. It is made only when insights find a candidate. Like every draft it saves only with Simpan, within
  24 hours, with the owner's "Mencatat" switch on. A code already in use is refused at Simpan, and nothing is written.
- **In POS only.** No push notification or WhatsApp at this stage.
- **Storage.** `pos.assistant_auto_messages` (one row per store, kind and day: facts, words, credits, status, reason,
  retry time, draft id) and `pos.assistant_auto_seen` (when each person last opened the inbox, for the "Baru" count).
  Both have `tenant_id`, RLS and the purge.

## Screens (pos-web)

- Home (`AutoHomeCards`): inbox icon with the new count; cards for the summary, alerts and ide promo; the
  paused/cap/failed cards with Beli kuota, Naikkan batas or Coba lagi; the owner's one-time question. A failure loads
  only this block again and never hides the rest of the dashboard.
- `/asisten/otomatis` "Kotak masuk asisten": the last 60 days, paged with `ListPager`. Opening a message shows the
  words, the 7-day bars (summary), the alerts with links to their lists, and the voucher draft card (ide promo).
  Opening the page marks the messages read.
- `/pengaturan/asisten-otomatis` (owner): master switch, three kinds, hour (05.00 to 11.00), alert kinds, monthly cap
  (0 to 1000), and the estimate against the cap. Success toast, error dialog.

## Definition of Done

- [test] `test/assistant-auto.e2e-spec.ts`:
  - Starts off and is owner only (cashier 403, bad hour or kind 422, audited).
  - Summary and alerts are made once a day at 1 credit each, with no customer name or phone in the prompts or the rows.
  - A cashier sees only stock and kasbon alerts without words (revert-red: without the filter a sales drop shows);
    `reports.view` sees the summary.
  - A failure is free, the owner's Coba lagi charges once, a cashier's is 403.
  - The 20-credit reserve pauses the summary and keeps the alerts (revert-red: reserve 0 fails it).
  - The monthly cap.
  - The promo is a draft, 2 credits, owner only.
  - Another store gets 404.
- [test] `src/assistant/auto/auto.spec.ts`: retry schedule and monthly estimate.
- [test] purge e2e seeds both new tables.
- [test] pos-web `-auto.test.ts`: parsing, rule words, state words, estimate, week bars.
- [test] Playwright `e2e/auto.spec.ts` (desktop and phone): the one-time question, the home cards and inbox count,
  the inbox with the week chart, and the settings with the estimate and the toast.
- [cmd] pos-api and pos-web lint, typecheck, tests, build.

## Not in this unit

- WhatsApp or push delivery (needs the WhatsApp API and the owner's consent).
- A real-key run of the job against a provider. Do it with the go-live list of plan 001.
