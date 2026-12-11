# Lapak design system (design 80), staged rollout

Epic UMK-1924. Design 80 "Lapak" v5: https://claude.ai/artifact/9DceGr1XHLtUT399KtcdhG. Approved by the owner on
2026-12-11 ("saya mau sistem desain baru", a generic package name, a brighter colour set, "ganti dong set warnanya",
"iya okeh, gasss"). The persona recheck of v5 passed with zero findings.

## Goal

The POS gets its own design system, Lapak: purple #6C3BE2 as the brand, yellow #FFC400 as the one highlight a screen
may carry, dark leaf green, amber and red for status (always with a word), Be Vietnam Pro, rounder cards. It ships as
the workspace-private package `@lapak/ui` (`packages/lapak-ui`, never published), which wraps `@umkmall/ui`:

- `tokens.css` gives the library's own channel variables the Lapak values (palette steps, and every text, icon,
  surface, border and callout role pointing at a step with `var()`), so every library component, the charts and the
  design 79 illustrations change colour with no edit to `packages/ui`, which stays untouched.
- `src/components` holds the POS's own components the library has no match for.
- Screens import from `@lapak/ui` (and `/primitives`, `/compositions`, `/layouts`), never from `@umkmall/ui`.

## Stages (one PR each, plan and code together)

| Stage | What | State |
|---|---|---|
| S1 | Tokens, the package, `Hero`, `Highlight`, `QuickActions`, every import moved to `@lapak/ui`, CLAUDE.md rule | merged (PR 294) |
| S2 | Shell: phone tab bar (at most five tabs) and home shortcuts built from `nav.ts` filtered by permission; sidebar active item filled purple; dashboard hero and highlight | merged (PR 297) |
| S3 | Kasir: rounded menu tiles with purple prices, the full-width purple cart bar | merged (PR 304) |
| S4 | Every other screen, Asisten POS (purple thinking dots, answers without bubbles) and Kesehatan usaha included | merged (PR 307) |
| S5 | Dark theme (its own values, not inverted) and the per-device "Tampilan" picker: Terang, Gelap, Ikuti perangkat | this PR |

Dark values are designed (design 80 picture 2) and ship with S5, together with the picker and a check of the screens
in both themes (antislop R-34).

## S1 Definition of Done

- [test] `packages/lapak-ui/src/tokens.test.ts`: the palette is design 80 v5's; every text pair is >= 4.5:1 (ink,
  second text, brand, success, warning, error on page, card and tints; white on purple, pill and solid toasts; ink on
  yellow); bars and status icons >= 3:1 on white; no text role uses the bright purple #8B67EC; every colour role of
  the library has a Lapak value.
- [test] `packages/lapak-ui/src/components/components.test.tsx`: `Hero`, `Highlight`, `QuickActions` render their
  label, value, landmarks and links; `QuickActions` renders nothing for an empty list and takes the caller's link.
- [test] `apps/pos-web/src/lapak-imports.guard.test.ts`: no pos-web source imports `@umkmall/ui`; app.css loads the
  Lapak tokens after the library's and scans the Lapak sources. Proven once by putting a direct import back (red),
  then restoring it.
- [test] `apps/pos-web/src/styles/contrast.guard.test.ts`: app.css's light roles only point at tokens; chart status
  badges keep 4.5:1, now read through the Lapak tokens.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.
- [qa] Screens rendered from the build at 375 and 1280 px show the purple theme, illustrations in the new colours.

## S2 Definition of Done

- [test] `nav.test.ts`: a reader of reports gets the tabs Dasbor, Kasir, Produk, Laporan; a cashier Dasbor, Kasir,
  Kasbon, Riwayat; a tab shows only when its NAV entry is visible; never more than four plus "Menu"; shortcuts follow
  permission and route, four at most.
- [test] `-dashboard/wording.test.ts`: the hero's change in words; the highlight picks overdue kasbon, then products
  out, then products low, else nothing.
- [test] `components.test.tsx`: the hero's detail line.
- [cmd] lint, typecheck, tests and build of pos-web and @lapak/ui; browser e2e (75 tests, phone and desktop).
- [qa] Dashboard at 375 px: purple field, shortcuts, yellow highlight, bottom tabs; at 1280 px the sidebar's current
  screen is a filled purple row.

Tab label: the first tab is "Dasbor", the screen's own title, where the design drew "Beranda", so the tab, the sidebar
and the page heading say one word.

## S3 Definition of Done

- [test] `components.test.tsx`: `MenuTile` puts the name before the bold purple price, shows the cart count only
  above zero, dims a sold-out tile and marks a blocked one `aria-disabled`; `CartBar` is one purple bar, count left and
  amount right, and a disabled pay dims only its own half.
- [test] e2e `till.spec.ts` (phone): two taps give "Lihat pesanan, 2 item" on the bar and "Bayar Rp10.000" opens the
  payment sheet.
