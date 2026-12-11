# Restaurant mode and the Android printer app

Epic: UMK-2385 (child of UMK-1924). Owner request 2026-12-11 11:10 WIB: "kerjakan semua", after the 100-persona survey
(https://claude.ai/artifact/9NRyDd7WGSw67LcAmhqzDj) and the gap list (https://claude.ai/artifact/Mx1zWpdGX8D9AcBuq7B6u8).
Reference implementation: `Instant-Worker/web-ordering` (Servana, MIT): its customization groups, stations and Android
print drivers are the model; code copied from it keeps its MIT notice in `NOTICE`.

## Goal

A warung makan, kedai kopi or small restaurant can sell on the POS without paper: menu options with extra prices, a note
per line, the order type (makan di sini, bungkus, ojol) with its own price, bundles, a queue or table number printed
big, and kitchen tickets per station. An F&B store gets all of it switched on at onboarding. Every store, F&B or not,
can print straight to a thermal printer from the Android app.

Not in scope now (owner, same message): tables and open bill, split bill, kitchen display, QR self-order, reservations.

## Units

Each unit is its own plan file when it starts, its own PR, and server work without a screen may start before its design
(owner rule 2026-11-24). UI waits for the designer thread's persona-approved design.

| Unit | What | Server | Screen |
|---|---|---|---|
| RM1 | Menu options (option groups shared across products) | `catalog/options*`, sale lines, quote, receipt | product page, till picker, receipt |
| RM2 | Note per cart line | `sale_lines.note`, receipt | till cart line |
| RM3 | Order type per sale + price per type | `sales.order_type`, product prices per type, reports | till header, product page, settings |
| RM4 | Bundles (fixed items + choice slots) | bundle product type, stock and cost per component | product page, till picker |
| RM5 | Queue number (daily) or table number | `sales.queue_number` via `takeNumber`, `sales.table_label` | pay screen, receipt |
| RM6 | Kitchen tickets per station | stations, category to station, ticket document per sale | settings, print |
| RM7 | Restaurant mode at onboarding | `store.restaurant_mode`, F&B business templates turn it on | Mulai, settings highlight |
| RM8 | Android printer app | print document endpoint | `apps/pos-android` shell, printer setup |

## Rulings (proposed here, open to the owner)

- **R1 Shared option groups.** A group ("Level pedas", choose exactly 1; "Topping", choose 0 to 3) belongs to the
  store and is attached to many products, in order. Editing it once changes every product (Servana's shared choice
  groups). Options carry `price` (rupiah added per unit, 0 allowed) and may name an ingredient with a quantity in base
  units, drawn from stock when sold (RM1b).
- **R2 Price.** A line's list price is the product's unit price (after a wholesale tier) plus the sum of its options'
  prices. Options are allowed on the base unit only (no options on a dus line). A manual price replaces the whole list
  price, options included, under the usual permission.
- **R3 Snapshot.** The chosen options are copied onto the sale (`sale_line_options`: group name, option name, price),
  so editing or deleting an option never changes a past receipt.
- **R4 Lines.** The same product may be on several lines when their options or notes differ (two Mie Ayam, one level 1,
  one level 3). The old "Satu produk dan satuan cukup satu baris" stays for lines with identical options and note.
- **R5 Required groups.** A sale of a product without a choice in one of its required groups answers 422 naming the
  group ("Pilih Level pedas"), also for the agent and a queued offline sale; an inactive or unknown option answers 422.
- **R6 Order type.** `dine_in`, `takeaway`, `ojol_gofood`, `ojol_grabfood`, `ojol_shopeefood`; null for a store without
  restaurant mode. A product may have a price per ojol platform; without one it sells at its normal price.
- **R7 Queue number.** Taken in the transaction that completes the sale (like the receipt number), from 1 every store
  day, only when restaurant mode is on. A table label is typed by the cashier (up to 10 characters).
- **R8 Printing.** The receipt and the kitchen ticket are documents pos-api builds (lines, options, notes, big number);
  the browser prints them with its dialog and the Android app prints them natively (ESC/POS, Sunmi, iMin, Epson,
  Star). The printer setup stays on the device, never on the server (Servana ADR-110).

## RM1 + RM2 (first PR): Definition of Done

- [test] e2e: an owner creates a group with options, attaches it to two products, reorders and detaches it; store B
  gets 404 for store A's group and options on read, update and delete, and cannot attach them to its products.
- [test] e2e: a sale with options prices each line as unit price plus options, stores the snapshot, prints it on the
  receipt with the line note, and keeps it after the option is renamed and deleted.
- [test] e2e: a required group left empty, too many choices, an option of another product's group, and an option of
  store B answer 422; two lines of one product with different options are accepted; identical ones are refused.
- [test] e2e: `POST /sales/quote` prices options the same way as `POST /sales`.
- [test] the purge guard sees the new tables (they have `tenant_id`); the RLS guard sees them enabled.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build` green.

## RM1 + RM2 files

- `apps/pos-api/src/db/schema/catalog.ts` (`option_groups`, `options`, `product_option_groups`), `sales.ts`
  (`sale_lines.note`, `sale_lines.options_price`, `sale_line_options`), one drizzle migration.
- `apps/pos-api/src/catalog/options.controller.ts`, `options.service.ts`, `options.schemas.ts`.
- `apps/pos-api/src/sales/sales.schemas.ts`, `sales.service.ts` (price, insert, quote, receipt).
- `apps/pos-api/test/menu-options.e2e-spec.ts`.
