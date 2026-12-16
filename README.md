<div align="center">

# 🏪 Tokolio

### UMKMall's cashier, and the data behind everything else UMKMall does for your shop

**Tokolio exists to support UMKMall. It is one of UMKMall's tools, and the main source of data for all its other features: the store's database, ledger and figures that the HPP calculator, UMKMall's agent (over MCP) and the reports read from. For the shop it is a cashier, a stock book and a cash notebook that run on a phone, tablet or computer.**

[![CI](https://github.com/jamalbaharun-umk/umkmall-pos/actions/workflows/ci.yml/badge.svg)](https://github.com/jamalbaharun-umk/umkmall-pos/actions/workflows/ci.yml)
![License: GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-blue)
![Node.js 22+](https://img.shields.io/badge/node-22%2B-339933)
![Status: in development](https://img.shields.io/badge/status-in%20development-orange)

[Why](#-why-tokolio) · [UMKMall ecosystem](#-a-tool-of-the-umkmall-ecosystem) · [**Recipes and HPP**](#-star-feature-ingredients-recipes-and-production) · [Strengths](#-why-shops-can-rely-on-it) · [All features](#-features) · [Asisten POS](#asisten-pos-the-assistant-inside-the-pos) · [Mode restoran](#mode-restoran-warung-makan-kafe-and-katering) · [Install](#-installation) · [How to use](#-how-to-use-a-day-at-toko-sari-makmur) · [Coming soon](#-coming-soon) · [Contributing](#-contributing)

<img src="docs/screenshots/83-kasir.png" alt="Cashier screen on a desktop" width="68%" />
<img src="docs/screenshots/21-hp-qris-menunggu.png" alt="Dynamic QRIS payment on a phone" width="21%" />

</div>

---

## 💡 Why Tokolio

UMKMall can only help a shop with the facts the shop has. The POS records them where they happen, at the counter,
and hands them to the rest of UMKMall. For the owner, that starts with questions like these:

- The shop was busy all day, yet the drawer feels light tonight.
- A neighbour's *kasbon* lives in a notebook that nobody can find.
- You learn the cooking oil is gone when a customer asks for it.
- You know your sales, but not your **profit**.

Tokolio answers each of them from a phone, tablet or computer:

| Your question | The answer |
|---|---|
| Where did the money go? | Every cashier session is opened with a count and closed with a count, and the difference is shown |
| Who still owes me? | Every *kasbon* has a name, a balance and a due date |
| What must I restock? | Stock moves with each sale and purchase, with a running-low filter |
| Did I make money today? | Sales minus cost of goods minus expenses, on one page |
| What does one portion really cost me? | A [recipe](#-star-feature-ingredients-recipes-and-production) adds up ingredients, waste, packaging and labour |
| Egg price went up. Which menu suffers? | The dashboard shows which recipe cost rose, the new margin and a suggested price |
| Can I trust my staff's receipts? | Own PIN per person; cancelling needs an admin PIN and a reason |

> **Project status:** in active development, not yet deployed to production. Online payments have a Singapay adapter
> (dynamic QRIS and virtual accounts) that has not yet been run against Singapay itself, and a built-in practice gateway. No real money moves
> through them.

## 💪 Why shops can rely on it

| Strength | In practice |
|---|---|
| **Keeps selling without signal** | Cash, debit and kasbon sales, kasbon instalments and expenses wait on the phone and send themselves later, once each |
| **Built for the counter** | One tap for exact cash, a pay button that stays on screen, USB or camera barcode scan, held carts, change of cashier |
| **Money you can trace** | Integer rupiah, server-computed prices, a count at open and close with a reason for any difference, corrections as new lines instead of erasing |
| **Real cost, not a guess** | Recipes with sub-recipes, waste and labour, buying per kg, ons, liter or dus, and a warning when a recipe cost rises |
| **Kind to older owners** | Indonesian plain words, **20rb** and **1,5jt** typing with **Terbaca** under the field, guides per screen, **Teks besar** |
| **Phone first, desktop ready** | Wide lists become cards on a phone; reports show charts and export CSV and PDF |
| **Staff without sharing the owner login** | Own PIN, roles, paired devices, a selling-only helper till, an activity log |
| **Private by design** | One store per UMKMall account, row-level security, offline copies kept per person and cleared at sign-out or when someone else signs in, large cash corrections approved by the owner only, security headers and limits on code and PIN tries, test payment methods hidden in production |
| **Part of UMKMall** | The same figures feed UMKMall's tools through the POS MCP server, with preview-first writes and an off switch |

## 🧩 A tool of the UMKMall ecosystem

Tokolio is not a separate product. It is **one of UMKMall's tools**, like the HPP calculator or the finance
notebook in the UMKMall app and web, and **the main source of data** for all of UMKMall's features. It holds what the
rest of UMKMall needs from a shop:

| UMKMall needs… | Tokolio is… |
|---|---|
| Real sales, stock and customers | **The store's database**: products, units and prices, stock batches at cost, customers, suppliers |
| Money it can trust | **The store's ledger**: every sale, cashier session, drawer movement, kasbon, expense and refund, in integer rupiah, append-only where money moves |
| A place to put its results | **The place results land**: an HPP calculated in UMKMall becomes POS products with cost and selling price |
| Facts for its journeys and tools | **The source of figures**: actual margins per product, profit and loss, purchases, all readable by UMKMall's agent |

How it fits:

- **One account, one ecosystem.** The owner signs in with their **UMKMall account** by a WhatsApp code (a one-time
  password checked by UMKMall); no second password, and the POS never sees UMKMall's login cookie. One UMKMall account is one store. Cashiers are local POS users with a PIN on a
  paired device.
- **UMKMall's agent can work the POS for the owner** over MCP ([docs/agent-integration.md](docs/agent-integration.md)):
  it reads the catalog, stock, sales, margins, profit and loss, the money ledger and recipe costs, and, with the
  owner's write consent, creates products and recipes, imports HPP results, adds product photos, receives stock, opens
  a cashier session when asked and records sales, members, kasbon payments and suppliers. Every write previews first and runs
  once. It never changes an existing product's price, voids a receipt, takes cash out of a drawer or touches store
  settings. It also reads how a goal went before and after, business alerts, products worth promoting and a business
  profile, and, with write consent, creates a **new** voucher (at most 30% off, preview first). A new store starts with
  both switches off: the owner turns on **Membaca data toko** and, with the owner PIN, **Mencatat dan membuat** in
  **Pengaturan** → **Asisten UMKMall**. **The POS side is built; connecting UMKMall's own agent to it is still
  planned.**
- **UMKMall's features can feed on POS data**: "Strategi Harga dan Profit" and the HPP calculator (cost, price, actual
  margin), the finance notebook (Catatan Keuangan) and cashflow templates (the ledger feed), chat and label tools
  (products, prices, stock). [Feature by feature](#-features) below.
- **Erasure follows UMKMall.** When a UMKMall account is erased, UMKMall calls the POS purge endpoint, which deletes
  that store's data, payments included.

The app speaks **Indonesian**. This documentation is in English and quotes the on-screen labels exactly, **in bold**.

## ⭐ Star feature: ingredients, recipes and production

Many food sellers know their selling price by heart and their real cost only by feeling. **Resep** (recipe) and
**Produksi** (production) turn that feeling into a number.

<img src="docs/screenshots/63-resep-detail.png" alt="Recipe of fried rice: cost per portion, margin and cost composition" width="80%" />

| What you get | What it means |
|---|---|
| **Bahan baku** | Ingredients are products of type ingredient, with their own unit (gram, ml, pcs), stock and cost from your latest purchase, or a manual cost before the first one |
| **Biaya per porsi** | True ingredient cost of one portion, including waste (**Terbuang**) and packaging |
| **Modal 1 porsi** | The same plus labour per batch. Fixed costs such as rent stay in expenses, so they are not counted twice |
| **Sub-resep** | A sambal or sauce made once and used in many menus, up to 3 levels deep |
| **Margin and Harga usulan** | Your margin now, and the price that reaches your target margin, rounded up to Rp100 |
| **Samakan modal produk** | One button saves the recipe cost as the product's cost, so profit reports use it. Selling prices never change by themselves |
| **Biaya resep naik** | A dashboard card when your purchases push a recipe's cost up |
| **Produksi** | Record a batch: ingredients leave stock oldest first, finished goods enter with their actual cost, and a short plan tells you what is missing (**Pakai n batch**) |
| **Stok bahan berkurang: Saat terjual** | For menus made to order: each sale takes its ingredients off stock. The till shows how many portions the stock allows, and refuses a sale the ingredients cannot cover |

### Three shops, three stories

*Illustrative stories. The screens and numbers come from a demo shop.*

#### 🍳 Warung makan: "Why is my profit thinner this week?"

Bu Ani sells fried rice at Rp18.000. She buys eggs again and they cost Rp2.600 instead of Rp2.000. Nothing on her
menu changed, yet the dashboard says **Nasi Goreng naik 16,6%**: from Rp6.315 to Rp7.365 a portion, margin now 59,1%.
To keep a 60% margin the suggestion is Rp18.500. She decides; the POS does not touch her price.

<img src="docs/screenshots/61-biaya-resep-naik.png" alt="Dasbor card showing recipe cost increases" width="80%" />

#### ☕ Kedai kopi: "Which drink earns the least?"

The recipe list compares cost per portion. *Kopi Susu Gula Aren* costs Rp7.543 for coffee, milk, palm sugar,
cup and straw; at Rp15.000 the margin is under 50%. The owner can raise the price, shrink the dose or push another
drink, with numbers instead of guesses.

<img src="docs/screenshots/62-resep.png" alt="Recipe list with cost per portion" width="80%" />

#### 🍞 Bakery: "Can I take tomorrow's big order?"

A customer wants 400 butter buns. Planning 20 batches shows at once that flour is short by 17.450 gram and butter by
3.400 gram, and offers **Pakai 2 batch**, what the current stock allows. When an earlier run of 2 batches gave 38 buns instead
of 40, the owner recorded the real result, and the cost per bun came from what actually came out.

<img src="docs/screenshots/67-produksi-baru.png" alt="Production plan with missing ingredients" width="80%" />

### How to do it

1. **Add ingredients.** **Produk** → **Tambah produk**, set **Jenis** to **Bahan baku** and a usage unit (gram, ml, pcs),
   or add one from the recipe form with **Tambah bahan baru**.
2. **Give them a cost** by buying them in **Pembelian**, per kg, ons or liter if that is how you buy. Before the first
   purchase, set **Harga bahan manual** from the recipe page.
3. **Create the recipe.** **Resep** → **Resep baru**: pick the product, add ingredients with the amount used, set how
   many portions one cooking gives, then **Simpan resep**. Waste, labour, base recipes and notes are under
   **Pengaturan lanjutan**.
4. **Read the result.** Open the recipe for **Modal 1 porsi**, the margin and the cost composition. Press **Samakan
   modal produk** to use that cost in reports.
5. **Answer Stok bahan berkurang kapan?** on the recipe page.
6. **Saat masak** (cook first, sell later): **Produksi** → **Produksi baru**, choose the recipe and the number of
   batches, type the real result (**Hasil sebenarnya**) and press **Catat produksi**.
7. **Saat terjual** (made to order): every sale takes its ingredients off stock, so there is nothing to record in
   **Produksi** (it would count the ingredients twice). If the product still has finished stock, **Nolkan stok produk
   dan nyalakan** does both in one step. The till then shows **Bisa dibuat N**, refuses a sale the ingredients cannot
   cover, and cancelling the sale puts them back.

<p><img src="docs/screenshots/clean/04-resep-potong-bahan-desktop.png" alt="Recipe page with stock deduction on every sale switched on" width="64%" /> <img src="docs/screenshots/clean/04-kasir-bisa-dibuat-hp.png" alt="Bisa dibuat 25 on a till tile on a phone" width="28%" /></p>

A product page has **Resep** and **Produksi** shortcuts.

<p><img src="docs/screenshots/66-resep-baru.png" alt="New recipe form" width="48%" /> <img src="docs/screenshots/68-produksi.png" alt="Production history" width="48%" /></p>
<p><img src="docs/screenshots/65-resep-saran.png" alt="Suggested price" width="48%" /> <img src="docs/screenshots/69-produk-resep.png" alt="Product page with recipe and production shortcuts" width="48%" /></p>
<p><img src="docs/screenshots/86-hp-resep.png" alt="Recipe on a phone" width="24%" /> <img src="docs/screenshots/87-hp-produksi.png" alt="Production plan on a phone" width="24%" /> <img src="docs/screenshots/88-hp-biaya-naik.png" alt="Cost rise card on a phone" width="24%" /></p>

A warung that turns it on for *Nasi Telur* sees the egg stock fall with every plate, and a coffee shop sees how many
cups of *Kopi Susu* the milk in the fridge still covers.

**With UMKMall:** the agent tool `hpp_product_data` hands UMKMall's HPP calculators each product's price, cost, sales,
purchases and recipe breakdown; `import_hpp_products` turns an HPP result into POS products; `create_recipe` writes a
recipe for a new product. All three exist in the POS today.

### 🔜 Planned: ingredient prices from Tipku

> **Not built yet.** This is the direction we plan. The Tipku connection, its data and its timing are not designed.

Today the POS learns that an ingredient got dearer only **after** you buy it. The plan is to connect with **Tipku** to
get ingredient price details, so you can hear about a price change earlier and see what it does to your HPP and margin.

```mermaid
flowchart LR
  T["Tipku<br/>ingredient price details"] -.->|planned| P["POS ingredient"]
  P -.-> R["Recipe cost (HPP)"]
  R -.-> M["Margin and suggested price"]
  M -.-> N["Notice to the owner<br/>who decides"]
```

| Use case | Example of what we want to tell you |
|---|---|
| 🔔 Price change alert | "Eggs are up. Fried rice would cost more per portion" |
| 📉 Margin impact | Which menus fall below your target margin, and a suggested price |
| 🛒 Buying decision | Compare what you paid with current price details before you restock |

As with today's cost card, the intent is that **you** decide: no selling price changes by itself.

## ✨ Features

Every feature, with a use case at the shop and with UMKMall. **✅ POS tool** means UMKMall's agent can already do it
through the POS MCP server (connecting UMKMall's agent is still planned). **💡 Idea** means a possible use that is not
built.

### Getting started and people

| Feature | At your shop | With UMKMall |
|---|---|---|
| Owner sign-in by WhatsApp code | No new password for Bu Ani | ✅ Built into the POS: UMKMall checks the code, one account is one store |
| Owner PIN set or reset by WhatsApp code (**Pengaturan** → **Keamanan**) | A forgotten PIN comes back with a code on the owner's own phone, not a new sign-in | ✅ The code comes from UMKMall's WhatsApp sign-in |
| Owner PIN asked the first time it is needed | Sign-in has no PIN step; the first void, large discount or helper handover asks for the WhatsApp code, then the PIN, and carries on | ✅ The code comes from UMKMall's WhatsApp sign-in |
| First product with no category, empty **Stok awal** sells as **Tanpa stok** | A new store adds its first product in one form; nothing is blocked by an empty stock field | ✅ POS tool `create_product` |
| **Isi harga** per category (**Pakai untuk yang kosong**) | Every drink of a template gets Rp5.000 in one tap; prices already typed stay | 💡 Suggest prices from UMKMall's HPP |
| Setup paths (**Mulai**): business templates, HPP, CSV import | A new coffee stall starts with 22 ready products instead of a blank list | ✅ POS tool `import_hpp_products` for HPP results |
| Setup checklist (**Kelengkapan toko**) | Shows what is left: owner PIN, tax, first sale | 💡 Show the same progress in UMKMall |
| Step-by-step guides (**Panduan**) and **Teks besar** | An older owner learns each screen, with larger text | 💡 Link the guides from UMKMall help |
| Store profile, logo, static QRIS, tax, timezone | Receipts and reports carry the shop's identity | ✅ POS tool `business_context` |
| Staff with PINs, roles and permissions | Each receipt has a name; helpers see only what they need | 💡 Invite staff with their own UMKMall account |
| Paired cashier devices (6-digit code) | A staff phone sells without the owner's login | 💡 Manage devices from UMKMall |
| Device names unique per store, one open code per phone, **HP ini sudah terpasang** for a store without staff | Two phones are never both called "Kasir 1"; a paired phone of a solo owner opens with **Masuk sebagai pemilik** | 💡 Manage devices from UMKMall |
| Warning when a cashier is still signed in on another device | Two tills, one drawer: the sign-in toast names the other phone, nothing is blocked | 💡 Show live devices in UMKMall |
| Receipt footer and paper width (58 or 80 mm) on the store profile | The receipt ends with "Barang yang sudah dibeli tidak dapat ditukar" and fits the store's printer | ✅ POS tool `business_context` reads the profile |
| Owner-alone mode | A one-person warung skips staff menus and the opening step | ✅ POS tools `current_shift`, `record_sale` |
| Hand over to a helper (**Serahkan ke pembantu**) | A relative sells for an hour; no cost, profit or void access | 💡 Show helper sales in UMKMall's daily summary |
| **Ganti kasir** at the till | The morning cashier hands the till to the evening one; the cashier stays open and a half-done cart is held first | 💡 Show who sold when in UMKMall |
| **Asisten UMKMall** switches **Membaca data toko** and **Mencatat dan membuat** | The owner decides what the assistant may see and what it may write, with a list of what is always forbidden | ✅ Both off for a new store; turning writing off stops it at its next request, and agent actions land in **Log aktivitas** |
| Activity log (**Log aktivitas**) | See who cancelled, discounted or took drawer cash | ✅ POS tool `agent_activity` lists what the agent did |

### Selling

| Feature | At your shop | With UMKMall |
|---|---|---|
| Cashier screen on desktop and phone | Sell a plate of rice in a few taps | ✅ POS tool `record_sale`: "record two iced teas, cash" |
| **The till finds every product**: search, category tabs, **Muat lagi**, barcode | A grocery with thousands of items finds the oldest one as fast as the newest, and still can without signal (up to 5,000 products kept on the phone) | ✅ POS tool `search_products` |
| **Bayar uang pas** and quick-cash chips | A 3-item cash sale with the exact money is 5 taps | ✅ `record_sale` pays the server's amount due |
| Keyboard barcode scanner with no field focused | A USB scanner works the moment the till opens; a code scanned twice in 1.5 s counts once | 💡 Not an agent tool |
| **Harga grosir** customer | A building contractor or reseller pays the lowest wholesale price at any quantity; a dus keeps its fixed price | ✅ `record_sale` with the customer prices the same way |
| EDC approval code on a card sale (**Kode persetujuan EDC**, optional) | A disputed card payment is matched with the bank's statement by the code on the receipt | 💡 Match card payments in Catatan Keuangan |
| Sizes and colours as one tile | A clothing shop shows one *Kaos Polos* tile; the cashier picks Hitam M in the picker | 💡 Variants are not an agent tool yet |
| **Tahan keranjang** (hold a cart) | A customer runs back for her wallet; the cashier serves the next one and opens the cart again later | 💡 Not an agent tool |
| Camera barcode scan | A phone replaces a barcode scanner | 💡 Reuse scanned codes in UMKMall labels |
| **Produk cepat** (quick product at the till) | Sell a new snack now, complete its cost later | ✅ POS tool `create_product` |
| Order and item discounts (large ones need a PIN) | Reward a regular without hiding it | 💡 Discount results in UMKMall promos |
| Vouchers | `DISKON10` for neighbourhood customers | 💡 Vouchers handed out by UMKMall campaigns |
| Customers (**Pelanggan**) | Know the regulars | ✅ POS tools `search_members`, `create_member` |
| Cash, debit, static QRIS, **Kasbon** | Take money the way the customer pays | ✅ POS tool `list_payment_methods` |
| Receipts: print and **Kirim struk WhatsApp** | Paper or a WhatsApp message | 💡 Link the receipt to a UMKMall shop page |
| Void with admin PIN and reason | Mistakes are corrected openly | The agent cannot void, by design |
| Selling without signal (**Simpan tanpa sinyal**) for cash, debit and kasbon | The signal drops at the market; the sale is kept on the phone with a temporary receipt **T-1** and sent by itself when the signal returns, never twice | 💡 Not an agent tool; agent sales need a connection |
| **Kasbon** instalments without signal | Bu Rina pays Rp20.000 while the network is down; it shows **Pembayaran belum terkirim** and is sent later | 💡 Not an agent tool |
| Received purchase without signal | Goods arrive while the network is down: **Simpan, barang masuk** keeps the purchase on the device and sends it later | 💡 Not an agent tool |
| One clear note when saving needs signal | New products, draft purchases and stock counts are not queued; the screen says so once and reloads by itself when the signal returns | 💡 Not an agent tool |
| Offline customer list, **Halaman ini butuh sinyal** | The till says its customer list comes from the phone; screens that need a connection say so and what to do | 💡 Not an agent tool |
| **Riwayat** opens on the **30 hari terakhir**; search by receipt number or customer looks through all time; **Hari ini** and **Kemarin** chips | "Struk #7, the one from Bu Rina" is found in one search | 💡 Not an agent tool |
| Hold numbers **Menunggu M3** and **Keranjang 3**; the paid sale reads **Struk #7 (tadi M3)** | Nobody confuses a waiting QR with a printed receipt | 💡 Not an agent tool |
| Online payments: dynamic QRIS and bank virtual accounts through Singapay *(adapter built, not yet run against Singapay)*, new QR, switch to cash; a refund is returned by hand because Singapay has no refund API; payment link on the practice gateway only | A QR that confirms itself | 💡 Live money after legal approval |
| **Pembeli tahu dari** at the pay screen (optional, off by default) | Budi taps "Instagram" or "WhatsApp" and skips it when in a hurry | 💡 Show which channel brings buyers; the agent does not set it |
| **Perlu ditinjau** | Late or unmatched money is not lost | 💡 Alert the owner in UMKMall |

### Cash and credit

| Feature | At your shop | With UMKMall |
|---|---|---|
| Cashier sessions, drawer in and out, **Kas laci** | Know where tonight's money went | ✅ POS tools `open_shift` (only when asked), `ledger_entries` |
| Money fields read **20rb** and **1,5jt** | Type the amount the way you say it; **Terbaca: Rp20.000** shows under the field | 💡 The same reader in UMKMall's forms |
| **Batalkan entri** and **Koreksi entri** for a wrong cash entry | A Rp500.000 typed as Rp5.000.000 is fixed by a reversing line, never erased. In an open session the owner's PIN is needed above Rp100.000; a closed session's correction needs a second person's PIN, and above Rp100.000 only the owner's | The agent cannot correct cash, by design |
| **Tutup hari** | One screen: count the drawer, take your share, leave the float | 💡 A daily summary in UMKMall |
| Reason for a drawer difference at close, last close shown when opening | A Rp20.000 shortfall is written down as "kembalian salah", not argued about tomorrow | 💡 Show differences in UMKMall's daily summary |
| **Kas toko** and collector deposits | Cash collected on the road is tracked until handed in | ✅ Money movements in `ledger_entries` |
| Receivables (**Kasbon pelanggan**), instalments, corrections | Ibu Rina's balance and due date | ✅ POS tools `list_receivables`, `record_receivable_payment` |
| Kasbon limit (**Batas utang**) and default due days (**Jatuh tempo bawaan**) per customer | Pak Joko may owe up to Rp200.000; past it the till asks for the owner's PIN or a smaller kasbon | 💡 Warn the owner in UMKMall about customers near their limit |
| **Laporan kasbon** (debts by age) and **Kirim pengingat** by WhatsApp on **Kasbon pelanggan** | Remind late payers politely | 💡 Cashflow planning in UMKMall |
| Editable WhatsApp reminder and kasbon statement by WhatsApp | The owner writes the reminder in her own words and sends the customer the full list of what is owed | 💡 Cashflow planning in UMKMall |
| Collector list most overdue first, **Uang di penagih, belum disetor** | The collector starts with the oldest debt; the owner sees cash still on the road | ✅ Money movements in `ledger_entries` |
| Expenses (**Pengeluaran**) | Electricity and wages stop hiding | ✅ Read through `ledger_entries` into Catatan Keuangan |
| Expenses without signal, receipt photo, own categories, **Belanja pasar/bahan** | Market shopping is noted on the phone at the market and sent when the signal comes back; the nota photo stays with it | ✅ Read through `ledger_entries`; the photo stays in the POS |

### Stock, buying and cost

| Feature | At your shop | With UMKMall |
|---|---|---|
| Products, categories, photos, barcodes, units, wholesale prices | Sell per piece or per box | ✅ POS tools `search_products`, `create_category`, `create_product`, `add_product_photo` |
| **Produk varian**: one product in sizes and colours, each with its own price and stock | *Kaos Polos* in S, M, L × Hitam, Putih is 6 products made in one form | 💡 Variants are not an agent tool yet |
| CSV import (Excel, Moka, Majoo), with **Ukuran** and **Warna** columns for variants | Move an old product list in one go | 💡 Import a UMKMall catalog the same way |
| Low stock and expiry warnings | Restock the oil, sell the bread first | ✅ POS tool `get_product_stock` |
| **Kurangi stok** (broken, lost, expired, used by the shop) | Two cracked eggs leave the stock with a reason; their cost shows in Untung rugi | 💡 Not an agent tool |
| Product list sort, **Segera kedaluwarsa** filter, 25/50/100 per page | The dashboard's expiry card opens the products to sell first | ✅ POS tool `search_products` |
| Selling below cost allowed with a warning | A clearance sale is saved; the form says it sells at a loss | The agent still refuses a price below cost |
| A refused save names the clash ("SKU sudah dipakai Kopi Susu") | The owner knows which product to change, with no "reload" advice | The agent never changes an existing product, by design |
| Buy ingredients per **kg**, **ons** or **liter** | "5 kg at Rp15.000" is stored as 5.000 gram with the right cost per gram | ✅ Costs reach the agent through `hpp_product_data` |
| Recipe kept when the signal drops | A half-typed recipe is saved on the device and sent when the connection returns | 💡 Not an agent tool |
| Suppliers | Know who sells what | ✅ POS tools `list_suppliers`, `create_supplier` |
| **Daftar belanja**: what to buy, grouped by supplier, from the last 7, 3 or 14 days of sales | The oil and sugar running out are listed under the agent they came from, with a count in whole dus; one tap saves the draft purchase and opens WhatsApp with the order message (no prices in it) | 💡 Not an agent tool yet; the Asisten will propose it later |
| Purchases, due dates, supplier payments and returns | Keep supplier debts visible | ✅ POS tools `stock_in`, `purchasing_report` |
| Buy per dus, paid at once, new supplier in the form | Type "2 dus at Rp110.000" as on the invoice; it is stocked as 80 pcs and paid from the drawer in the same step | ✅ `stock_in` records the stock; it never pays, paying stays with the owner |
| Stock count (**Hitung stok**) | The shelf and the system agree | 💡 Count drafts prepared by the agent |
| **Hitung stok** filled from a category, scan to find a line | Count the drinks shelf only; blank lines are skipped, a counted 0 is saved | 💡 Count drafts prepared by the agent |
| [Ingredients, recipes, production](#-star-feature-ingredients-recipes-and-production) | True cost per portion | ✅ POS tools `hpp_product_data`, `create_recipe` |
| **Stok bahan berkurang saat terjual** (ingredients leave stock when a menu sells) | Selling a fried rice takes one egg off the egg stock; the tile shows **Bisa dibuat 12** | ✅ A sale through `record_sale` draws the ingredients the same way |
| Cooked menu with no stock points to **Produksi** | A bread tile reads **Belum ada stok jadi**; the owner gets **Buka Produksi** | ✅ POS tool `hpp_product_data` |

### Seeing the business

| Feature | At your shop | With UMKMall |
|---|---|---|
| **Dasbor** with charts, best sellers, daily target | See today in one glance | ✅ POS tool `store_summary` |
| Sales, product, cashier, purchase reports, CSV and PDF | Send the month to a bookkeeper | ✅ POS tools `sales_report`, `product_report` |
| Profit and loss, sales against expenses | Is the shop really earning? | ✅ POS tools `profit_loss`, `product_margins` |
| Plain words in every report, CSV and PDF | "Uang masuk dari jualan", "Harga beli barang", "Paling laku" instead of accounting terms | ✅ The same figures through `sales_report` and `profit_loss` |
| One day's profit explained | On **Hari ini** the profit from selling comes first; a salary paid today no longer looks like a losing day | ✅ `profit_loss` gives both figures |
| **Dasbor**: yesterday in full, **Naik 5% dibanding Selasa lalu**, profit after store costs | Compare a Tuesday with last Tuesday, not with a quiet Sunday | ✅ POS tool `store_summary` |
| **Laporan penjualan** per cashier (**Semua kasir** chips) | See what the evening cashier sold | ✅ POS tool `sales_report` |
| **Omzet per asal pembeli** | See whether WhatsApp or TikTok actually sells | 💡 Feed UMKMall's marketing advice |
| **Hasil promosi**: before and during a voucher | "Did the year-end promo pay for its discount?" shown as sales up or down and discount given | ✅ POS tools `goal_outcome`, `voucher_report` |
| **Kesehatan usaha**: seven health measures with written limits, a dashboard card, CSV and a PDF for the bank | "Is my shop healthy?" in everyday words: Sehat, Perlu perhatian or Perlu diperbaiki for late kasbon (bank's 90-day rule), old stock, profit after shop costs, profit per Rp100, sales trend, recording days and cost prices, plus monthly charts, profit per product, stock and kasbon. The owner downloads **Rapor usaha**, a PDF/A report in SAK EMKM order with the figures attached as JSON and CSV, to take to a bank or cooperative. Never a credit score | ✅ POS tools `business_health` and `business_health_pdf` (the file goes to the owner, never to a lender by itself) |
| **Bandingkan tokoku** (opt-in, owner) | Where the shop sits among at least 10 other shops of the same kind in its kecamatan (else its city, else its province): sales growth over 3 months, profit from selling, average basket (own figure only), how fast stock sells and the QRIS share, plus the busy hours nearby. Ratios and positions only (rounded, so one shop joining or leaving is hard to spot), never another shop's rupiah or name; needs 3 months of sales; recomputed every night; **Berhenti ikut** deletes the shop's figures | 💡 Not an agent tool yet; never shared with brands, distributors or lenders |
| **Modal usaha** (owner) | Getting ready for a loan from a bank, BPR, koperasi or syariah lender: the documents to bring (ticked on the device), the bank-ready Rapor usaha PDF, and a calculator that turns a quoted flat or effective rate, or a murabahah margin or ijarah ujrah, into the total and the monthly instalment, next to last month's profit (a month at a loss is said plainly: the instalment would come from outside the shop's profit). Tokolio lends nothing, gives no score or limit, and shares nothing: no lender is connected yet, so the page only lists the rules a partner must accept | 💡 Not an agent tool; sending data to a lender needs a licensed partner and the owner's consent first |
| **Laporan produk** by category, **Tidak laku 30 hari** | Find the cooking oil that has sat for a month and the money stuck in it | ✅ POS tool `promo_candidates` leaves out empty stock and losses |
| **Tampilkan di Etalase** per product or in bulk | Choose what buyers may see online; cost and stock are never shown | 💡 The Etalase itself and its feed are not built yet |
| **Katalog online** and **Pesanan masuk** | The shop's own page of **Siap tampil** products (name, photo, price, **Habis**) that buyers open from WhatsApp, status or a printed QR. The buyer picks items and sends the order by WhatsApp with a 4-letter code; the till matches the code to the chat and presses **Kode cocok** to put it in the cart. No online payment, no cost or stock counts shown, orders kept 24 hours | 💡 Not an agent tool; the WhatsApp Business API is not used (wa.me links only) |
| Business alerts, promo candidates and profile for the assistant | The assistant can say "three things need attention today" | ✅ POS tools `business_alerts`, `promo_candidates`, `business_context` |
| New voucher by the assistant | "Make a 10% voucher for next week" | ✅ POS tool `create_voucher`, new vouchers only |
| Usage events (optional PostHog, no personal data) | No work for the shop | 💡 Measure adoption across UMKMall |

### Asisten POS: the assistant inside the POS

Asisten POS is a chat assistant built into the POS itself (menu **Asisten POS**). It is separate from UMKMall's agent
above: it runs inside pos-api, answers people at the shop, and pays for its model calls with the store's credits. It is
off until the server sets `AI_PROVIDER` (`anthropic`, or `router` for any OpenAI-compatible router such as OpenRouter).
[How to use it](#41-ask-the-assistant).

| Feature | At your shop | With UMKMall |
|---|---|---|
| **Asisten POS** chat | "Berapa untung minggu ini?" or "Produk apa yang hampir habis?" answered from the store's own figures: sales, products, profit and loss, stock, business alerts, **Kesehatan usaha**, kasbon and the open cashier. The answer streams in, **Hentikan** stops it, **Salin** copies it, and each person's history stays on their own device | 💡 Same figures UMKMall's agent reads over MCP; the assistant only sees what the asker's role may see |
| Credits (**kuota**) | Each store gets 100 free credits every month (they do not carry over), then paid ones. One credit covers USD 0.003 of model or connector cost. Every call is charged on its own: each model call of an answer (routing, the answer, each consult) at what that model really used, and each connector call at a fixed price once the service answered. A call that fails costs nothing. The credit line is always on screen and warns when few are left | 💡 One credit balance for UMKMall's AI tools |
| **Beli kuota** with QRIS | The owner buys Rp10.000 = 100, Rp25.000 = 300 or Rp50.000 = 700 credits. Paid credits last 12 months, the oldest are spent first after the free ones. The receipt shows the total only (no PPN). Buying with real money stays off outside development until the legal review allows it | ✅ Paid to UMKMall's own Singapay account through payment-api, never the store's |
| **Mencatat** switch (**Pengaturan** → **Asisten POS**) | With the owner's switch on, the assistant prepares a record: an expense paid outside the drawer, a new product, a new voucher (at most 30% off) or a new customer by name. Nothing is saved until the asker presses **Simpan** on the card. It never cancels a receipt, refunds, changes a price or an existing product, takes drawer cash, or changes staff | 💡 Not shared with UMKMall's agent switches, which stay in **Asisten UMKMall** |
| Preset assistants: **Asisten Kasir**, **Asisten Stok**, **Asisten Keuangan**, **Asisten Promo** | Each knows its own job and reads only its own reports: Kasir looks up prices, stock, the open cashier and kasbon, fast and short. **Otomatis** picks the right one for each question at no cost, and every answer names who answered. One assistant can offer to hand the chat over to another (**Lanjutkan di Asisten Stok?**, with a summary that leaves out phone numbers and customer names) or ask another a read-only question. The owner turns each on in **Pengaturan** → **Asisten POS** (Kasir is on by default); Stok needs catalog access, Keuangan is the owner's, Promo needs voucher access | 💡 Same split for UMKMall's agent |
| Connectors (**Koneksi asisten**) | The owner connects Gmail, Google Sheets, Google Calendar, Instagram or Facebook through Composio. The assistant then prepares a Gmail draft, a sheet, a calendar event or a post as a card, sent only after **Simpan** (a post only by the owner, with **Terbitkan**). A WhatsApp card opens wa.me and never sends the supplier's number to the model. Canva and Google Drive can be connected but have no actions yet. **Putuskan** disconnects; built and tested against a stand-in, not yet against Composio with a real key | 💡 Not part of UMKMall's agent |
| **Log asisten** | Every message the assistant sent out (to whom, through which service, when) is listed for the owner, never the message itself | 💡 Not an agent tool |
| **Tombol bicara** and **Sudah bisa di Tokolio** | A microphone beside **Kirim** turns speech into text in the box with the browser's own speech recognition (Bahasa Indonesia); nothing is sent until **Kirim**, and Tokolio keeps no recording. The assistant knows what Tokolio already does (grosir prices, camera scan, selling without signal, untung rugi, expiring and unsold stock, kasbon reminders, the bank report) and says where; **Panduan** lists the same as cards | 💡 Not for UMKMall's agent |
| **Asisten otomatis** | A morning summary (1 credit), the day's alerts (1 credit) and a Monday promo idea (2 credits, as a voucher draft that needs **Simpan**), in the inbox at **Asisten POS** → **Kotak masuk**. Off until the owner turns it on; the owner sets the hour and a monthly credit cap (40 by default), and the last 30 credits stay for questions. Staff without report access see only stock and kasbon alerts | 💡 The same summary in the UMKMall app |
| **Usulan asisten** (menu, owner) | Rules, not AI, and free: when a product's buying price rises and its profit falls under the store's target (10% of the selling price by default, changed with **Ubah target** at the top of the page), the card proposes a new price rounded to Rp500, from now or from 05.00 tomorrow, with **Urungkan** for 15 minutes; regular customers who stopped coming (3 visits or more, gone 3 to 17 weeks) get a WhatsApp message the owner edits and opens one by one, with an optional Rp5.000 voucher (preparing the message again keeps the same voucher code); kasbon past due for 7 days or more gets a friendly reminder, at most once a week per person; and the **Daftar belanja** link when stock runs short. **Abaikan 14 hari** hides a card. Staff who only handle kasbon see the kasbon card alone; the win-back card also needs access to **Pelanggan**. Every price change, its Urungkan and a scheduled price applied at 05.00 are in **Log aktivitas**; a scheduled price is dropped if the price was changed by hand before 05.00. The till marks a changed price **Harga baru** for 24 hours | 💡 Not an agent tool yet |
| Privacy | Questions, and product, customer and staff names that appear in the assistant's tool answers, are sent to the AI provider; connected services go through Composio. Phone numbers and addresses are dropped first, and provider error text never reaches the screen. The POS keeps only Composio's account id, never a Google or Meta password or token | The AI provider and Composio must be named in the privacy policy before go-live |

### Mode restoran: warung makan, kafe and katering

For shops that cook to order. The owner turns it on in **Pengaturan** → **Mode restoran**, or when **Mulai** asks the
business type and the answer is a food business. Each part has its own switch. [How to use it](#42-a-warung-makan-mode-restoran).

| Feature | At your shop | With UMKMall |
|---|---|---|
| **Mode restoran** settings | One switch for the mode, one per part (**Pilihan menu**, **Catatan per item**, **Jenis pesanan**, **Paket**, **Tiket dapur**, **Nomor antrean**), one per order type and the starting type. Only the owner changes them; an admin sees them read-only | 💡 Not an agent tool |
| **Mulai** asks the business type first | A new kedai kopi is offered the mode in one tap (**Lanjut** or **Nanti saja**) | 💡 Use UMKMall's business profile |
| **Siapkan toko makan minum** card on the **Dasbor** | Five setup steps, shown while the mode is on, gone when all are done | 💡 Not an agent tool |
| **Pilihan menu**: Level pedas, topping, gula | A group such as *Level pedas* is made once and used on many menu items: **Wajib dipilih**, a limit, an extra price per choice and a **Habis** switch. Up to 10 choices a group and 5 groups a menu item | 💡 Not an agent tool yet |
| Choice sheet at the till | Tapping *Mie Ayam* opens its choices on the cashier and helper tills; a required group must be filled, a sold-out choice cannot be picked, the button shows the price with the choices. The cart line shows them with **Ubah pilihan**, and works without signal | 💡 Not an agent tool |
| **Catatan per item** | "Tanpa bawang" on one line, up to 100 characters, printed on the receipt | 💡 Not an agent tool |
| A choice that uses an ingredient | *Susu oat* takes 30 ml of oat milk off stock when sold, and its cost lands on the line | ✅ Costs reach the agent through `hpp_product_data` |
| Built in pos-api, screens still to come | **Jenis pesanan** (Makan di sini with a table number, Bungkus, Ojol for GoFood, GrabFood and ShopeeFood with one ojol price per product, paid through the app and never counted as drawer cash), a daily queue number **A-001**, revenue per order type, **Paket** (fixed items plus choice slots at one price, stock taken from its contents), **Tiket dapur** per kitchen station (up to 10 stations, no prices, **BATAL** after a void) | 💡 Order-type revenue for UMKMall's advice |

### Safety and every screen

- Per-store data isolation, PIN lockout, no double sale on retry, append-only money records.
- Every list and report is split into pages ("Menampilkan 1 sampai 25 dari 150 produk"), so a big store stays quick on a
  small phone. Report totals still count every row, and **Cetak** prints the whole report.
- Supplier, recipe and category pickers search as you type.
- One typing slip cannot wreck the drawer: a drawer amount above Rp100.000.000 is refused.
- A payment method that already has transactions keeps its kind, so past cash figures cannot be rewritten; changing or
  deleting a method is written to **Log aktivitas**.
- A cashier's **Keluar** ends the cashier session at once, and a cashier PIN sign-in ends the owner's session on that phone.
- Store erasure when the UMKMall account is erased.
- Desktop and phone layouts; every action ends in a success message or a clear error dialog.
- Every waiting, empty, error, no-signal, no-permission and maintenance state has its own small drawing and plain words.
  A page that loads for more than 8 seconds says **Masih memuat** and that the data is safe; a server under repair is
  retried every 30 seconds by itself. Motion stops for people who turn off animation on their device.

<p><img src="docs/screenshots/clean/14-kartu-produk-hp.png" alt="Products as phone cards" width="24%" /> <img src="docs/screenshots/clean/14-kartu-piutang-hp.png" alt="Kasbon as phone cards" width="24%" /> <img src="docs/screenshots/clean/14-kartu-pelanggan-hp.png" alt="Customers as phone cards" width="24%" /></p>
<img src="docs/screenshots/clean/14-kartu-riwayat-shift-desktop.png" alt="Cashier history as a desktop table" width="80%" />

<img src="docs/screenshots/v4/daftar-produk-halaman.png" alt="Product list footer: 25 per page of 150 products" width="80%" />

## 🚀 Installation

### Requirements

| Tool | Version | Check with |
|---|---|---|
| [Node.js](https://nodejs.org) (includes npm) | 22 or newer | `node -v` |
| [Docker](https://docs.docker.com/get-docker/) with Compose | recent, and running | `docker compose version` |
| Git | any | `git --version` |

Free ports needed: **3000**, **3001**, **3101** and **5544**. Commands below are for macOS or Linux shells (on Windows,
use WSL).

### Step 1: get the code

```bash
git clone https://github.com/jamalbaharun-umk/umkmall-pos.git
cd umkmall-pos
npm install
```

### Step 2: start the database

```bash
npm run db:up
```

### Step 3: prepare roles and a demo owner (once)

```bash
docker compose exec -T postgres psql -U pos -d pos < ops/local-public-users.sql
docker compose exec -T postgres psql -U pos -d pos < ops/pos-role.sql
docker compose exec -T postgres psql -U pos -d pos -c "create database payment"
docker compose exec -T postgres psql -U pos -d payment < ops/payment-role.sql
docker compose exec -T postgres psql -U pos -d pos -c "alter role pos_app password 'local-pos'" -c "alter role payment_app password 'local-pay'"
docker compose exec -T postgres psql -U pos -d pos -tAc "insert into public.users default values returning id"
```

**Copy the id printed by the last command.** It is your demo owner. These passwords and keys are for local use only.

### Step 4: build and create the tables

```bash
npm run build -w pos-api -w payment-api
```

```bash
DATABASE_URL=postgres://payment_app:local-pay@localhost:5544/payment npm run db:migrate -w payment-api
DATABASE_URL=postgres://pos_app:local-pos@localhost:5544/pos npm run db:migrate -w pos-api
```

### Step 5: start the three services, each in its own terminal

Terminal 1, payments (with the test gateway):

```bash
NODE_ENV=development PAYMENT_ADAPTERS=fake DATABASE_URL=postgres://payment_app:local-pay@localhost:5544/payment PAYMENT_SERVICE_KEY=local-payment-service-key npm run start -w payment-api
```

Terminal 2, the POS API:

```bash
NODE_ENV=development DATABASE_URL=postgres://pos_app:local-pos@localhost:5544/pos POS_SESSION_SECRET=local-session-secret-at-least-32-characters POS_SERVICE_KEY=local-pos-service-key UMKMALL_WEB_URL=http://127.0.0.1:9099 PAYMENT_API_URL=http://localhost:3001 PAYMENT_SERVICE_KEY=local-payment-service-key npm run start -w pos-api
```

Terminal 3, the web app (replace `<user id>` with the id from step 3):

```bash
NODE_ENV=development POS_API_URL=http://localhost:3000 POS_DEV_USER_ID=<user id> npm run dev -w pos-web
```

### Step 6: open the shop

Go to **http://localhost:3101** and press **Masuk (pengembangan)**. Your store starts empty; follow
[the story below](#-how-to-use-a-day-at-toko-sari-makmur) to fill it. The WhatsApp sign-in and UMKMall agent need extra settings
(`UMKMALL_API_URL`, `POS_AGENT_SERVICE_KEY`); all of them are listed in [.env.example](.env.example).

**Asisten POS** stays off until pos-api gets a provider. Add to terminal 2 either
`AI_PROVIDER=anthropic ANTHROPIC_API_KEY=<key>`, or `AI_PROVIDER=router AI_ROUTER_TOKEN=<token>` with the router's model
names and prices (`AI_ROUTER_MODEL_CHAT`, `AI_ROUTER_MODEL_LIGHT`, `AI_ROUTER_PRICE_CHAT`, `AI_ROUTER_PRICE_LIGHT`).
Switching provider is one variable and a restart. Locally, credits can be bought with the test gateway
(`AI_CREDIT_PAYMENT_METHOD=fake_qris`).

**The marketing site** (tokolio.com) needs no API: `npm run dev -w tokolio-web` serves it at http://localhost:3201.

### Before going live

Set these in every deployed environment, not only locally (names and defaults in [.env.example](.env.example)):

- `NODE_ENV=production` on pos-api and pos-web. It turns off the dev sign-in and the test payment methods ("... uji coba").
- `POS_HELP_WHATSAPP` on pos-web: the help number (08... or 62...). Pembayaran Online shows it as a WhatsApp button and as
  text, so an owner whose application was refused has someone to contact.
- `POS_HELP_URL` on pos-web: an https help page, used only when `POS_HELP_WHATSAPP` is unset. With neither set, the help
  button opens UMKMall's home page, which helps nobody.
- Asisten POS: the privacy policy and consent must say that questions, and the product, customer and staff names in the
  assistant's answers, go to the AI provider before `AI_PROVIDER` is turned on, and name Composio before
  `COMPOSIO_API_KEY` is set (its Gmail sign-in should ask for drafts only). Buying credits stays off until
  `AI_CREDIT_PURCHASES_ENABLED` is set after the legal review, and needs `PAYMENT_API_URL`; `fake_qris` refuses to start
  outside development.
- tokolio-web: build with `PUBLIC_APP_URL` (where **Coba gratis** leads) and `PUBLIC_HELP_WHATSAPP`. The site goes live
  only after the app is deployed at that address.

### Next time

Run `npm run db:up`, then step 5. After pulling new code, repeat `npm install` and step 4 first. Stop the services with
`Ctrl+C` and the database with `docker compose stop`.

<details>
<summary><b>Maintainer shortcut scripts (not in the repository)</b></summary>

The maintainer's machine has helper scripts in `.local-qa/`. The folder is deliberately not committed, so a fresh clone
does not have it.

| Command | What it does |
|---|---|
| `.local-qa/start.sh` | Starts Postgres, builds and migrates both APIs, runs all services |
| `.local-qa/seed.sh` | Fills a demo store |
| `.local-qa/stop.sh` | Stops everything and keeps the data |
| `.local-qa/reset.sh` | **Deletes all QA data** and seeds again |
| `.local-qa/fakepg.sh` | Plays the payment gateway: pay, fail, expire, refund, approve the store's account |

`.local-qa/PANDUAN.md` is the Indonesian guide. Its demo logins: **Masuk (pengembangan)** for the owner, PIN `111111`
for the admin, `222222` for the cashier.

</details>

### Troubleshooting

| Problem | Fix |
|---|---|
| `db:up` fails | Make sure Docker is running and port 5544 is free |
| `password authentication failed` | `npm test` resets the role passwords. Run the `alter role` line from step 3 again |
| `create database` says it already exists | You did step 3 before; skip that line |
| Thrown back to the sign-in page | The development sign-in lasts 15 minutes; press **Masuk (pengembangan)** again |
| Cashier cannot use a PIN | [Pair the device](#3-pair-a-cashier-device) first |
| Online methods missing at the cashier | [Turn on online payments](#23-turn-on-online-payments), then add the payment method |
| Reloading the cashier with no signal shows an error, or the offline copy never appears | The offline copy of the cashier is installed only by a production build: run `npm run build -w pos-web` and `npm start -w pos-web`, not `npm run dev` (the dev server never registers the service worker). Open `/kasir` once with signal first, then cut the network and reload |

---

## 📖 How to use: a day at Toko Sari Makmur

*An illustrative story with a demo shop. The people are made up; the screens and numbers come from the real app.*

Meet the team: **Bu Ani**, the owner. **Sari**, who helps run the shop. **Budi**, at the counter. And **Ibu Rina**, the
neighbour who loves to say *"kasbon dulu ya"*.

| Chapter | Features |
|---|---|
| [🌅 Chapter 1 · Moving in](#-chapter-1--moving-in) | [Sign in as the owner](#1-sign-in-as-the-owner) · [Set up your store](#2-set-up-your-store) · [Pair a cashier device](#3-pair-a-cashier-device) · [Add staff](#4-add-staff) · [Roles and permissions](#5-roles-and-permissions) |
| [📦 Chapter 2 · Filling the shelves](#-chapter-2--filling-the-shelves) | [Products and categories](#6-products-and-categories) · [Suppliers and purchases](#7-suppliers-and-purchases) · [Payment methods](#8-payment-methods) · [Vouchers and customers](#9-vouchers-and-customers) |
| [🛒 Chapter 3 · The shop is open](#-chapter-3--the-shop-is-open) | [Sign in as a cashier](#10-sign-in-as-a-cashier) · [Open the cashier](#11-open-the-cashier) · [Make a sale](#12-make-a-sale) · [Dynamic QRIS and virtual account](#13-dynamic-qris-and-virtual-account) · [Vouchers, customers and kasbon](#14-vouchers-customers-and-kasbon) · [Sales history, void and refund](#15-sales-history-void-and-refund) · [Cash in and out of the drawer](#16-cash-in-and-out-of-the-drawer) |
| [🌙 Chapter 4 · Closing time](#-chapter-4--closing-time) | [Close the cashier](#17-close-the-cashier) · [Stock count](#18-stock-count) · [Expenses](#19-expenses) · [Dasbor and reports](#20-dasbor-and-reports) · [Kesehatan usaha and the Rapor usaha](#20a-kesehatan-usaha-and-the-rapor-usaha-for-the-bank) |
| [📆 Chapter 5 · The weeks after](#-chapter-5--the-weeks-after) | [Collect kasbon (receivables)](#21-collect-kasbon-receivables) · [Store cash and collector deposits](#22-store-cash-and-collector-deposits) · [Turn on online payments](#23-turn-on-online-payments) |
| [🧰 Chapter 6 · More helpers](#-chapter-6--more-helpers) | [Start from a template or CSV](#24-start-from-a-template-hpp-or-csv) · [Selling alone](#25-selling-alone-helper-and-tutup-hari) · [Faster selling](#26-faster-selling) · [Money follow-up](#27-money-follow-up) · [Watch the business](#28-watch-the-business) · [Sizes and colours](#29-sizes-and-colours) · [A busy counter](#30-a-busy-counter) · [Credit limits and cash mistakes](#31-credit-limits-and-cash-mistakes) · [Buying per dus, paid at once](#32-buying-per-dus-paid-at-once) · [Owner PIN and the assistant](#33-owner-pin-and-the-assistant) · [A first day without fuss](#34-a-first-day-without-fuss) · [A smoother till](#35-a-smoother-till) · [Stock that leaves without a sale](#36-stock-that-leaves-without-a-sale) · [Expenses from the market](#37-expenses-from-the-market) · [Closing the drawer and chasing kasbon](#38-closing-the-drawer-and-chasing-kasbon) · [Reports in plain words](#39-reports-in-plain-words) · [Find buyers and move slow stock](#40-find-buyers-and-move-slow-stock) · [Ask the assistant](#41-ask-the-assistant) · [A warung makan: Mode restoran](#42-a-warung-makan-mode-restoran) |

Recipes and production have [their own section](#-star-feature-ingredients-recipes-and-production). Screenshots come from a made-up demo store, Toko Sari Makmur; a few were taken on a second demo day, so not every number matches from chapter to chapter.

## 🌅 Chapter 1 · Moving in

Before the first customer, the shop owner teaches the system who they are.

### 1. Sign in as the owner

> Bu Ani owns *Toko Sari Makmur*. She does not want another password to forget, so she walks in with the UMKMall account she already has.

1. Open the POS address.
2. Type the WhatsApp number of your UMKMall account (**Nomor WhatsApp**), press **Kirim kode** and enter the code you
   receive. UMKMall checks the code; the POS keeps its own short session.
3. You land on the **Dasbor**.

On a local machine, use **Masuk (pengembangan)** instead.

<img src="docs/screenshots/01-masuk.png" alt="Sign-in page" width="48%" /> <img src="docs/screenshots/02-dashboard.png" alt="Dasbor" width="48%" />

### 2. Set up your store

> She gives the shop its name and address, puts her QRIS sticker into the system, and creates the secret PIN that only an admin may use to cancel a receipt.

1. Open **Pengaturan**.
2. In **Profil toko**, fill **Nama toko**, **Jenis usaha**, **Alamat toko** and, if you like, **Logo toko**. Press **Simpan**.
3. In **Pembayaran**, upload your static QRIS image (**Kode QRIS**) and press **Simpan QRIS**. Cashiers show it when
   the customer pays by e-wallet.
4. In **Aplikasi**, set the default tax (**Pajak bawaan**) and **Zona waktu laporan**. Tax is calculated after discounts.
5. Open **Keamanan** and create your own 6-digit **PIN admin**, then press **Simpan PIN**. It approves voids and
   refunds. Every admin has a personal PIN; five wrong entries lock it for five minutes.

<img src="docs/screenshots/03-pengaturan.png" alt="Store profile" width="48%" /> <img src="docs/screenshots/04-keamanan.png" alt="Admin PIN" width="48%" />

### 3. Pair a cashier device

> Her nephew Budi will sell from a phone. Bu Ani does not hand him her password. She lets that one phone in with a six-digit code.

Cashiers can use their PIN only on a device the owner has paired.

1. On the **cashier's phone or tablet**, open `/kasir/masuk`. It shows a 6-digit code, valid for 10 minutes and usable once.
2. On the **owner's** screen, open **Perangkat** and press **Pasang perangkat kasir**.
3. Type the code, give the device a name (**Nama perangkat**), and press **Pasang**.
4. The phone moves on by itself. Pair only a code you asked for yourself.

A computer with no cashier phone can become the till: on the same screen open **Lainnya** and use **Pakai komputer ini
sebagai kasir**.

To remove a lost device press **Cabut**; to sign a cashier out press **Keluarkan**.

<p><img src="docs/screenshots/05-hp-kode-pasang.png" alt="Pairing code on the phone" width="22%" /> <img src="docs/screenshots/06-hubungkan-perangkat.png" alt="Owner enters the code" width="52%" /> </p>
<img src="docs/screenshots/07-perangkat-terhubung.png" alt="Paired device list" width="66%" />

### 4. Add staff

> Sari helps run the shop and Budi guards the counter. Each gets their own PIN, so every receipt has a name on it.

1. Open **Staf** and press **Tambah staf**.
2. Fill **Nama**, **PIN** and **Konfirmasi PIN**, choose a **Peran**, and press **Simpan**.

Three roles exist from the start: **Pemilik** (everything), **Admin** (everything except managing staff, roles, devices
and online payments) and **Kasir** (selling only).

<img src="docs/screenshots/40-staf.png" alt="Staff list" width="66%" />

### 5. Roles and permissions

> Trust grows step by step. Bu Ani decides who may change prices, see profit or cancel a sale.

1. Open **Peran** and press **Tambah peran** (or **Ubah** on a role).
2. Name it, tick the permissions, and press **Simpan**.
3. Assign it to staff under **Staf**. The menu shows each person only what they may use.

<img src="docs/screenshots/39-peran.png" alt="Role permissions" width="66%" />

## 📦 Chapter 2 · Filling the shelves

No stock, no sales. The shelves come next.

### 6. Products and categories

> Sari types in iced tea, fried rice and cooking oil, with what each one costs and what it sells for. From now on the shop knows its margin on every cup.

1. Open **Kategori**, press **Tambah kategori** and save. A category in use cannot be deleted.
2. Open **Produk** and press **Tambah produk**.
3. Fill the name, category, unit (**Satuan**), cost (**Harga modal**) and selling price (**Harga jual**).
4. Optional: images, barcodes, SKU (blank is generated), opening stock, low-stock limit, other units such as a box
   (**Satuan lain**) and wholesale prices (**Harga grosir per PCS**).
5. Press **Simpan**, or **Simpan & buat lagi** to add the next one.

The product list has **Menipis** (running low) and **Habis** (out of stock) filters. Open a product to see its stock
movements.

<img src="docs/screenshots/32-produk.png" alt="Product list" width="48%" /> <img src="docs/screenshots/31-produk-baru.png" alt="New product" width="48%" />

<img src="docs/screenshots/33-kategori.png" alt="Categories" width="48%" />

### 7. Suppliers and purchases

> The cooking oil is nearly gone. 24 bottles arrive from CV Sumber Pangan, and approving the purchase puts them on the shelf in the system too.

1. Open **Pemasok**, press **Pemasok baru** and save the supplier.
2. Open **Pembelian**, press **Pembelian baru**, choose the supplier, add products with quantity (**Jumlah**) and buying
   price (**Harga beli**).
3. Goods still on the way: press **Simpan, barang belum datang**. It can still be edited or deleted. Goods already
   here: **Lanjut ke pembayaran** saves, stocks and pays in one go ([chapter 32](#32-buying-per-dus-paid-at-once)).
4. When a waiting purchase arrives, open it and press **Barang datang, tambah stok**.
5. Not sure what to buy? Open **Daftar belanja**. It lists the products that are out, under their reorder point, or
   will run out within the days you pick (3, 7 or 14), grouped by the supplier you last bought them from, in the unit you
   bought them in. Change a count with − and +, then press **Kirim lewat WhatsApp**: the order is saved as a draft in
   Pembelian first, then **Buka WhatsApp** opens a chat with the supplier with the message ready. **Simpan ke Pembelian**
   saves the draft without a message. Change a count after saving and the button becomes **Perbarui draf**: the same
   draft is updated, never a second one. A supplier that already has a draft from the last 14 days shows it with
   **Lihat draf**, also after a reload. A supplier without a WhatsApp number shows **Tambah nomor WhatsApp**; products
   with no supplier yet show the suggested count to type into **Buat pembelian**.

<img src="docs/screenshots/26-pemasok.png" alt="Suppliers" width="48%" /> <img src="docs/screenshots/27-pembelian-baru.png" alt="New purchase" width="48%" />

<img src="docs/screenshots/28-pembelian-draf.png" alt="Approve a purchase" width="48%" /> <img src="docs/screenshots/51-pembelian.png" alt="Purchase list" width="48%" />

### 8. Payment methods

> Customers pay in different ways. Cash, debit, the QRIS sticker, or *"write it down first, Bu"*.

Open **Metode pembayaran** and press **Tambah metode pembayaran**. Choose the type: cash, debit, **Kasbon (kredit)** or
**QRIS toko (statis)**. Online methods are not added here: they appear by themselves when you switch them on in
[Pembayaran Online](#23-turn-on-online-payments).

<img src="docs/screenshots/23-metode-pembayaran.png" alt="Payment methods" width="48%" /> <img src="docs/screenshots/20-metode-online.png" alt="Online method" width="48%" />

### 9. Vouchers and customers

> Ibu Rina next door buys every week. Sari saves her name and prepares a 10% voucher, `DISKON10`.

- **Voucher** → **Tambah voucher**: name, code, type (percent or rupiah), value, optional minimum purchase, quota
  (**Kuota**) and the valid dates.
- **Pelanggan** → **Tambah pelanggan**: name and code, with optional phone and address.

<img src="docs/screenshots/35-voucher.png" alt="New voucher" width="48%" /> <img src="docs/screenshots/36-pelanggan.png" alt="New customer" width="48%" />

## 🛒 Chapter 3 · The shop is open

07.00. The shutters go up.

### 10. Sign in as a cashier

> Budi picks up the shop phone, taps his name and types his PIN.

1. On the paired device, open `/kasir/masuk`.
2. Tap your name under **Siapa yang berjaga?**
3. Type your PIN and press **Masuk**.

Five wrong PINs lock sign-in briefly, and the wait grows with each further mistake (up to 15 minutes). A cashier
session lasts 12 hours.

<p><img src="docs/screenshots/08-hp-pilih-kasir.png" alt="Choose cashier" width="24%" /> <img src="docs/screenshots/09-hp-pin.png" alt="Enter PIN" width="24%" /></p>

### 11. Open the cashier

> He counts Rp200.000 in the drawer and writes it down. Tonight that number protects him: nobody can say the money was short from the start.

Selling needs an open cashier session.

**Owner alone (no staff):** the owner of a store with no active staff member does not have to open the cashier. The
first cash action of the day (a sale, a cash kasbon instalment, an expense or a void from the drawer, any drawer cash
movement) opens it with the cash counted at the last close (Rp0 before the first close). Money the owner takes home is
recorded as **Diambil pemilik**, and the activity log marks the session as opened automatically. Once the store has an
active staff member, everyone opens by hand.

1. Open **Kasir**.
2. Count the money in the drawer and type it in **Uang di laci sekarang** (0 if empty).
3. Press **Buka kasir**.

<img src="docs/screenshots/10-hp-buka-shift.png" alt="Open the cashier" width="24%" />

### 12. Make a sale

> First customer: two iced teas and a plate of fried rice, Rp28.000. A few taps, **Uang pas**, done.

1. Find products by name or SKU (**Cari nama atau SKU…**), by category tab, or by scanning. The till shows 100 at a
   time; **Muat lagi** brings the next ones.
2. Press **+** to add an item. Change the quantity in the order list, or remove it with the bin button.
3. Optional: **Pilih pelanggan**, **Tambah catatan**, **Diskon** and **Pakai voucher**.
4. Press **Lanjut ke pembayaran** and choose the method.
5. For cash, type **Uang diterima**, use a quick amount, or leave it empty and press **Bayar uang pas**. Cash totals are rounded up to the
   next Rp100 (**Pembulatan**).
6. Press **Bayar**. The change (**Kembalian**) is shown.
7. Press **Cetak struk** to open the receipt, print it, then **Transaksi baru**.

For **Debit** or static **QRIS Toko**, check the money has arrived on your terminal or bank app before you confirm:
the POS records the payment but cannot check it for you.

<p>
<img src="docs/screenshots/11-hp-kasir.png" alt="Cashier on a phone" width="24%" />
<img src="docs/screenshots/12-hp-pesanan.png" alt="Order list" width="24%" />
<img src="docs/screenshots/14-hp-uang-pas.png" alt="Cash payment" width="24%" />
<img src="docs/screenshots/15-hp-berhasil.png" alt="Payment succeeded" width="24%" />
</p>
<img src="docs/screenshots/16-hp-struk.png" alt="Receipt" width="24%" />

On a desktop the order and payment sit beside the product grid:

<img src="docs/screenshots/54-pembayaran-desktop.png" alt="Desktop payment" width="66%" />

<p><img src="docs/screenshots/v4/kasir-muat-lagi.png" alt="Till showing 100 of 138 products with Muat lagi" width="64%" /> <img src="docs/screenshots/v4/kasir-muat-lagi-hp.png" alt="Muat lagi on a phone" width="28%" /></p>

### 13. Dynamic QRIS and virtual account

> Two office workers want coffee and chicken noodles and have no cash. The phone shows a QR for exactly Rp60.000 and tells Budi when the money is in, with no screenshot to squint at.

Available once [online payments](#23-turn-on-online-payments) are active. **Today no real money can be taken:** the
screens below use the local practice gateway. The Singapay adapter offers dynamic QRIS and virtual accounts at twelve banks.

1. Add the items, press **Lanjut ke pembayaran**, choose the online method and press **Tampilkan kode QR**
   (a virtual account shows a number instead).
2. The customer scans and pays. The status is checked every 3 seconds. Keep the screen open.
3. When paid you see **Pembayaran dicatat**. Press **Transaksi baru** or **Cetak struk**.

While waiting you can press **Cek status pembayaran**, **Ganti ke tunai** (switch to cash) or **Batalkan pembayaran**.
Stock and voucher are held until the sale is paid or cancelled. Waiting sales are listed under **Menunggu** at the top
of the cashier screen.

<p><img src="docs/screenshots/21-hp-qris-menunggu.png" alt="Waiting for payment" width="28%" /> <img src="docs/screenshots/22-hp-qris-lunas.png" alt="Paid" width="28%" /></p>

### 14. Vouchers, customers and kasbon

> Ibu Rina needs a 5 kg sack of rice. The voucher makes it Rp67.500 and today she takes it on kasbon. The till shows
> that her total debt becomes Rp115.000 before anyone presses save, so nothing surprises anybody.

1. Press **Pilih pelanggan** and pick the customer.
2. Press **Pakai voucher**, type the code and press **Pakai**.
3. For store credit, choose the **Kasbon** method (a customer is required). Type **Bayar di muka**, which may be empty,
   and press **Simpan kasbon**. The rest is due in 14 days unless you change it.

<p><img src="docs/screenshots/25-hp-kasbon.png" alt="Kasbon with voucher and total debt" width="28%" /></p>

### 14a. Katalog online and Pesanan masuk

> Bu Sari's regulars ask on WhatsApp "ada gula?" all day. She wants them to pick from a list instead.

- **Pengaturan, Katalog online** (owner only): type the shop's WhatsApp number, press **Buka katalog**, choose
  **Bisa diantar** and **Tampilkan tanda Habis**. The page shows products marked **Siap tampil** (Produk, Tampilkan di
  Etalase). **Bagikan ke WhatsApp**, **Salin alamat** or **Unduh kode QR untuk ditempel** for the counter.
- The buyer opens the address on a phone, taps **+**, presses **Lihat pesanan**, chooses **Ambil di toko** or
  **Diantar**, types a name and presses **Kirim lewat WhatsApp**. WhatsApp opens with a message that starts with the
  order code (for example **H5GW**); the order is confirmed only when the shop replies.
- At the till, **Pesanan masuk (N)** appears under the cart, and the **Dasbor** shows **N pesanan katalog belum dicek**.
  Check the code in the chat on the phone that holds the shop's WhatsApp, then press **Kode cocok, masukkan ke
  keranjang**: the order becomes the cart (or a held cart, when another customer is being served). Prices and stock are
  today's when **Bayar** is pressed; a price that changed since the order is named on the card. **Tolak** asks for a
  reason, and **Tolak semua (N)** rejects every waiting order at once when strangers fill the list. Orders without a
  chat disappear after 24 hours, and both answers are in **Log aktivitas**.
- What becomes public: the shop's name, address and WhatsApp number (the settings page says so). A closed catalogue
  names nothing. One network may send 5 orders an hour, a shop takes 60 an hour and at most 100 waiting.

### 15. Sales history, void and refund

> Wrong item typed? It happens. The receipt is cancelled openly, with a reason and an admin's PIN, instead of quietly disappearing.

1. Open **Riwayat penjualan**. It shows the last 30 days; pick **Hari ini**, **Kemarin** or your own dates (or search a
   receipt number or customer across all time), then open a sale.
2. Press **Cetak struk** to reprint it.
3. To cancel a cash, debit, QRIS Toko or kasbon sale, press **Batalkan transaksi**. Choose a reason (**Alasan**), the
   approving admin (**Admin yang menyetujui**) and let that admin type their **PIN admin**. A void is always for the
   whole receipt: stock and voucher return, and the receipt stays with a VOID mark. Cash goes back out of your open
   drawer, so open the cashier first.
4. A paid online sale is **refunded** instead (**Refund struk**), in full and once. The money returns when the gateway
   confirms; if it fails, the owner can retry or mark it **Dikembalikan manual** after returning the money by hand.

<img src="docs/screenshots/v4/riwayat-30-hari.png" alt="Sales history on the last 30 days" width="80%" />

<p><img src="docs/screenshots/17-hp-detail-penjualan.png" alt="Sale detail" width="28%" /> <img src="docs/screenshots/18-hp-batalkan.png" alt="Void with admin PIN" width="28%" /></p>

### 16. Cash in and out of the drawer

> The change runs low, so Rp50.000 goes into the drawer. It is written down, so tonight's count still makes sense.

1. Open **Kas laci**.
2. Press **+ Tambah uang** or **− Ambil uang**, type the amount, choose what it is for, and save.

Buying something for the shop from the drawer? Record it under [Expenses](#19-expenses) with the drawer as the source;
the drawer is reduced there.

<p><img src="docs/screenshots/41-hp-kas-masuk.png" alt="Add drawer money" width="24%" /> <img src="docs/screenshots/42-hp-kas-laci.png" alt="Drawer ledger" width="24%" /></p>

## 🌙 Chapter 4 · Closing time

The last customer leaves. Now the question every owner asks: *where did the money go?*

### 17. Close the cashier

> Budi counts Rp280.000. The system expected Rp278.000 and says so: Rp2.000 over. The next evening Dewi is Rp20.000
> short, and the screen asks her why before it closes.

1. On the cashier screen press **Tutup kasir**.
2. Count the drawer and type it in **Uang yang dihitung**. The expected amount and the difference appear after you type.
3. If the count differs, pick **Kenapa uangnya tidak pas?** Then press **Tutup kasir** and confirm. A closed session
   cannot be reopened. Sales waiting for payment or not yet sent must be settled first.
4. Past sessions are under **Riwayat kasir**; press **Lihat** for the details.

<p><img src="docs/screenshots/43-hp-tutup-shift.png" alt="Closing with a shortfall asks for a reason" width="24%" /> <img src="docs/screenshots/44-hp-shift-ditutup.png" alt="Cashier closed" width="24%" /></p>
<img src="docs/screenshots/52-detail-shift.png" alt="Cashier session detail" width="66%" />

### 18. Stock count

> Sari finds one broken packet of crackers. The system said 5, the shelf says 4, and the reason is written beside it.

1. Open **Hitung stok** and press **Hitung stok baru**.
2. Pick each product, type the counted quantity (**Jumlah dihitung**) and the reason (**Alasan**).
3. Press **Simpan hasil hitung** and check the differences (**Selisih**).
4. Press **Setujui dan ubah stok**. The system stock is set to what you counted.

<img src="docs/screenshots/29-stok-opname.png" alt="Stock count form" width="48%" /> <img src="docs/screenshots/30-stok-opname-draf.png" alt="Stock count draft" width="48%" />

### 19. Expenses

> The electricity bill took Rp50.000. Sari records it, because a shop that forgets its costs thinks it is richer than it is.

1. Open **Pengeluaran** and press **+ Catat pengeluaran**.
2. Type the amount, choose what it was for, and the source: **Laci kasir** (reduces the drawer) or **Di luar laci**.
3. Press **Simpan**. A mistake can be edited, or cancelled with **Batalkan pengeluaran**.

<img src="docs/screenshots/34-pengeluaran.png" alt="Record an expense" width="48%" />

### 20. Dasbor and reports

> Bu Ani opens the report: Rp254.500 came in from sales, Rp109.937 of it is profit from selling, and after the
> Rp50.000 electricity bill Rp59.937 is left.

- **Dasbor:** revenue, transactions and gross profit for **Hari ini**, **Minggu ini**, **Bulan ini** or **Tahun ini**.
- **Laporan:** sales, products, cashiers, purchases. Pick the dates, press **Tampilkan**, then **Cetak** or
  **Unduh CSV**.
- **Untung rugi:** sales without tax, minus cost of goods and expenses.

<img src="docs/screenshots/47-laporan.png" alt="Reports" width="48%" /> <img src="docs/screenshots/48-laporan-penjualan.png" alt="Sales report" width="48%" />

<img src="docs/screenshots/49-untung-rugi.png" alt="Profit and loss" width="48%" /> <img src="docs/screenshots/46-riwayat-penjualan.png" alt="Sales history" width="48%" />

### 20a. Kesehatan usaha and the Rapor usaha for the bank

> Bu Ani wants a KUR loan. The Dasbor card says **Perlu perhatian**: one kasbon is more than 90 days late. She
> collects it, then opens **Kesehatan usaha** and downloads **Rapor usaha** for the bank.

- **Dasbor card:** the store's overall health and the one measure that needs work first, in one sentence.
- **Laporan, Kesehatan usaha:** seven measures, each with its status, its figure and its written limit (the bank's
  90-day rule for kasbon, the POS's own rules for the rest), over the last 6 or 12 whole months or **Sejak mulai
  pakai**. Below them: monthly charts, profit per product, stock, kasbon, a position from the POS records (never
  called a balance sheet) and how complete the records are. Statuses always read the last 12 whole months.
- **Unduh CSV** (owner and admin): the same figures and the same words as the screen.
- **Unduh PDF untuk bank** (owner only): a PDF/A-3b report in Indonesian with English, laid out in SAK EMKM order,
  with `rapor-usaha.json` and `laba-rugi.csv` attached so a lender's system can read the figures without retyping,
  and a document number. When the server has a seal key (`POS_PDF_SEAL_P12`), the file is sealed: a change after it
  was made breaks the seal. It is marked "Tidak diaudit" on every page and is never a credit score.
- **Hari tutup mingguan** (Pengaturan, owner only): a shop closed every Sunday is not counted as a day with no sales.
- **With UMKMall:** the assistant reads the same report through `business_health` ("what should I fix first?") and,
  when the owner asks, makes the PDF through `business_health_pdf` and hands the file to the owner.

<img src="docs/screenshots/v4/kesehatan-usaha.png" alt="Kesehatan usaha with Unduh CSV and Unduh PDF untuk bank" width="70%" /> <img src="docs/screenshots/v4/kesehatan-usaha-hp.png" alt="Kesehatan usaha on a phone" width="22%" />

### 20b. Bandingkan tokoku

> Bu Ani wonders whether her 11% profit is normal for a warung in Tembalang.

- **Laporan, Bandingkan tokoku**: the owner reads what is shared and what never is, picks the province, types the
  city and kecamatan, and presses **Bandingkan tokoku**. Staff with report access can read the results; only the owner
  joins or leaves.
- The first results come the next morning, once the shop has 3 months of sales and at least 10 other shops of the same kind
  compare in the kecamatan (else the city, else the province). Each measure is a sentence ("Dari 22 toko lain, sekitar
  15 untungnya lebih besar"), a dot on a bar and the shop's own figure, with a link to **Usulan asisten** or **Daftar
  belanja** where it helps.
- **Berhenti ikut** removes the shop from the comparison and deletes its figures at once.

### 20c. Modal usaha

> Pak Darto wants Rp10.000.000 to stock up before Lebaran and has two brochures with different rates.

- **Laporan, Modal usaha** (owner only): tick the documents already in hand (NIB, KTP, account), and press
  **Unduh Rapor usaha (PDF)** for the last 12 whole months.
- In **Hitung cicilan**, choose Konvensional or Syariah, the amount and 6, 12, 18 or 24 months, then type the
  brochure's rate and say whether it is flat or effective (a flat rate also shows its effective equivalent), or type the
  margin or ujrah. The page shows the total, the monthly instalment and how much of last month's profit it takes. It is
  the owner's own sum, not an offer.
- **Izin berbagi data** lists what a lender joining Tokolio must promise. No lender is connected yet, so nothing is
  sent anywhere.

## 📆 Chapter 5 · The weeks after

A shop is not one day. Money comes back, and new ways to be paid open up.

### 21. Collect kasbon (receivables)

> Ibu Rina comes to pay part of her balance. Sari finds it in seconds, with the due date beside it.

1. Open **Kasbon pelanggan**. You see what is still unpaid and when it is due.
2. Press **Bayar** on a row, or open it and press **Terima pembayaran**.
3. Enter the amount received and the method, and save. Paying in instalments is fine.

<img src="docs/screenshots/37-piutang.png" alt="Receivables" width="48%" /> <img src="docs/screenshots/38-bayar-piutang.png" alt="Receivable detail" width="48%" />

### 22. Store cash and collector deposits

> A helper who only collects debts picks up cash on the way home. The system remembers the money is in their hands until someone receives it.

Kasbon cash needs an open cashier session for anyone who can sell (holds the permission to create sales, as every owner and cashier
does): the app tells them to open the cashier instead of holding the cash, and the cash goes into that session's drawer. Only
collector-only staff, whose role does **not** include selling (for example a role with just receivables management),
take kasbon instalments without opening the cashier. That cash is held by that person (**Dipegang penagih**). Debit and wallet
instalments never need an open session.

1. Open **Kas toko** to see the store cash balance and who is holding money.
2. When the collector hands it over, another person presses **Terima setoran**, enters the amount and saves. Collectors
   cannot record their own deposit. If the app asks, open the cashier first so the money enters your drawer.
3. **Setoran penagih** lists past deposits: who handed over and who received.

<img src="docs/screenshots/50-kas-toko.png" alt="Store cash" width="66%" />

### 23. Turn on online payments

> When the shop is ready for QR codes that confirm themselves, Bu Ani switches it on. Her ID card and bank account go to the payment gateway, never into the POS.

Owner only. **Not live yet.** The steps below use the local practice gateway. With Singapay configured (server keys, see
[payment-api](apps/payment-api/README.md#singapay)), step 3's button opens Singapay's own verification page.

1. Open **Pembayaran Online**.
2. Fill the business type and name, responsible email and phone, accept the terms, and press **Ajukan** (or **Simpan
   draf**).
3. Press **Lanjutkan pengisian data** and finish on the gateway's own page. Identity documents and bank accounts are
   entered there, never in the POS.
4. When the status is **Lolos verifikasi**, switch on the methods you want; the status becomes **Aktif** and each
   method appears in [Metode pembayaran](#8-payment-methods) by itself.

Locally, approve the account with `.local-qa/fakepg.sh akun-setujui` (or `POST /dev/fake-gateway/account/approve`) and
press **Cek status**.

<img src="docs/screenshots/19-pembayaran-online.png" alt="Online payments" width="66%" />

## 🧰 Chapter 6 · More helpers

Shortcuts for the days when one person does everything.

### 24. Start from a template, HPP or CSV

> A neighbour opens a coffee stall and wants to sell today, not type for a week.

1. Open **Mulai** (a new store sees it on the dashboard) and answer **Usaha Anda apa?**
2. **Mulai dari template**: choose the business type (food stall, grocery, café, bakery, fashion, stationery, services),
   then fill in your prices.
3. **Mulai dari HPP**: start from one recipe or an HPP import from UMKMall.
4. **Pindahkan data**: upload a CSV from Excel, Moka or Majoo (**Nama** and **Harga jual** are required, at most 2,000
   rows). A preview shows errors, and existing products are never overwritten. Rows with the same name and an
   **Ukuran** or **Warna** become one product with variants; every size and colour pair needs its own row.

<img src="docs/screenshots/clean/13-impor-csv-ukuran-warna-desktop.png" alt="CSV preview with Ukuran and Warna columns" width="80%" />

<p><img src="docs/screenshots/71-template.png" alt="Business templates" width="48%" /> <img src="docs/screenshots/81-impor-csv.png" alt="CSV import" width="48%" /></p>

### 25. Selling alone, helper and Tutup hari

> Bu Ani runs the stall alone on Monday and steps out for an hour.

- Without staff, the cashier opens by itself at the first cash action.
- **Serahkan ke pembantu** parks your session behind your owner PIN and leaves a selling-only till: cash, debit or
  static QRIS, no discounts, no costs, no cancelling.
- **Tutup hari**: count the drawer, see today's sales and profit, choose how much you take home, and close.

<img src="docs/screenshots/91-tutup-hari.png" alt="Close the day" width="66%" />

### 26. Faster selling

> A queue forms. Budi needs speed.

- **Scan** reads barcodes with the camera.
- **Produk cepat** adds a missing product and sells it; its cost is flagged **Modal belum diisi** until you fill it.
- **Beri diskon** discounts one item. A staff discount above 30% needs an approver's PIN.
- After paying, **Kirim struk WhatsApp** sends the receipt through WhatsApp.

<p><img src="docs/screenshots/89-diskon-item.png" alt="Item discount" width="32%" /> <img src="docs/screenshots/90-produk-cepat.png" alt="Quick product" width="32%" /> <img src="docs/screenshots/clean/21-struk-kepala-catatan-kaki-hp.png" alt="Receipt with store header, footer and WhatsApp button" width="32%" /></p>

### 27. Money follow-up

> Supplier bills and kasbon both have dates. Sari keeps an eye on both.

- **Pembelian** shows what you owe suppliers. Open a purchase for **Bayar pemasok**, **Kembalikan ke pemasok** or a new due date.
- Enter an expiry date on purchase lines to get **Segera kedaluwarsa** warnings.
- A wrong kasbon payment is corrected by a reversing line (with approval), never erased.
- **Laporan kasbon** lists debts by age. On **Kasbon pelanggan**, **Kirim pengingat** opens a WhatsApp reminder.

<p><img src="docs/screenshots/82-pembelian-detail.png" alt="Purchase detail" width="48%" /> <img src="docs/screenshots/72-laporan-kasbon.png" alt="Kasbon report" width="48%" /></p>

### 28. Watch the business

> At night Bu Ani checks the shape of the week, not only the total.

<img src="docs/screenshots/clean/22-terlaris-nama-panjang-hp.png" alt="Best sellers of the week with full product names" width="28%" />

- The **Dasbor** charts sales by day and hour, payment mix, best sellers, low stock, expiry and debts.
- **Penjualan dan pengeluaran** compares income and costs per day, month or year; reports export to CSV or PDF.
- Set a daily sales target in **Pengaturan**.
- **Log aktivitas** records sensitive actions; **Panduan** replays the guides and enlarges text.

<p><img src="docs/screenshots/clean/01-dashboard-untung-setelah-biaya-desktop.png" alt="Dasbor with profit after store costs" width="64%" /> <img src="docs/screenshots/clean/01-dashboard-untung-setelah-biaya-hp.png" alt="Dasbor on a phone" width="28%" /></p>
<p><img src="docs/screenshots/76-log-aktivitas.png" alt="Activity log" width="48%" /> <img src="docs/screenshots/clean/23-panduan-desktop.png" alt="Guides" width="48%" /></p>

### 29. Sizes and colours

> Mbak Dewi sells T-shirts in three sizes and two colours. Six separate products crowded her till.

1. **Produk** → **Produk varian**. Type the name (*Kaos Polos*), the category and, if you know it, the cost.
2. Add the sizes (S, M, L) and colours (Hitam, Putih) as chips. The form counts them: **Ukuran 3 × Warna 2 = 6
   kombinasi**.
3. Fill **Harga semua** and **Stok semua** for every row, or tap a row to change one (a white shirt may cost more),
   then **Simpan semua**.
4. At the till the six shirts are one tile with the price range and total stock. Tapping it opens a picker; sizes or
   colours that are sold out are greyed. The helper till works the same way.
5. Later, a variant's product page has **Lihat semua varian**: change one variant's price or stock there, or use
   **Tambah ukuran atau warna**. A plain product's page offers **Tambah varian** to start selling it in sizes.

<p><img src="docs/screenshots/clean/02-produk-varian-grup-desktop.png" alt="Variant group: 8 size and colour combinations with price and stock" width="64%" /> <img src="docs/screenshots/clean/03-kasir-pilih-varian-hp.png" alt="Variant picker at the till on a phone" width="28%" /></p>

### 30. A busy counter

> Saturday morning, one till, a queue, and a cashier change at noon.

- **Tahan keranjang** puts the cart aside without taking stock. **Keranjang ditahan (n)** lists held carts on this or
  any other device of the store; open one to finish the sale. A held cart lasts until the end of the next day.
- **Ganti kasir** in the till header hands the till to the next cashier, who signs in with their own PIN. The session
  stays open. With items in the cart the till asks to hold them first (**Tahan dan ganti kasir**).
- Every money field reads amounts the way people say them: **20rb** is Rp20.000 and **1,5jt** is Rp1.500.000.
  **Terbaca** under the field shows what was understood, and an amount that could mean two things, such as "20,000",
  is refused instead of guessed.

<p><img src="docs/screenshots/clean/08-kasir-keranjang-ditahan-desktop.png" alt="Two held carts at the till" width="64%" /> <img src="docs/screenshots/clean/09-ganti-kasir-hp.png" alt="Ganti kasir asks to hold the cart first" width="28%" /></p>
<p><img src="docs/screenshots/clean/11-uang-terbaca-rb-desktop.png" alt="A money field reading 20rb" width="64%" /> <img src="docs/screenshots/clean/11-uang-terbaca-rb-hp.png" alt="Terbaca under a money field on a phone" width="28%" /></p>

### 31. Credit limits and cash mistakes

> Pak Joko's kasbon keeps growing, and on Friday someone typed an extra zero into the drawer.

- In **Pelanggan**, give a customer a **Batas utang** and a **Jatuh tempo bawaan** (14 days unless you change it). At
  the till the **Kasbon** tab shows the new kasbon, the total debt it makes and the due date. Past the limit the sheet
  becomes **Melewati batas utang**: the owner's PIN lets it through, or the cashier lowers the kasbon to what is still
  allowed. A customer who still owes cannot be deleted.
- In **Kas laci**, **Kas toko** or a session's detail, a wrong entry of an open session gets **Batalkan entri**: a reversing
  line in the same session. An entry of a closed session gets **Koreksi entri**: the difference goes through store cash
  today and the closed session keeps its totals. Both need a reason. **Batalkan entri** needs the owner's PIN above
  Rp100.000. **Koreksi entri** needs an approver's PIN: another admin or the owner. When the difference is above
  Rp100.000 only the owner approves. The owner may approve their own correction.

<p><img src="docs/screenshots/clean/05-pelanggan-batas-utang-desktop.png" alt="Customer form with Batas utang Rp200.000" width="64%" /> <img src="docs/screenshots/clean/05-kasbon-batas-utang-pin-pemilik-hp.png" alt="Kasbon past the limit asks for the owner PIN" width="28%" /></p>
<img src="docs/screenshots/v4/koreksi-pemilik.png" alt="Koreksi entri above Rp100.000 is approved by the owner" width="80%" />

<p><img src="docs/screenshots/clean/07-kas-laci-batalkan-desktop.png" alt="Batalkan entri on Kas laci" width="64%" /> <img src="docs/screenshots/clean/07-kas-laci-batalkan-hp.png" alt="Batalkan entri dialog on a phone" width="28%" /></p>

### 32. Buying per dus, paid at once

> Sari buys 2 dus of instant noodles at Rp110.000 a dus and pays cash from the drawer.

1. **Pembelian** → **Pembelian baru**. A supplier who is not in the list yet is added with **Tambah pemasok baru**: a
   name is enough.
2. On each line choose **Dibeli per** (pcs or one of the product's units such as Dus) and type the price per that unit,
   as on the invoice. The line shows **Total baris** and the base quantity, for example "= 80 pcs. Rp2.750 per pcs".
   When the price does not divide evenly, the cost per pcs is rounded up and marked **dibulatkan**; the purchase total
   stays the invoice's.
3. **Lanjut ke pembayaran**: **Lunas** or **Bayar nanti**, and **Dibayar dari** (**Laci kasir** by default). With no
   open session the step offers **Buka kasir** or **Bayar di luar laci**.
4. **Simpan pembelian** stocks the goods and records the payment in one step. A draft can still be kept for later.

<p><img src="docs/screenshots/clean/06-pembelian-per-dus-desktop.png" alt="Purchase bought per dus" width="64%" /> <img src="docs/screenshots/clean/06-pembelian-bayar-hp.png" alt="Bayar pemasok on a phone" width="28%" /></p>

### 33. Owner PIN and the assistant

> Bu Ani forgot her PIN, and she wants to know what UMKMall's assistant did in her shop today.

- **Pengaturan** → **Keamanan**: making the first owner PIN or pressing **Lupa PIN?** sends a code to the owner's
  WhatsApp. The right code opens a new-PIN form for 5 minutes. A till never sends the code; when a void needs an owner
  who has no PIN yet, it tells the cashier to ask the owner.
- **Pengaturan** → **Asisten UMKMall** has two switches, both off in a new store: **Membaca data toko** and
  **Mencatat dan membuat** (turning it on asks for confirmation and the owner PIN). The screen lists what the assistant
  may record and what is **Selalu dilarang**, such as cancelling receipts, changing prices or taking drawer cash.
- It also shows what the assistant did today, and **Lihat aksinya** opens **Log aktivitas** filtered to it.

<p><img src="docs/screenshots/v3/asisten-dua-saklar.png" alt="Asisten UMKMall: two switches and the forbidden list" width="64%" /> <img src="docs/screenshots/clean/12-perlu-pin-pemilik-whatsapp-hp.png" alt="WhatsApp code for the owner PIN on a phone" width="28%" /></p>

### 34. A first day without fuss

> Pak Darto opens his store account at night and wants to sell tomorrow morning.

- Sign-in asks for no PIN. The first time the owner PIN is needed (a void, a discount above 30% or
  **Serahkan ke pembantu**), the screen shows **Perlu PIN pemilik**: a WhatsApp code, then the new PIN, then the screen
  carries on. A cashier is told the owner has to do it.
- The first product can be saved before any category exists; it goes into **Umum**. Leaving **Stok awal** empty makes
  it **Tanpa stok**, so it sells at once. Typing a number, 0 included, keeps the stock counted.
- After a template, **Isi harga** takes one price for a whole category with **Pakai untuk yang kosong**. Prices
  already typed stay.
- The store address may wait. **Pengaturan** → **Profil toko** holds an optional line for the bottom of the receipt
  (**Tulisan di bawah struk**) and the receipt paper width (58 mm or 80 mm).
- After adding staff, the staff list offers **Pasang HP kasir**. A paired phone of a store without staff opens with
  **Masuk sebagai pemilik**. When a cashier signs in while still signed in on another phone, the toast names that
  phone.

<p><img src="docs/screenshots/clean/12-perlu-pin-pemilik-hp.png" alt="Perlu PIN pemilik in the void dialog on a phone" width="28%" /> <img src="docs/screenshots/clean/12-perlu-pin-pemilik-whatsapp-hp.png" alt="The WhatsApp number step" width="28%" /></p>

<p><img src="docs/screenshots/clean/20-isi-harga-satu-harga-kategori-desktop.png" alt="Isi harga: one price for every Kue basah" width="64%" /> <img src="docs/screenshots/clean/20-isi-harga-satu-harga-kategori-hp.png" alt="Isi harga on a phone" width="28%" /></p>

<p><img src="docs/screenshots/clean/21-struk-kepala-catatan-kaki-desktop.png" alt="Receipt with store header and footer line" width="64%" /></p>

### 35. A smoother till

> Saturday again. A contractor buys 2 sacks of cement, a card customer waits, and Budi scans a whole basket.

- With cash and an empty amount field, the button reads **Bayar uang pas** and records the exact money. Quick-cash
  chips sit in one sliding row.
- A USB barcode scanner works even when no field is selected. A code scanned twice within 1.5 seconds counts once.
- In **Pelanggan**, a customer marked **Harga grosir** pays each product's lowest wholesale price at any quantity. A dus
  keeps its own price, and the receipt shows **Harga grosir** with what it saved.
- For a card, the till asks the cashier to wait for **DISETUJUI** on the EDC machine first, and offers **Kode
  persetujuan EDC (boleh kosong)**. The code is printed on the receipt and shown in **Riwayat**.
- **Riwayat** finds a sale by its receipt number or the customer's name, with **Hari ini** and **Kemarin** chips. A held
  cart keeps its voucher; waiting sales read **Menunggu M3**, held carts **Keranjang 3**, and a paid one **Struk #7 (tadi
  M3)**.

- No signal at the till: a cash, debit or kasbon sale that gets no answer can be kept on the device with **Simpan tanpa
  sinyal**. Its temporary receipt reads **T-1 · Menunggu sinyal**, and it is sent by itself when the signal returns,
  under the same key, so it is never recorded twice. **N penjualan belum terkirim** shows on the till and the
  dashboard, and the cashier cannot close until they are sent (**Kirim sekarang**). QRIS and bank payments always need a
  connection.
- A kasbon instalment taken without signal waits too (**Pembayaran belum terkirim**, with **Hapus**). **Kas laci** and
  **Tutup kasir** show **Halaman ini butuh sinyal** and say what to do, and the customer list notes that it comes from
  the phone.

<p><img src="docs/screenshots/clean/15-pelanggan-grosir-desktop.png" alt="Customer Warung Bu Siti with Harga grosir terendah" width="64%" /> <img src="docs/screenshots/clean/15-kasir-harga-grosir-hp.png" alt="12 bottles at the wholesale price, hemat Rp9.600" width="28%" /></p>
<p><img src="docs/screenshots/clean/16-kasir-tombol-bayar-melayang-hp.png" alt="The pay bar stays at the bottom of the till on a phone" width="28%" /></p>

<p><img src="docs/screenshots/clean/19-kasir-kode-edc-hp.png" alt="A Debit BCA sale with Kode persetujuan EDC filled in" width="28%" /> <img src="docs/screenshots/clean/17-kasir-tanpa-sinyal-hp.png" alt="No signal: Simpan tanpa sinyal" width="28%" /> <img src="docs/screenshots/clean/17-struk-sementara-hp.png" alt="Temporary receipt T-1 in Penjualan belum terkirim" width="28%" /></p>
<p><img src="docs/screenshots/clean/17-antrean-2-penjualan-hp.png" alt="Dasbor: 2 penjualan belum terkirim dari HP ini" width="28%" /> <img src="docs/screenshots/clean/18-antrean-mengirim-desktop.png" alt="Kirim sekarang while the queue is sending" width="48%" /></p>
<p><img src="docs/screenshots/clean/18-antrean-terkirim-desktop.png" alt="2 penjualan yang tertunda sudah terkirim" width="48%" /></p>
<p><img src="docs/screenshots/clean/24-cicilan-tanpa-sinyal-hp.png" alt="A kasbon instalment waiting for signal: Pembayaran belum terkirim" width="28%" /> <img src="docs/screenshots/clean/25-halaman-butuh-sinyal-hp.png" alt="Halaman ini butuh sinyal, with what to do next" width="28%" /></p>

### 36. Stock that leaves without a sale

> Ten eggs cracked on the way, and three loaves of bread are nearly out of date.

- On a product's page, **Kurangi stok** takes the amount and a reason: **Rusak**, **Hilang**, **Kedaluwarsa** or
  **Dipakai sendiri**. The oldest batch goes first, the stock history names the reason, and the cost shows in
  **Untung rugi** with the stock-count difference.
- The dashboard card **Segera kedaluwarsa** opens the product list filtered to stock ending within 30 days. The list
  sorts by newest, name, stock or price, and shows 25, 50 or 100 a page.
- **Hitung stok** fills its lines from one category or from every stocked product, with the system stock beside each.
  A scanned barcode finds its line. Blank lines are skipped on save; a counted 0 is saved.
- A product priced below its cost is saved with a warning, for a clearance sale. **Beli per dus?** on the product form
  works out the cost per piece from the pack price.
- A refused save says which product is in the way, such as "SKU sudah dipakai Kopi Susu", next to the field.
- A cooked menu with no stock made yet reads **Belum ada stok jadi** at the till, and the owner gets **Buka Produksi**.

<img src="docs/screenshots/29-stok-opname.png" alt="Hitung stok filled with system stock beside each line" width="64%" />

### 37. Expenses from the market

> Bu Ani buys chillies and gas at the market, where her phone has no signal.

- **Belanja pasar/bahan** is the first category. Goods kept in stock still go through **Pembelian**; the form says so.
- **Gas & BBM** and **Kemasan** are categories too. **Lainnya** takes the shop's own name, such as "Sumbangan RT", which
  then comes back as a chip and gets its own row in the totals.
- Without signal, the expense is kept on the phone and the form says so. **Belum terkirim** on **Pengeluaran** sends it
  when the signal returns, oldest first.
- The receipt photo (nota) is attached to the expense, made smaller by the phone first.
- **Uangnya diambil dari laci kasir?** answers **Ya, dari laci** by default while the cashier is open, and shows how much
  the drawer goes down.

<img src="docs/screenshots/34-pengeluaran.png" alt="Expense form with Belanja pasar/bahan and nota photo" width="64%" />

### 38. Closing the drawer and chasing kasbon

> The drawer is Rp20.000 short tonight, and Pak Joko is three weeks late.

- **Tutup kasir** asks why the count differs, from a short list or in a note. The session detail keeps the reason.
  **Buka kasir** shows the last close and fills it in with one tap.
- **Penagihan** lists the most overdue kasbon first, with the sale number, the due date and **Terlambat n hari**.
- **Kirim pengingat** opens a message the owner can edit, with the WhatsApp number and optional payment details. The
  customer report sends the whole kasbon statement by WhatsApp.
- **Kasbon pelanggan** shows **Uang di penagih, belum disetor** while a collector still holds cash.

<img src="docs/screenshots/43-hp-tutup-shift.png" alt="Tutup kasir asks why the count differs" width="28%" />

### 39. Reports in plain words

> Bu Ani is not an accountant, and the report should not need one.

- Every report, CSV and PDF uses the same everyday labels: **Uang masuk dari jualan**, **Harga beli barang**, **Total
  sebelum diskon**, **Dibayar langsung**, **Dijual kasbon (belum dibayar)** and **Paling laku**.
- On **Hari ini**, **Untung rugi** first shows **Untung dari jualan hari ini**, then the profit after today's store
  costs. A note explains that monthly costs such as wages, rent or electricity are booked in full on the day they are
  paid; **Bulan ini** gives the fair picture.
- The dashboard shows yesterday in full beside the same-time figure, compares today with the same weekday last week
  (**Naik 5% dibanding Selasa lalu**), and shows profit after store costs this month.
- **Laporan penjualan** can show one cashier at a time. CSV files open straight in Excel.

<p><img src="docs/screenshots/49-untung-rugi.png" alt="Untung rugi today with the cost note" width="64%" /> <img src="docs/screenshots/02-dashboard.png" alt="Dasbor with profit after store costs" width="64%" /></p>

### 40. Find buyers and move slow stock

> Bu Ani ran a year-end voucher and put a few products forward. Did it work, and what is still gathering dust?

1. Turn on the question in **Pengaturan** → **Aplikasi**; the pay screen then offers **Pembeli tahu dari (boleh
   dilewati)**. **Laporan** → **Omzet per asal pembeli** adds it up for this month or last month.
2. **Laporan** → **Hasil promosi**: pick a voucher. It compares sales, orders and average spend with the same number of
   days before (or the same weekdays), and shows the discount given.
3. **Laporan produk** can show one category. Below it, and on the **Dasbor**, **Tidak laku 30 hari** lists stock that
   has not sold for a month and the money held in it.
4. In **Produk**, filter **Siap tampil** or press **Pilih beberapa** and **Tampilkan**; a product form has **Tampilkan di
   Etalase**. The Etalase is not active yet, so nothing is published today.

<p><img src="docs/screenshots/v3/pembeli-tahu-dari-hp.png" alt="Pembeli tahu dari: where the buyer heard of the shop" width="28%" /> <img src="docs/screenshots/v3/asal-pembeli.png" alt="Omzet per asal pembeli report" width="64%" /></p>
<p><img src="docs/screenshots/v3/hasil-promosi.png" alt="Hasil promosi before and during a voucher" width="48%" /> <img src="docs/screenshots/v3/laporan-produk-kategori.png" alt="Laporan produk with a category filter" width="48%" /></p>
<p><img src="docs/screenshots/v3/tidak-laku-30-hari.png" alt="Tidak laku 30 hari under the product report" width="48%" /> <img src="docs/screenshots/v3/dasbor-tidak-laku.png" alt="Tidak laku 30 hari card on the Dasbor" width="48%" /></p>
<p><img src="docs/screenshots/v3/etalase-daftar.png" alt="Product list with the Etalase column" width="32%" /> <img src="docs/screenshots/v3/etalase-pilih-beberapa.png" alt="Choosing several products for the Etalase" width="32%" /> <img src="docs/screenshots/v3/etalase-form.png" alt="Tampilkan di Etalase switch on a product" width="32%" /></p>

### 41. Ask the assistant

> Bu Ani has five minutes before opening and wants to know how last week went without opening three reports.

1. Open **Asisten POS** from the menu. The line at the top shows the credits left; a few suggested questions sit above
   the box. Type "Berapa untung minggu lalu, dan produk apa yang paling laku?" and press **Kirim**.
2. The steps it takes are named in plain words while it works ("Berpikir 3 dtk", then the reports it reads), and the
   answer streams in. **Hentikan** stops it; a stopped answer has **Coba lagi**. **Salin** copies the answer.
3. Sari, signed in as Admin, asks the same question on her phone and gets only what her role may see. Her history is
   kept on her own phone and cleared when she signs out.
4. When credits run low, **Beli kuota** opens **Beli kuota Asisten**: pick a package, pay the QRIS, and the credits
   arrive as soon as the payment does. **Riwayat** lists past purchases and their receipts.
5. To let the assistant write, the owner turns on **Mencatat** in **Pengaturan** → **Asisten POS**. Now "catat beli
   gas Rp25.000 tadi pagi" makes a card with the expense on it; nothing is recorded until Bu Ani presses **Simpan**.
   **Batal** throws it away. The same screen lists what the assistant may never do.
6. Above the box, Bu Ani picks **Asisten Stok** or leaves it on **Otomatis**. In **Pengaturan** → **Koneksi asisten**
   she connects Gmail; "buat draf email pesanan ke pemasok" then makes a card she checks and saves. **Pengaturan** →
   **Log asisten** lists what went out.
7. **Pengaturan** → **Asisten otomatis** turns on the morning summary, the day's alerts and the Monday promo idea, sets
   their hour and the monthly credit cap, and shows an estimate per month. The messages arrive in **Kotak masuk** and
   as cards on the **Dasbor**.

8. **Usulan asisten** (menu, under **Asisten POS**) lists what the assistant proposes without spending credits. Minyak
   goreng was bought at Rp34.200 instead of Rp33.000, so its card proposes Rp38.000 instead of Rp36.000; Bu Ani picks
   **Besok pagi**, presses **Setujui harga baru** and confirms. Under **Pelanggan lama** she ticks Bu Sri and Pak
   Joko, keeps the message, ticks the Rp5.000 voucher, presses **Siapkan 2 pesan** and opens WhatsApp for each.
   Nothing is sent by the POS.
9. Pak Darto's hands are full of change. He presses the microphone beside **Kirim** and says "catat beli gas 25 ribu";
   the words appear in the box (the phone's own speech service turns them into text, Tokolio keeps no recording), he
   checks them and presses **Kirim**. Without signal, or when the browser refuses the microphone, a line says so and
   he types instead. Browsers without speech recognition show no microphone.
10. Bu Ani asks "bisa harga grosir per dus?" and the assistant answers that it is already in Tokolio and where.
    **Pengaturan** → **Panduan** lists the same under **Sudah bisa di Tokolio**, each with a link to its screen.

### 42. A warung makan: Mode restoran

> Mbak Wulan sells mie ayam and es teh. Half her customers want it spicier, the rest want no onion.

1. On a new store, **Mulai** asks what kind of business it is. She picks **Rumah makan atau warung makan**, and the
   next screen offers **Mode restoran** with the parts it turns on. She presses **Lanjut**. An existing store turns it
   on in **Pengaturan** → **Mode restoran**.
2. The **Dasbor** shows **Siapkan toko makan minum** with five steps and starts her at the first one still open.
3. On the *Mie Ayam* product page, **Pilihan menu** makes a group *Level pedas* (**Wajib dipilih**, choose one: Level
   0, 1, 2, and Level 3 for Rp2.000 more) and a group *Topping* (up to 2, *Pangsit* Rp3.000). The same groups can be
   attached to *Mie Ayam Bakso* without typing them again; editing a shared group says how many menu items use it.
4. At the till, tapping *Mie Ayam* opens the choice sheet. The add button shows the price with the choices, and the
   cart line lists them with **Ubah pilihan** and **Catatan** ("tanpa bawang"). When pangsit runs out she switches
   it to **Habis**; the till still lists it but cannot pick it. Without signal the till asks the same choices.
5. Order types with a table number, ojol orders and their own price, the daily queue number, paket and kitchen tickets
   per station are ready in pos-api; their screens are the next step ([Coming soon](#-coming-soon)).

**The end of the story, and the start of yours.** Bu Ani now closes the shop knowing what came in, what went out and
who still owes. [Install it](#-installation) and open your own *warung*.

---

## 📝 Release notes

**11 December 2026: an assistant inside the POS, restaurant mode and a new look**

- **Asisten POS** answers questions about the store from its own figures, prepares records that are saved only with
  **Simpan**, and can send a morning summary, alerts and a weekly promo idea. It runs on credits: free ones every
  month, then packages bought with QRIS. It is off until the server sets an AI provider.
- **Mode restoran**: menu choices (**Pilihan menu**) and a note per line at both tills, with or without signal; the
  settings screen, the business question in **Mulai** and the setup card on the **Dasbor**. Order types, ojol orders,
  queue numbers, paket and kitchen tickets are built in pos-api and wait for their screens.
- **Lapak**, the POS's own design system, replaces the admin theme step by step: purple and yellow tokens, a phone tab
  bar and shortcuts, a sales field on the **Dasbor**, menu tiles and a purple pay bar at the till, and a card per
  payment method.
- Preset assistants (Kasir, Stok, Keuangan, Promo) with **Otomatis** routing, connectors through Composio (Gmail,
  Google Sheets, Calendar, Instagram, Facebook) whose actions are drafts, **Koneksi asisten** and **Log asisten**.
- Every empty, waiting and error state has its own drawing and words.
- `apps/tokolio-web`: the static site for tokolio.com with a free HPP calculator. Not deployed yet.

**8 December 2026: Kesehatan usaha**

- **Kesehatan usaha**: seven measures with written limits, a **Dasbor** card, and the **Rapor usaha** PDF for a bank
  or cooperative ([chapter 20a](#20a-kesehatan-usaha-and-the-rapor-usaha-for-the-bank)).
- A Playwright suite clicks through every screen on a desktop and a phone ([how to run it](#browser-end-to-end-tests)).

**5 December 2026: big stores and tighter security**

- The till searches the whole catalog and loads it 100 products at a time; the offline copy covers up to 5,000.
- Every list and report pages; pickers search as you type.
- **Riwayat penjualan** opens on the last 30 days. Older sales are still there: set a start date or search.
- Security hardening: above Rp100.000 a closed session's correction is approved by the owner only, a used payment method
  keeps its kind, sign-in codes are limited per WhatsApp number, and CSV cells containing commas are now quoted.

**1 December 2026: CSV files**

- Report CSV files now use a semicolon between cells and start with a UTF-8 byte order mark, so Excel set to
  Indonesian opens them in columns with the right letters. A script that read the old comma files must split on `;`
  and skip the mark.
- The product import takes up to 2,000 rows and reads new optional columns: **Satuan lain**, **Isi**,
  **Harga satuan lain**, **Min grosir**, **Harga grosir** and **Kedaluwarsa**. Old files with only the earlier
  columns import as before, separated by `;`, `,` or a tab.

## 🔭 Coming soon

**None of these is available yet**, there are no promised dates, and plans may change.

| Planned | What it means for your shop |
|---|---|
| 🏷 [**Tipku** ingredient price details](#-planned-ingredient-prices-from-tipku) | Hear about price changes and their effect on HPP and margin |
| 🩺 **Rapor usaha shared with a lender** ([plan](docs/plans/2026-12-08-001-feat-umk-1924-u5-business-health-plan.md)) | Send the report to a licensed lending partner from the POS, only with your recorded consent, and a seal from a certified Indonesian provider (PSrE) |
| 🤖 UMKMall's agent connected to the POS, plus a UMKMall menu link | Ask the assistant to do the typing; open the POS from UMKMall |
| 💳 Live QRIS and virtual account payments | Self-confirming payments with real money, after legal approval |
| 🛒 UMKMall **Etalase**: show the products you marked | Buyers see them online; the feed is not built yet |
| 🖨 Thermal printer receipts | Print straight from the counter |
| 👤 Invite an admin with their own UMKMall account | Share the work safely |
| 🛍 Online store stock sync *(being explored)* | One stock for the shop and the online store |
| 🌐 Launch on `pos.umkmall.id` | Use it with no installation |
| 🍜 **Mode restoran** screens for order types, ojol orders, queue numbers, paket and kitchen tickets ([plan](docs/plans/2026-12-11-001-feat-umk-2385-restaurant-mode-plan.md)) | The server side is built; the till and settings screens come next, then printing kitchen tickets from an Android app |
| 🔌 Asisten POS connectors live | Built; waits for a run with a real Composio key, the owner's choice of Google sign-in app, and the privacy text. Canva and Google Drive actions come later |
| 💳 Buying assistant credits with real money | After the legal review; works locally with the test gateway today |
| 🌍 tokolio.com live | The site's **Coba gratis** button waits for the app to be deployed |

Also noted for later: multiple outlets, a table map and label printing.

---

## 🏗 Architecture

```mermaid
flowchart LR
  B["Browser<br/>desktop or phone"] --> W["pos-web<br/>TanStack Start · :3101"]
  W -->|HTTP| A["pos-api<br/>NestJS · :3000"]
  A -->|service key + tenant header| P["payment-api<br/>NestJS · :3001"]
  A --> D1[("Postgres<br/>schema pos")]
  P --> D2[("Postgres database payment<br/>schema payment")]
  A -->|"WhatsApp OTP sign-in"| U["UMKMall API<br/>owner sign-in"]
  P -.->|adapter| G["Payment gateway<br/>Singapay, or fake locally"]
  A -.->|"Asisten POS, off by default"| AI["AI provider<br/>Anthropic or a router"]
  UI["@lapak/ui<br/>wraps @umkmall/ui"] --- W
  S["tokolio-web<br/>Astro, static · :3201"] -.->|Coba gratis| W
```

- **Tenant isolation:** the store comes only from the signed-in session; every table is in its own schema with a
  `tenant_id` and row-level security enabled.
- **Money is integer rupiah.** The server computes every price and total. Tax is applied after discounts.
- **Safe retries:** creating a sale uses an idempotency key, so pressing the button again never records it twice.
- **Payments are a separate service.** Only payment-api talks to gateway adapters; the POS never receives identity
  documents or bank account numbers. Assistant credits are the one bill paid to UMKMall's own account instead of the
  store's.
- **The assistant runs inside pos-api** (Mastra, self-hosted, no memory or storage of its own). Its tools call the same
  REST routes as the screens with the asker's own session, so it never sees more than the asker. Credits are held
  before a model call and charged from the tokens the provider reports.

## 🧩 Project structure

| Path | What it is | README |
|---|---|---|
| `apps/pos-web` | Merchant web app (desktop and phone) | [pos-web](apps/pos-web/README.md) |
| `apps/pos-api` | POS business API | [pos-api](apps/pos-api/README.md) |
| `apps/payment-api` | Payment records and gateway adapters, [test gateway](apps/payment-api/README.md#fake-gateway) | [payment-api](apps/payment-api/README.md) |
| `apps/tokolio-web` | Static marketing site for tokolio.com, with a free HPP calculator | [tokolio-web](apps/tokolio-web/README.md) |
| `packages/lapak-ui` | `@lapak/ui`, the POS design system that pos-web imports | [lapak-ui](packages/lapak-ui/README.md) |
| `packages/ui` | Vendored copy of `@umkmall/ui` | [packages](packages/README.md) · [ui](packages/ui/README.md) |
| `ops/` | One-time database role scripts | |
| `docs/` | Plans, QA notes, references, screenshots | |

## 🎨 UI

- Built **only** with **Lapak** (`@lapak/ui`, [packages/lapak-ui](packages/lapak-ui/README.md)), the POS design
  system of design 80: UMKMall's `@umkmall/ui` components in Lapak's purple-and-yellow tokens, plus the POS's own
  components.
- Lapak so far: purple `#6C3BE2` with a yellow highlight `#FFC400` kept for the one thing worth acting on (overdue
  kasbon, then products out, then products low), and status colours that always carry a word. On a phone the app has a
  bottom tab bar (four screens the person may open, plus **Menu**) and round shortcuts (**Jual**, **Tambah produk**,
  **Kasbon**, **Pengeluaran**, **Riwayat**). The **Dasbor** opens on a purple field with the period's sales in words
  ("naik 12% dari kemarin sampai jam ini"). At the till, products are menu tiles with the price in purple, the phone's
  bottom bar reads "2 item" and "Bayar Rp…", and the pay sheet shows one card per payment method. A dark theme is
  planned as the last stage.
- Every action answers with a **success toast**, or a **clear error dialog** saying what happened
  (**Apa yang terjadi**), what to do (**Yang bisa dilakukan**) and the error code.
- Screens have loading, empty and error states, with **desktop and phone** layouts, and each state has its own drawing
  (design 79), made in pos-web with Lapak's colours.

<img src="docs/screenshots/55-dialog-gagal.png" alt="Error dialog" width="66%" /> <img src="docs/screenshots/57-hp-menu.png" alt="Phone menu" width="22%" />

## 🛠 Libraries

| Where | Libraries (see each `package.json`) |
|---|---|
| Repository | npm workspaces, Turborepo, commitlint, Node.js 22+ |
| APIs | NestJS 11, Drizzle ORM and drizzle-kit, `postgres` driver, zod, RxJS; pos-api also `jose`, the MCP SDK, Mastra (`@mastra/core`, `@mastra/ai-sdk`) with the AI SDK providers for Anthropic and OpenAI-compatible routers, PDFKit with Noto and Be Vietnam Pro fonts and `svg-to-pdfkit`, `@signpdf` for the Rapor usaha, the AWS S3 client; Jest and Supertest |
| Web | React 19, TanStack Start and Router, Vite 8, Nitro, Tailwind CSS 4, `tw-animate-css`, lucide-react, AI SDK (`ai`, `@ai-sdk/react`) for the assistant chat, `qrcode-generator`, `barcode-detector` (with zxing-wasm); Vitest and Playwright |
| UI packages | `@lapak/ui` over `@umkmall/ui`: Radix UI (dialog, dropdown, popover, tooltip), TanStack Table, class-variance-authority, clsx, tailwind-merge, react-day-picker, sonner |
| Marketing site | Astro 7 (static), Tailwind CSS 4, `@astrojs/sitemap`, Be Vietnam Pro |
| Database | PostgreSQL 16 (Docker Compose for local work) |

## 🤝 Contributing

1. Read [CLAUDE.md](CLAUDE.md): the working rules for people and agents.
2. Use conventional commits with a scope from `commitlint.config.js`, for example `feat(catalog): …`.
3. With the database up, run every check before sending changes:

```bash
npm run lint && npm run typecheck && npm test && npm run build
```

### Browser end-to-end tests

The Playwright suite in `apps/pos-web/e2e` signs in and clicks through every screen of the POS on a desktop and a
phone viewport. Its setup builds its own databases (`pos_e2e`, `payment_e2e` on the local Postgres) and starts
payment-api, pos-api and the built pos-web on ports from 3300, so it never touches your dev data.

```bash
npm run db:up
npx turbo build
npm run e2e -w pos-web -- --trace off
```

Add `--project=desktop` or `--grep @phone` to run one viewport, and `--trace on` to record a failing test.

**Found a bug or have an idea?** Open an issue in this repository. Never include real customer data, PINs or keys; for
a security problem, contact the maintainer privately.

## 📚 More documentation

- [Epic plan](docs/plans/2026-11-17-001-feat-pos-epic-plan.md) and the other [plans](docs/plans)
- [Reference run of Lakasir](docs/reference/lakasir-findings.md)

## ⚖️ License and credits

**GPL-3.0-or-later**, see [LICENSE](LICENSE). A port of [Lakasir](https://github.com/lakasir/lakasir), rebuilt on
NestJS and TanStack Start; attribution is in [NOTICE](NOTICE).
