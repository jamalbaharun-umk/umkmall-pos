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
- **R6 Order type** (design 76, owner-approved). `dine_in`, `takeaway`, `ojol` with its app (`gofood`, `grabfood`,
  `shopeefood`) and an optional order code or driver name; null for a store without order types. One ojol price per
  product for every app (`products.ojol_price`, base unit, no wholesale tiers); none sells at the normal price. An ojol
  order is paid through the app: the store's "Aplikasi ojol" method (`is_platform`, made by the first ojol sale, never
  listed or picked by hand), completed at once, nothing charged at payment-api, not drawer cash; the shift answers it
  as `platformSales` ("Dibayar lewat aplikasi ojol"). The till's type is kept as sent even after the owner turns order
  types off (a sale rung up offline), like the buyer source. Ojol commission is a later phase.
- **R7 Queue number.** One sequence "A-001" (owner-approved), taken in the transaction that completes the sale (like
  the receipt number, also when a PG sale completes later), from 1 every store day, only while the mode and its queue
  numbers are on. A table label or buyer's name is typed by the cashier (up to 20 characters).
- **R7b Settings.** `pos.restaurant_settings`, one row per store; no row is the mode off. Only the owner changes it
  (`PUT /restaurant/settings`, 403 for staff); every till reads it (`GET`, a helper route). Turning a feature off hides
  it and keeps its data.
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

## RM3 + RM5 + settings (second PR): Definition of Done

- [test] e2e: the mode starts off; a cashier reads and gets 403 on change; turning the starting type off moves it to
  the next type on; all types off, a starting type that is off, an empty body and an unknown switch answer 422; store
  B's settings are its own.
- [test] e2e: with the mode on, sales take the starting type and A-001, A-002; store B starts at A-001; a new store
  day starts at A-001 again (revert-red: without the day reset the test fails); the receipt prints type, table, queue.
- [test] e2e: mode off gives no type and no number; a sent type is kept; queue numbers off gives none.
- [test] e2e: an ojol quote and sale price with the ojol price (a product without one at its normal price), need the
  app, refuse a picked method, save paid = total and change 0 under "Aplikasi ojol"; the shift shows `platformSales`
  apart from cash; the method is not listed, not usable for another sale; a second ojol sale reuses it; the report
  splits ojol per app; a name clash answers 409.
