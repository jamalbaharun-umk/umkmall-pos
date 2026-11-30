# UMK-2152: pairing steps that match the real path

Unit: U1 (onboarding), Linear UMK-2152. UI QA on 360x640.

## Goal

A cashier's phone at `/kasir/masuk` told the owner to open "Pengguna, Perangkat, Hubungkan perangkat". A solo owner
(UMK-2121) has no such menu: Perangkat was a team screen, hidden until the first staff member. The steps must name a
path that exists, and `/staf/perangkat` must say plainly which of its two ways to use.

## Decisions

- Perangkat is no longer a team screen: it shows in solo-owner mode too. Staf, Peran, Setoran penagih and Log aktivitas
  stay hidden. A paired phone is how a solo owner starts with a cashier, and the steps on any new phone stay true
  (the issue's other option, "visible until the first device", would make the steps wrong on the second phone).
- The pairing screen shows three numbered steps. The menu label and the button label come from `lib/pairing.ts`
  (`PAIR_MENU_LABEL`, `PAIR_BUTTON_LABEL`), the same constants `nav.ts` and the page use, so the words cannot drift.
- `/staf/perangkat` has two cards side by side from `md`, stacked on a phone: "HP ini jadi HP kasir" (name, then
  "Jadikan HP kasir") and "Sambungkan HP kasir lain pakai kode" (button "Sambungkan pakai kode", which opens the
  existing pairing dialog). The header button is gone. The page's guide gets one step per card.

## Definition of Done

- [test] `nav.test.ts`: in solo-owner mode Perangkat shows, its label is `PAIR_MENU_LABEL`; the other team screens hide.
  Revert-red: putting `team: true` back fails it.
- [test] `guides.test.ts` passes with the new targets `bind-this` and `pair-code`.
- [cmd] `npm run lint && npm run typecheck`, pos-web vitest, `npm run build -w pos-web`.
- [qa] 375 px and 1280 px: `/staf/perangkat` as a solo owner, the pairing dialog, `/kasir/masuk` on an unpaired device.

## Files

- `apps/pos-web/src/lib/pairing.ts`, `nav.ts`, `nav.test.ts`, `guides.ts`
- `apps/pos-web/src/routes/kasir/-pairing-screen.tsx`, `routes/staf/perangkat.tsx`
