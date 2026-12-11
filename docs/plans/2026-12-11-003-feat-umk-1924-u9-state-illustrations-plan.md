# U9: illustrations and motion for every screen state (design 79)

Design 79, persona-approved v2 (zero findings), owner approved 2026-12-11 ("setujuii, gass implementasi semuaa"):
https://claude.ai/artifact/JPsX8KpmNv3f5V2cqKXKjL

## Goal

One family of flat, geometric illustrations (a warung, a cart, a receipt, coins, a box: no faces, no words in the
picture) with calm motion for the loading, empty, error, no-signal, no-permission, maintenance, success, printer and
QRIS states of pos-web. One component, used through the shared state pieces (`Empty`, `PageLoading`, `PageError`,
`Forbidden`, `OfflineNotice`) so features 1 to 78 get it through the design's page x state matrix.

## Rulings carried from the design

- The component lives in pos-web (`components/illustration.tsx`); `packages/ui` stays untouched (same exception as
  charts and CoachMark, design 79 decision 1). Flat geometric style (decision 2). Other cases are added later (3).
- Colours are system tokens only (`--surface-weak-brand`, `--surface-default-brand`, `--surface-default-primary`,
  `--icon-default-primary`, `--icon-default-warning`, `--icon-default-success`): no hex in the drawing, so a theme
  that changes the tokens changes the picture.
- Decorative: `aria-hidden`, always next to words that carry the meaning. Loading words sit in `role="status"`.
- Motion: transform and opacity only; repeating motion only while waiting; empty and error states move slowly or once;
  everything stops under `prefers-reduced-motion: reduce`; every animation pauses while the page is hidden.
- Sizes: 160 px on a phone, 200 px from `md`, 64 px in small panels (cart, search in the till).
- Page loading shows nothing for 0.3 s, then stays at least 0.6 s (router `defaultPendingMs`/`defaultPendingMinMs`);
  after 8 s the words change to say the signal is slow and the data is safe.
- Lists keep the library `Skeleton` (its sweep is transform based and already off under reduced motion).
- Saving buttons keep the library Button's `isLoading` spinner.

## Definition of Done

- [test] `illustration.test.ts`: every kind in the matrix is drawn; the drawings use no hex/rgb colour; the CSS stops
  motion under reduced motion and pauses it while hidden; animations use only transform/opacity.
- [test] guard: every `<Empty` names its illustration `kind` (typecheck enforces it; the guard keeps it from being
  defaulted away).
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.
- [qa] screenshots at 375 and 1280 of loading, empty, error, offline, forbidden, success.
- [manual] reviewer checks against design 79 and the antislop rules.

## Files

- `apps/pos-web/src/components/illustration.tsx` (new): `Illustration`, `StateView`, `ILLUSTRATION_KINDS`.
- `apps/pos-web/src/styles/illustration.css` (new), imported by `styles/app.css`.
- `components/page.tsx`: `Empty` takes `kind`; `PageLoading`, `PageError`, `Forbidden` draw theirs.
- `components/offline-notice.tsx`, `components/pos-page.tsx`, `router.tsx`.
- Every `<Empty` call site: its kind from the matrix.
- Till: empty cart, search without result, success dialog, QRIS paid/waiting, pairing wait.