- [test] the helper route pin and the `pos.sales` reader guard list the new route and report.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build` green (the purge chmod test fails as root only).

## RM3 + RM5 files

- `apps/pos-api/src/db/schema/restaurant.ts` (`restaurant_settings`), `catalog.ts` (`products.ojol_price`), `sales.ts`
  (`payment_methods.is_platform`, `sales.order_type`, `ojol_app`, `ojol_ref`, `table_label`, `queue_number`,
  `queue_day`), migration `0091_restaurant_order_types`.
- `apps/pos-api/src/restaurant/` (settings, queue number, order-type report).
- `apps/pos-api/src/sales/` (order type, ojol pricing and method, queue number), `payments-client/payment-sync.service.ts`
  (queue number on a later completion), `shifts/shifts.service.ts` (`platformSales`), `payment-methods/` and
  `receivables/` (the ojol method is hidden and never pays a kasbon).
- `apps/pos-api/test/restaurant-orders.e2e-spec.ts`.

## RM4 + RM1b (third PR): pakets and option products

Rulings (design 77, owner-approved):

- **R9 Paket.** A product of type `bundle`: one price, no stock of its own. Its fixed items are `bundle_items`
  (product, base units per paket, at most 10; never a paket inside a paket). Its choice slots are option groups attached
  to it whose options name a product; each slot offers at least two choices. A slot choice may add a price.
- **R10 Option product.** An option may name a product and its base units per unit sold (`options.product_id`,
  `product_qty`): an ingredient ("Susu oat", 30 ml, RM1b) or the menu item of a paket's slot ("Es teh", 1).
- **R11 Stock and cost.** A paket's items and every option product are drawn like lines of their own (their deducting
  recipe, or their stock, or the known cost of a product without stock), in one product-id lock order with the rest
  of the sale, and costed to the line they belong to. A product sold alone and inside a paket is checked once against
  its whole need. A void gives everything back (stock moves carry the sale's id).
- **R12 Snapshot.** `sale_line_items` keeps a paket's fixed items as sold; `sale_line_options` keeps the option's
  product and its units for the whole line, for the kitchen ticket (RM6) and the receipt.

Definition of Done:

- [test] e2e `test/bundles.e2e-spec.ts`: a paket sells at its price with its items and slot choice on the receipt, draws
  and costs them, and a void restores the stock (revert-red: without the draw of the items two tests fail); a slot
  choice adds its price; an empty required slot answers 422; a product sold alone and in a paket is refused together
  when short; a non-paket, a paket inside a paket, a duplicate item, a one-choice slot and another store's products
  answer 422, another store's paket 404; an option's ingredient is drawn and costed.
- [test] e2e (PR 291 review): an ojol order is voided without drawer cash and leaves the report; an ojol order sent
  with the mode off is kept at the ojol price.
- [test] the purge seed holds a sold paket; the helper pin lists `GET /catalog/products/:productId/bundle-items`.
- [cmd] lint, typecheck, test, build green.

## RM6 (fourth PR): kitchen tickets per station

Rulings (design 76, owner-approved):

- **R13 Stations.** A store names up to 10 stations ("Dapur", "Bar") and routes each category to at most one of them
  (`kitchen_stations`, `kitchen_station_categories`). A category without a station prints no ticket; the settings list
  names those categories so the owner sees what is left out. Stations change with `catalog.manage`; the till reads them.
- **R14 Ticket.** One ticket per station per sale, built from the sale as it was saved: queue or table, order type, ojol
  reference, cashier, time, and per line the quantity, name, options and note. No price on a kitchen ticket. A paket's
  fixed items go to their own stations under the paket's name; a slot choice that is a menu item goes as "X (dari
  Paket)"; an ingredient option stays an option of its line.
- **R15 Print status.** The till reports a printed ticket (`kitchen_ticket_prints`, one row per sale and station; a
  reprint moves the time). A voided sale shows "BATAL" and asks for a void ticket where an order ticket was printed.
  The tickets of a sale are read by whoever may read its receipt (same authorization), so another store gets 404.
- **R16 Switch.** The tickets answer `enabled: false` unless the mode is on with kitchen tickets on; printing itself is
  the screen's job (browser print now, the Android app's printer in RM8).

Definition of Done:

- [test] e2e `test/kitchen-tickets.e2e-spec.ts`: a sale splits into one ticket per station without prices, a paket by its
  items, a slot choice and options and notes kept; printed and void-printed times are recorded and a void ticket is
  refused for a sale that was not voided; a voided sale shows BATAL (revert-red: without the category routing the split
  test fails); station names and categories are unique per store, the cap holds, a cashier cannot change stations,
  another store gets 404 on stations and tickets.
- [test] the purge seed holds a station, its category and a printed ticket; the helper pin lists the three till routes.
- [cmd] lint, typecheck, test, build green.

## RM7 server (same PR as RM6): business type at Mulai and the setup card

Rulings (design 74, owner-approved):

- **R17 Business type.** Mulai's six choices map to `store_profiles.business_type`: `retail` (toko), `restaurant`,
  `cafe`, `bakery`, `catering`, `other` (jasa atau usaha lain); the older `wholesale`, `fnb`, `fashion` and `pharmacy`
  stay valid. `PUT /store/profile/business-type` saves the type alone (a store without a profile gets an empty name and
  address, so "Profil dan struk" stays open) and answers `restaurantSuggested` for `fnb`, `restaurant`, `cafe`,
  `bakery` and `catering`. Turning the mode on stays the owner's `PUT /restaurant/settings` ("Lanjut"); "Nanti saja"
  sends nothing. The choice locks nothing.
- **R18 Setup card.** `GET /restaurant/setup` (`catalog.manage`) answers five steps: a menu item with an option group,
  order types chosen (`restaurant_settings.order_types_set_at`, stamped the first time the owner saves a type switch or
  the starting type; turning the mode on alone is not a choice), a printer (`printer_ready_at`, stamped by any till's
  `POST /restaurant/setup/printer` after a test print succeeds), a kitchen station, and a paket. `visible` only while
  the mode is on and a step is open, like Kelengkapan toko.

Definition of Done:

- [test] e2e `test/restaurant-setup.e2e-spec.ts`: food kinds are suggested the mode and others are not; the type saves
  before a name exists and keeps a later name; an unknown type, a tenant id in the body and a cashier are refused; the
  card is hidden with the mode off, counts each step and hides when all five are done; another store starts at 0 and a
  cashier cannot read it (revert-red: without the order-type stamp the card test fails).
- [test] the helper pin lists `POST /restaurant/setup/printer`.
- [cmd] lint, typecheck, test, build green.

## Web, designs 74 and 75 (fifth PR)

Screens for what RM1, RM2 and RM7 serve. Rulings:

- **R19 Mode restoran page.** `/pengaturan/mode-restoran` (nav, `catalog.manage`): the mode switch, one switch per
  feature and order type, and the starting type. Only the owner changes them (an admin reads the page with a note); a
  failed save puts the switch back and opens the error dialog. The last offered order type cannot be turned off.
- **R20 Mulai.** The first question is the business type (six choices). A food kind takes the owner to "Mode restoran
  kami nyalakan" ("Lanjut" turns it on, "Nanti saja" leaves it off); other kinds and staff go straight to "Mulai dari
  mana?". The dashboard shows "Siapkan toko makan minum" from `GET /restaurant/setup`, linking only to screens that
  exist.
- **R21 A switched-off feature asks nothing.** With the mode or Pilihan menu off, the till does not ask a product's
  groups and the sale requires none (a paket still requires its slots): `SalesService.price` reads the settings. Options
  sent anyway are still taken and priced, like an order type (PR 291), so a sale rung up offline while the switch was on
  is never refused from the outbox. Data is kept. `GET /catalog/option-groups` also answers `products` (each product's group ids, in order) so the till needs one
  call.
- **R22 Choices at the till.** Both tills open the same sheet for a product with groups; a required group is filled
  before the line is added; sold-out choices are listed, not offered. A line's key holds its choices and note, so the
  same choices add up to x2 and different ones make two lines. The till keeps the switches and groups on the device
  (`pos.kasir.resto`, no sale data) so it asks the same without signal.
- **R23 Product page.** A product (not an ingredient) lists its groups while the feature is on, or while it still has
  groups. The owner attaches a group the store has, builds one (name, "Wajib dipilih" = at least one, a limit,
  choices with an extra price and a sold-out switch) or takes one off; editing a shared group says how many other
  menu items use it. Ingredient amounts per choice are kept on save but not edited here yet.

Definition of Done:

- [test] pos-web unit tests for `-restaurant.ts`, `-menu-options.ts` (cart keys, sheet rules, both tills render the
  sheet, revert-red: the helper till without it fails) and `-menu-groups.ts` (wording, round trip, field errors).
- [test] pos-api: `menu-options.e2e-spec.ts` "does not ask for choices while Pilihan menu is off, still takes ones sent"
  (revert-red: without the settings check the sale asks for the group).
- [qa] browser e2e `e2e/restaurant.spec.ts` (desktop and phone): settings and the dashboard card, the till's sheet
  with a required choice, a priced choice and a note, the product page's group editor; the onboarding spec picks a
  business type first.
- [cmd] lint, typecheck, test, build green.

## Web, design 76 (sixth PR): order type, ojol, receipt and report

Screens for what RM3 and RM5 serve (PR 291). Rulings:

- **R24 Order type at the till.** A three-way "Jenis pesanan" above the menu, shown only when more than one type is
  offered; every new order starts at the owner's starting type. "Ojol" asks "Pesanan dari mana?" (GoFood, GrabFood,
  ShopeeFood) before it can be paid; "Ganti" changes the app. The cart takes "Nomor meja atau nama" (20 characters)
  and, for ojol, "Kode pesanan atau nama driver" (40). Only the ojol choice asks pos-api for a new quote; typing a
  table does not.
- **R25 Ojol pay.** An ojol order shows "Bayar ojol": the total and "Dibayar lewat GoFood", no method choice, no cash,
  and "Simpan pesanan" sends no payment method (pos-api picks "Aplikasi ojol"). It runs through the same pay path as
  every sale, so the pending-key and outbox rules hold.
- **R26 Receipt.** Under the store header: the queue label large (A-014), the type in capitals ("BUNGKUS",
  "OJOL, GOFOOD"), "Meja/nama" and the ojol order code. Under each line: paket items, "+ choice" (with its price when
  it costs extra) and "Catatan: ...". The WhatsApp receipt carries the same lines (owner rule: it matches print).
- **R27 Product form.** "Harga ojol" (empty = the normal price) shows while Mode restoran takes ojol orders, or when
  the product already has one; clearing it sends null.
- **R28 Report and shift.** `/laporan/jenis-pesanan` (`reports.view`): revenue without tax and sales per type, each
  ojol app on its own line and all ojol together, this month or last; "Tanpa jenis" in grey without a bar. Tutup kasir
  names "Dibayar lewat aplikasi ojol, tidak masuk laci" beside the drawer rows (`platformSales`).
- **Not in this PR:** order type on the helper till (it sells as before, no type), a PDF of the order type report.

Definition of Done:

- [test] pos-web unit tests: `-order-type.test.ts` (offered types, start and fallback, fields trimmed, price
  signature), `-receipt-order.test.ts` (type in capitals, line extras order), `-jenis-pesanan.test.ts` (empty, rows,
  ojol total), `whatsapp.test.ts` (restaurant receipt lines), the pending-key guard on the ojol path.
- [qa] browser e2e `e2e/restaurant.spec.ts` (desktop and phone): takeaway with a table name, a GoFood order at the ojol
  price with no cash choice, both receipts, the report rows, the shift's `platformSales`.
- [cmd] lint, typecheck, test, build green.

## Web, design 77 part 1 (seventh PR): kitchen stations and printing tickets

Screens for what RM6 serves (PR 296). The paket builder is the next PR. Rulings:

- **R29 Pengaturan > Tiket dapur.** `/pengaturan/tiket-dapur` (nav, `catalog.manage`): the owner's "Cetak tiket
  dapur" switch (Mode restoran's `kitchenTickets`; a note and a link while the mode is off), the stations with their
  categories, "Tambah station", "Ubah" and "Hapus" (a confirm says the categories stop printing until moved). The
  editor lists every category once; one held by another station shows "(di Bar)" and cannot be ticked. Categories in
  no station are named in a warning. A printer per station is the Android app's (design 78), not this page's.
- **R30 Printing.** After payment the success dialog (both tills) offers "Cetak tiket dapur" while the mode and its
  tickets are on; the receipt offers "Tiket dapur" to reprint. `/kasir/tiket/$id` (bare, open to a helper) prints every
  ticket of the sale at once, one slip each, no price; then reports each one printed (`order`, or `void` for a voided
  sale whose ticket went out) and shows "Tercetak" or "Belum tercetak" with "Cetak ulang tiket" and "Lewati". A failed
  report says so and never touches the sale.
- **R31 PR 310 follow-ups.** An ojol order asks pos-api for the ojol quote once its app is picked (`priceSignature`
  reads `isOjol`). An ojol order never waits on the device without signal: pos-api prices it with the ojol price when
  it arrives, so a temporary receipt could show the wrong total. It stays in the cart with "Pesanan ojol perlu sinyal
  untuk disimpan".

Definition of Done:

- [test] pos-web unit tests: `-kitchen.test.ts` (category choices, name checks, unrouted words), `-kitchen-ticket.test.ts`
  (ticket lines without price, which kind prints, printed state), `nav.test.ts` (a helper opens the tickets),
  `-order-type.test.ts` (ojol quote waits for the app).
- [qa] browser e2e `e2e/restaurant.spec.ts` (desktop and phone): the owner builds Dapur and Bar, a sale prints both
  tickets from the success dialog without prices and pos-api records both as printed; an offline ojol order stays in the
  cart with its message. `screens.spec.ts` opens the ticket page.
- [cmd] lint, typecheck, test, build green.

## Web, design 77 part 2 (eighth PR): the paket builder

Screens for what RM4 serves (PR 293). Rulings:

- **R32 A paket is a product type.** The product form offers "Paket" as a type only on create and only while Mode
  restoran and its Paket switch are on; a paket stays a paket on edit. A paket has no cost field ("Modal paket
  dihitung dari isinya setiap kali terjual."), no units and no wholesale tiers.
- **R33 The paket's page.** Instead of the menu-options and variant panels a paket shows "Isi tetap" (menu items with a
  count, at most 10, saved with "Simpan isi") and "Pilihan (slot)" (at most 10 per slot, each slot exactly one choice,
  at least two choices, an extra price that may be Rp0). A slot is an option group whose options point at products,
  attached to the paket. The pickers list sold menu items, never a paket or the paket itself, and show the first page
  before anything is typed.
- **R34 The till.** A paket always opens the choice sheet, also while Pilihan menu is off (pos-api requires its slots);
  the sheet lists the fixed items under the title. With the Paket switch off, the till does not show pakets.

Definition of Done:

- [test] pos-web unit tests: `-paket.test.ts` (item rows, slot checks and input, summary), `-menu-options.test.ts`
  (a paket asks its slots with Pilihan menu off).
- [qa] browser e2e `e2e/restaurant.spec.ts` (desktop and phone): the owner creates "Paket Hemat A", adds two fixed
  items and a drink slot (the one-choice slot is refused first), and the till sells it with the paid extra; pos-api
  totals Rp30.000 and keeps the choice on the line.
- [cmd] lint, typecheck, test, build green.

## Web, design 78 (ninth PR): thermal printing through the Android app

The web half of RM8; the app itself is the next PR. The page talks to the app through one bridge,
`window.TokolioPrinter` (`lib/native-printer.ts`), which exists only inside the app's WebView. Rulings:

- **R35 The bridge contract.** Every call takes and answers JSON strings: `info()` (app version and this device's
  printers), `discover(kind)` (`sunmi`, `bluetooth` (paired devices), `usb`; `needsPermission` when Android asked for
  Bluetooth access), `save(printer)`, `remove(id)`, `print(job)` (answers a job id; the result comes later as the
  `tokolio-print` window event `{ jobId, ok, error }`, 20 seconds without a word counts as failed). A printer is
  `{ id, name, kind, address, paper: 58|80, receipt, drawer, stations[], connected }`, kept by the app on the device
  (printers are hardware, not store data). A job is `{ printerId, lines, drawer }`.
- **R36 pos-web lays out every slip.** `lib/slip.ts` wraps text to the paper (32 characters on 58 mm, 48 on 80 mm, half
  for double size) and turns signs a basic code page lacks into plain ones; `kasir/-slips.ts` builds the receipt and
  the kitchen ticket line for line like the printed pages. The app only styles and sends lines (ESC/POS), so the
  layout is tested in vitest and the app stays small.
- **R37 Who prints what.** Receipts go to every printer with "Cetak struk"; a station's ticket goes to the printers
  ticked for that station, else to the receipt printers (a one-printer warung still gets its tickets). The drawer
  opens only on the first print of a cash sale (the success dialog) and on "Cetak uji"; a reprint never opens it and
  there is no drawer button.
- **R38 Printing after payment.** Inside the app, with a printer set up, the success dialog (both tills) prints the
  receipt and, with Mode restoran's tickets on, the kitchen tickets by itself, and says "Struk tercetak" or which
  printer failed and why; the sale is never touched. "Cetak struk" and "Cetak tiket dapur" stay for a reprint. A ticket
  is reported printed only when one of its printers printed it.
- **R39 Pengaturan > Printer** (`/pengaturan/printer`, open to every signed-in person: the cashier at the device
  reconnects its printer). Outside the app: the app's download (`POS_ANDROID_APP_URL`, `POS_ANDROID_APP_VERSION`; no
  URL says it is not out yet), the install steps, and that the browser's dialog keeps working. Inside the app: the
  device's printers with status in words, "Tambah printer" (Sunmi's own, Bluetooth, USB or LAN by IP), name, paper,
  "Cetak struk", "Buka laci kas", stations, "Cetak uji" (a new printer tests itself once), "Ubah", "Hapus", and
  "Versi baru tersedia" when the app is older. A successful test print marks the dashboard step "Hubungkan printer".
- **R40 Android browser without the app.** The receipt prints through the dialog and offers "Pasang aplikasi".

Definition of Done:

- [test] pos-web unit tests: `lib/slip.test.ts` (signs, wrapping, pairs, double size), `kasir/-slips.test.ts` (receipt,
  void mark, ticket without price, test ruler), `lib/native-printer.test.ts` (well-formed printers, routing, print
  answer and timeout, error words), `pengaturan/-printer.test.ts` (used-for words, status, editor checks, versions).
- [qa] browser e2e `e2e/restaurant.spec.ts` with a fake bridge (desktop and phone): the owner adds the Sunmi printer,
  its test print opens the drawer and marks the dashboard step, and a cash sale prints its receipt by itself with the
  drawer and the right total. `screens.spec.ts` opens the new page.
- [cmd] lint, typecheck, test, build green.
- [manual] on a real Sunmi V2/V3 once the app is built: receipt, ticket, drawer, Bluetooth and LAN printers.

## RM8 (tenth PR): the Android app

`apps/pos-android`, native Kotlin (owner: a WebView shell like Servana's Kasir Android, not Expo). Rulings:

- **R41 One origin.** The app loads the POS address fixed at build time (`-PposUrl`, https for a release). Only that
  origin stays in the WebView and only it may call `window.TokolioPrinter`; every other link opens outside. The bridge
  checks the origin on every call, so a page the WebView was sent to cannot print or read the printers.
- **R42 The app prints what it is given.** It encodes pos-web's lines as ESC/POS (alignment, bold, double size, feed,
  cut), one queue per printer. Sunmi's built-in printer goes through Sunmi's printer service (paper state read first,
  `no_paper` reported), Bluetooth through paired devices (SPP, Android 12's BLUETOOTH_CONNECT asked when needed), USB
  through the first bulk OUT endpoint (Android asks the person once), network printers by raw TCP (9100 by default).
  Each print records whether the printer answered, which the page shows as Terhubung or Terputus.
- **R43 Printers stay on the device.** Kept in the app's own storage, never sent to pos-api; deleting the app forgets
  them. No PIN, card or session is stored by the app; the session is pos-web's cookie in the WebView.
- **R44 Distribution.** A signed APK from a direct link first (design 78's proposal), Play Store later. The CI job
  `android` builds and tests the app only when it changes.

Definition of Done:

- [test] JVM unit tests `EscPosTest` (line styling and cut, drawer only when asked, ASCII, printer and job parsing, LAN
  address).
- [cmd] `./gradlew testDebugUnitTest lintDebug assembleDebug` green (lint: 0 errors).
- [manual] on a Sunmi V2 or V3: install the debug APK pointed at pos-web, add the built-in printer, test print, a cash
  sale prints the receipt and opens the drawer (T-series), kitchen tickets print; a Bluetooth printer and a network
  printer on a tablet. Not done in this PR: no device in the build container.

