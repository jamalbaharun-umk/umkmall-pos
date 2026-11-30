# Design 55, part 1: guides that wait, skip and start once (UMK-2154)

Unit: U1 (onboarding). Linear UMK-2154. Design 55 (persona-approved 2026-11-30, "Desain Fase 4").

## Goal

The step-by-step guide never points at nothing, never restarts on every page, never shows over the open-shift card,
and the first sign-in shows one window and one toast.

## Scope of this part

- **Steps without their element are skipped silently** (`shownStep` in `components/guide-rules.ts`): at the start,
  on Lanjut and on Kembali. The count covers only the steps that can be shown ("2 dari 3", never a jump). No step
  left: the guide ends; "? Panduan" with none on the page does nothing (never an empty card).
- **One guide starts by itself per browser session** (`pos.guide.autoStarted` in sessionStorage, plus a ref for a
  browser without it). Progress stays once per person per screen on the server; "? Panduan" replays any guide.
- **A guide starts by itself only once its first step's element is on the page.** The till's first step is the search
  field, which exists only with an open shift, so the till's tour waits until the shift is opened. It also waits
  while any dialog is open (the owner PIN first, then the guide).
- **The progress error dialog has one button, "Tutup"** (persona note: two "Tutup" in the design). The progress is
  loaded again by itself on the browser's `online` event. `ErrorDescription.closeLabel` sets the single button's label
  ("Mengerti" stays the default elsewhere).
- **"Berhasil masuk" shows once** (it showed twice: the landing effect ran twice for one flag). A ref guards it.
- The success toast reads "Panduan selesai" (design 55).

- **Below 480 px the guide is a low sheet** (`CoachMark` in `packages/ui`, the owner's local addition of 2026-11-28;
  the owner allowed editing that folder only on 2026-11-30). It spans the screen's bottom edge, or its top edge when
  the bottom would cover the target (`sheetEdge`); a target taller than the space on either side keeps it at the
  bottom. The count shares the title's row. "Lanjut" ("Selesai") is the primary alone on its row; "Kembali" and
  "Lewati panduan" are text buttons under it. From 480 px it stays a bubble: Kembali beside Lanjut, "Lewati panduan"
  a text button under them. Every button is one line, 44 px, 12 px radius.
  Height on 360x640: 201 px, 31% of the screen (the bubble was 262 px, 41%). The design's 25% (160 px) does not fit
  two 44 px button rows plus a title and one sentence; reported to the reviewer and designer.

## Not in this part

- The owner PIN at first need (feature 40 redesign, pending persona review); no change to the PIN prompt here.

## Definition of Done

- [test] `guide-rules.test.ts`: skipping forward and back, -1 when none is left, one auto start per session, storage
  that throws.
- [cmd] `npm run lint && npm run typecheck`, pos-web vitest, `npm run build -w pos-web`.
- [qa] 360x640 Playwright: one "Berhasil masuk" (was 2), dashboard guide starts, "Panduan selesai" toast, no second
  tour on the next screen, no till tour over the open-shift card (also in a new session), the till tour starts after
  the shift opens, every shown step has an outline, the bubble does not overlap the search field; the sheet docks at
  the bottom and moves to the top for the pay button, Lewati under Lanjut; 1280 px keeps the bubble.
- [test] `CoachMark.test.tsx`: `sheetEdge`, the sheet's button order below 480 px, the bubble's order above.

## Files

- `apps/pos-web/src/components/guide.tsx`, `components/guide-rules.ts`, `components/guide-rules.test.ts`
- `apps/pos-web/src/components/feedback-host.tsx`, `lib/describe-error.ts`, `routes/index.tsx`
- `packages/ui/src/primitives/CoachMark/` (`CoachMark.tsx`, its test, `index.ts`). `POS-COPY.md` still lists only
  `placeBubble`; it is outside the folder the owner allowed, so it waits for the owner's word.

## Follow-up (PR 138 review nit)

The auto start waited for its first step's element with a 700 ms timer that never stopped on a screen without it.
A time cap would break the till, whose search field appears only when the shift is opened, minutes later. It now
waits with a DOM observer (no timer), and reads the page for an open dialog at the moment it starts, since a dialog
opened in the same render is not in `blocked` yet. QA at 360x640 repeated: dashboard auto start, no till tour
before the shift (also in a new session), till tour after the shift, 0 console errors.