- [cmd] lint, typecheck, tests and build of pos-web and @lapak/ui; browser e2e (phone and desktop).
- [qa] Till at a phone width: 16 px rounded tiles with a soft shadow, name then purple price, purple bar at the bottom;
  at 1280 px the same tiles beside the cart.

Notes: the tiles and the bar are `@lapak/ui` components (`MenuTile`, `CartBar`), so the variant tile and the product
tile are one card. The bar is two buttons in one bar (count shows the order, which sits below the products on a phone;
the amount opens payment), not an action pair. `--lapak-shadow-tap` is the one tap shadow. `packages/ui/tokens.css`
defines `--radius-2xl: 24` without a unit, which makes Tailwind's `rounded-2xl` draw square corners wherever it is
used in pos-web (also the library Dialog's default `rounded-t-2xl`, so every sheet had square corners); app.css now
sets `--radius-xs`, `--radius-2xl` and `--radius-3xl` inline with a unit (guard `styles/radius.guard.test.ts`).

Payment method picker (owner 2026-12-11: "contek" the web-ordering checkout's payment options): the segmented control
of the pay sheet becomes `MethodCards` (`routes/kasir/-method-cards.tsx`): a card per method with a purple glyph tile,
the name and, from `sm`, one line on what the method does; the chosen card is tinted with a purple ring; native radios
named by the method. Two to a row at every width, so the keypad keeps its place at 360x640; more than four methods on a
phone keep the one-row dropdown (g68f-01).

## S4 Definition of Done

Most screens took Lapak through the tokens in S1 (purple buttons, tabs, alerts, illustrations, the Asisten POS thinking
dots and its answers without bubbles, Kesehatan usaha's word badges); a sweep of the owner's screens at 412 and 1280 px
found one thing left: the card corner.

- [test] `components.test.tsx`: `@lapak/ui`'s `Card` defaults to `rounded="md"` (16 px, design 80 "kartu 16"), keeps
  `lg` (24) when asked, and is the `Card` both `@lapak/ui` and `@lapak/ui/compositions` export (it shadows the library
  Card of `export *`). Sheets keep 24.
- [cmd] lint, typecheck, tests and build of pos-web and @lapak/ui; browser e2e.
- [qa] Products, Laporan, Kasbon, Pengaturan at 412 and 1280 px: 16 px cards.

## S5 Definition of Done

The dark theme is the `:root.dark` block of `@lapak/ui`'s `tokens.css`: the palette steps turned around by hand (n0 is
the dark card, n400 the light text), so every role of S1 reads right without a second map. The `dark` class goes on
`<html>`; pos-web's old shadcn `.dark` block is gone.

- [test] `tokens.test.ts`: every text pair passes 4.5:1 in light AND dark (the var() chain resolved per theme), graphics
  3:1 on the dark card, and the dark block changes only names the light theme has.
- [test] `lib/theme.test.ts`: the choice read from storage, "Ikuti perangkat" follows the device, "Terang"/"Gelap" win.
- [test] e2e `theme.spec.ts`: Gelap applies at once with its toast and holds after a reload; a dark device is dark
  from the first paint (inline boot script) and follows a change of the device's setting.
- [test] e2e `shell.spec.ts`: the menu marks one current entry (the router's Link had also marked Kasir on
  /kasir/riwayat in both themes); proven red without the fix.
- [qa] Dasbor, Kasir, Riwayat, Produk, Laporan, Pelanggan, Pengaturan, Tampilan, Pengeluaran, Asisten POS at 360 and
  1280 px in dark. Found and fixed: the library's dark chart block expects its own palette, so charts and stat tiles
  were white; `:root.dark .ds-chart` gives them the light mapping on the turned palette.
- [cmd] lint, typecheck, tests and build of pos-web and @lapak/ui; full browser e2e.

## Files

- `packages/lapak-ui/` (new): `package.json`, `tokens.css`, `src/index.ts`, `src/primitives.ts`,
  `src/compositions.ts`, `src/layouts.ts`, `src/components/{hero,highlight,quick-actions}.tsx`, `src/contrast.ts`
  (test helper), tests, `README.md`.
- `apps/pos-web/src/styles/app.css`: imports the Lapak tokens, its colour roles read them; the POS's own ink
  overrides are gone (Lapak's values pass).
- `apps/pos-web/src/**`: imports `@umkmall/ui...` become `@lapak/ui...` (no other change).
- `CLAUDE.md`, `packages/README.md`: the UI rule and the antislop palette line.

## Decisions taken in the design

- Package name `@lapak/ui` (owner asked for a generic, non-UMKMall name).
- #8B67EC is for large fields and drawings only, never under text. Every chart bar carries its number, because the
  third and fourth series are close in colour.
- The yellow highlight is only for something real to act on (kasbon due, stock running out), never an advert.
