# pos-web

[← Back to the project README](../../README.md)

The merchant web app of UMKMall POS, for desktop and phone. TanStack Start (React 19) on Vite and Nitro, styled with
Tailwind CSS 4 and [`@lapak/ui`](../../packages/lapak-ui/README.md) (Lapak, which wraps `@umkmall/ui`). Interface
language: Indonesian.
How to use each screen: [how to use](../../README.md#-how-to-use-a-day-at-toko-sari-makmur).

## Run

Start [pos-api](../pos-api/README.md) first, then from the repository root:

```bash
POS_API_URL=http://localhost:3000 POS_DEV_USER_ID=<user id> npm run dev -w pos-web
```

Open http://localhost:3101. Full steps: [installation](../../README.md#-installation).

| Variable | Meaning |
|---|---|
| `POS_API_URL` | Where pos-api is |
| `UMKMALL_WEB_URL` | UMKMall policy pages linked from the consent dialog (default https://umkmall.id) |
| `POS_DEV_USER_ID` | Local only: enables **Masuk (pengembangan)** |

```bash
npm run typecheck -w pos-web && npm test -w pos-web && npm run build -w pos-web
```

## Layout

| Path | Content |
|---|---|
| `src/routes/` | One folder per area: `kasir`, `catalog`, `staf`, `laporan`, `pengaturan`, `asisten` (chat, `kuota`, `otomatis`), `kesehatan-usaha`, … Mode restoran lives in `pengaturan/mode-restoran` and the till's `-use-till-resto.ts` |
| `src/nav.ts` | The whole navigation: label, route, permission; also the phone tab bar (`phoneTabs`) and the home shortcuts (`SHORTCUTS`) |
| `src/components/` | App shell, page layout, confirm and feedback dialogs, `illustration.tsx` (the state drawings: `StateView`, `LoadingNote`) |
| `src/lib/feedback.ts` | Success toast or error dialog for every action |
| `src/lib/api.server.ts` | Server-side calls to pos-api |
| `src/styles/app.css` | Tailwind setup; its colour roles point at the Lapak tokens. `illustration.css` animates the drawings, off under reduced motion |
| `e2e/` | Playwright suite over every screen, desktop and phone ([how to run](../../README.md#browser-end-to-end-tests)) |

## Rules

- Use only `@lapak/ui` (components and tokens); never import `@umkmall/ui` directly.
- Every action ends in a success toast or a clear error dialog.
- Every screen has loading, empty and error states, on desktop and phone widths.
- A new screen adds one line to `src/nav.ts`.
- An empty state names its drawing (`<Empty kind=…>`); motion stops under `prefers-reduced-motion`.
- The assistant chat uses AI SDK's `useChat`, drawn with library components; `POST /asisten/chat` relays the stream to
  pos-api.

## Libraries

TanStack Router and Start, React 19, Vite 8, Nitro, Tailwind CSS 4, `tw-animate-css`, lucide-react, AI SDK (`ai`,
`@ai-sdk/react`), `qrcode-generator`, `barcode-detector` with zxing-wasm; Vitest, Playwright and TypeScript for checks.
