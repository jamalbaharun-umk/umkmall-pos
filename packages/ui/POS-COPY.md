# @umkmall/ui (POS copy)

A snapshot of UMKMall's design system, copied from the UMKMall monorepo `packages/ui` at commit
`2f46a4230` (2026-11-17) because the package is not published yet (owner decision, UMK-1924). Publishing it to
GitHub Packages is the follow-up; when it lands, this folder is deleted and `@umkmall/ui` comes from the registry.

Differences from the monorepo original, all deliberate:
- `tsconfig.json` is standalone (the original extends the monorepo root); `tsconfig.pos.json` typechecks the web
  surface only (excludes `src/native` and tests).
- `package.json` scripts: `typecheck`, and `test`, which runs only the chart tests (below) and the two token guards
  (`no-raw-colour`, `no-px-font-size`). The rest of the package's tests guard monorepo consumers (`apps/mobile`, …)
  and stay in the monorepo; many of them cannot pass in this copy.

## Local addition: charts (owner exception 2026-11-26, UMK-2074)

Charts are the ONE thing built here rather than copied. The owner allowed it so the POS reports and the server PDF
share one chart standard (UI guideline "Panduan Dasar UI POS", section 7). No existing file was changed except the
one-line export in `src/primitives/index.ts` and the `test` script above. **A later re-vendor keeps these files**:

- `src/primitives/Charts/` (everything in it): `BarChart`, `LineChart`, `AreaChart`, `DonutChart`, `SegmentedBar`,
  `Sparkline`, `StatTile`, `MarginTile`, `HeatStrip`, `Meter`, `MeterList`, `ChartFrame`, the rupiah/number
  formatters (`formatRupiah`, `formatRupiahShort`, …), the scale maths, `theme.tsx` (the `--ds-chart-*` tokens, light
  and dark) and their tests (`charts.*.test.ts(x)`).
- the line `export * from './Charts';` at the end of `src/primitives/index.ts`;
- the `test` script in `package.json`.

They are pure SVG (no charting dependency), render with `react-dom/server`, and read colour only from tokens. When
the package is published, move this folder to the monorepo first.

## Local addition: CoachMark (owner exception 2026-11-28, UMK-2134)

The step-by-step guide bubble (design 46) is the second thing built here, on the same terms as the charts: a later
re-vendor keeps these files, and the component moves to the monorepo first when the package is published.

- `src/primitives/CoachMark/` (everything in it): `CoachMark`, `placeBubble` and their test;
- the line `export * from './CoachMark';` at the end of `src/primitives/index.ts`;
- `src/primitives/CoachMark` in the `test` script of `package.json`.

It has no contract entry and no story yet (the POS has no Storybook); it reads colour and type only from tokens
(`border-default-brand`, `text-ds-*`), so both token guards cover it.

Do not edit any other component here. A needed change goes to the monorepo first, then this copy is refreshed from it.

## Known upstream issues

- **`Select` with `portal` + `showSearch` never opens on a real pointer click** (seen 2026-11-17, UMK-1924 QA): the
  document-level outside-press handler closes the portalled list in the same pointer sequence that opened it; a
  scripted `button.click()` still opens it, so automated tests miss it (Select.tsx warns about portalled lists
  near its outside-press handling). POS workaround: never pass `portal` together with `showSearch` (`portal` alone opens fine and is used by the dialog
  form Selects in `routes/pelanggan/-ui.tsx`; the purchase and stock-opname line pickers
  render in place inside a table whose container is `overflow-visible`; guarded by
  `apps/pos-web/src/routes/pembelian/-no-portal.test.ts`). Fix belongs in the monorepo's `packages/ui`, then this
  copy is refreshed.

## Local change: 44 px tap targets (owner exception 2026-12-01)

The owner allowed two edits to existing files so every control on a POS screen is at least 44 px (antislop audit):

- `src/primitives/sidebar-classes.ts`: `SIDEBAR_TOGGLE` is `h-11 w-11` (was `h-8 w-8`).
- `src/primitives/field-classes.ts`: `BOX_SIZE.small` adds `min-h-11` (TextField, DateTimeInput and Select small were
  40 to 42 px).

**A later re-vendor keeps both**, or the guard `apps/pos-web/src/styles/tap-target.guard.test.ts` turns red.

## Local change: chart status badge contrast (owner exception 2026-12-01)

The owner allowed one edit inside `src/primitives/Charts/theme.tsx` (antislop audit, WCAG AA):

- `--ds-chart-status-warn` is `var(--yellow-y600)` (5.3:1 on white; y500 was below 4.5:1).
- `.ds-chart-badge` text is `0.75rem` (12 px).

Guarded by `apps/pos-web/src/styles/contrast.guard.test.ts` ("chart status badges").
