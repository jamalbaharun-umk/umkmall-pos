# @lapak/ui

[← Packages](../README.md)

Lapak is the POS design system (design 80, owner-approved 2026-12-11). This package is workspace-private: pos-web
imports it, nothing publishes it.

| Path | What it is |
|---|---|
| `tokens.css` | The Lapak palette and every colour role of `@umkmall/ui` pointed at it. Loaded by pos-web's `app.css` after the library's tokens |
| `src/index.ts`, `src/primitives.ts`, `src/compositions.ts`, `src/layouts.ts` | `@umkmall/ui` re-exported, plus Lapak's own components |
| `src/components/` | `Hero` (the purple field with the screen's main number and a detail line), `Highlight` (the yellow "act on this" box), `QuickActions` (round shortcuts), `MenuTile` (a till product tile), `CartBar` (the phone till's purple item-and-pay bar) |
| `src/contrast.ts` | Contrast arithmetic over the token files, for tests |

## Rules

- `packages/ui` is never edited: Lapak changes it only through tokens and wraps it with new components.
- A colour is a token here, never a value in a screen. A new token needs a passing pair in `src/tokens.test.ts`.
- #8B67EC (bright purple) is for large fields and drawings only, never under text.
- The yellow highlight is for something real to act on, at most one per screen.
- Status always carries a word, never colour alone.

`npm test -w @lapak/ui` runs the token and component tests.
