# UMKMall agent integration (MCP)

How UMKMall's agent (New Teman AI) reads and fills an owner's POS store. Plan:
[2026-11-26-001](plans/2026-11-26-001-feat-umk-1978-agent-mcp-plan.md) (UMK-1978, UMK-1979, UMK-1980 part, UMK-1982 part).
Every tool below is listed by the server in this order; `test/agent.e2e-spec.ts` fails when this list and the server
disagree.

The POS is one of UMKMall's tools in New Teman AI's sense: a **connection** ("UMKMall POS") that assistants and goals
are wired to, with the same registry description, consent, usage record and provenance as every other tool.

## 1. Get an agent session

```http
POST /auth/agent/session
X-Pos-Agent-Key: <POS_AGENT_SERVICE_KEY: the agent's own key, never the purge key>
Content-Type: application/json

{
  "token": "<the owner's UMKMall access token (auth_token)>",
  "scopes": ["pos.read", "pos.write"],
  "consentRef": "<UMKMall's consent record id>"
}
```

- **Server to server only.** Without the agent key (or with a wrong one, the purge key included) the route answers
  401 before UMKMall is asked: the scopes and consent are the caller's word, so only UMKMall's agent backend may ask.
  `POS_AGENT_SERVICE_KEY` unset → 404 (no agent sessions in that environment). At most 30 FAILED key checks per minute per
  network address (429 after that); requests with the right key are never limited here.
- `scopes`: what the owner consented to on UMKMall's Koneksi page. Reading and acting are separate permissions:
  `pos.read` (always granted) reads the catalog with cost and every report; `pos.write` also creates categories and
  products, records sales into the owner's open shift, members, kasbon payments and suppliers (UMK-1981), creates new
  vouchers (V3-07, at most 30% off), and reads
  member and kasbon data and the open shift (personal or till data). Without `pos.write` every write tool answers "izin pos.write" and changes nothing.
- `consentRef` (optional, `A-Z a-z 0-9 : . _ -`, up to 100): stored on every call record and in every write's
  provenance, so a result can be traced to the consent that allowed it.

pos-api asks `${UMKMALL_WEB_URL}/api/auth/me` with the token as the `auth_token` cookie (5 s) and answers
`{ sessionToken, expiresIn: 900, tenant: { id } }`; 401 when UMKMall does not know the token, 503 when UMKMall answers
an error or does not answer, 422 for a token a cookie cannot carry. The session lasts 15 minutes; ask again when it
expires. The owner's store is created on first use, as at owner sign-in.

**Set-Cookie comes back and must reach the owner's browser.** `/auth/me` can re-sign the access token and, once per
session, mint the refresh cookie (UMKMall `session.controller.ts`, `adoptWebRefreshSecret`). pos-api relays every
Set-Cookie it answers on this response, on success and on 503 alike. UMKMall's agent backend must pass them on to the
owner's browser with its own answer; dropping them signs the owner out of UMKMall later.

**Only UMKMall's agent backend may hold the token.** It is the owner's full UMKMall credential: whoever holds it can
act as the owner at UMKMall. Never send it to a model, a log, a browser script or a
third party. The owner's opt-in (UMK-2059) is the switches below.

**The owner holds two switches in the POS (V3-06, UMK-2059, Pengaturan, Asisten UMKMall), and a store starts with
both off:**

- **Membaca** (read): `POST /agent/access/enable` turns it on; `POST /agent/access/revoke` turns it off, takes
  Mencatat with it, refuses every agent session issued so far (401) and every new one (403, "Pemilik toko mematikan
  akses agent UMKMall") until the owner turns it on again.
- **Mencatat** (write): `PUT /agent/access/write { "enabled": true, "pin": "<owner PIN>" }` checks the owner's PIN
  every time (5 wrong in a row lock it for 5 minutes, 429; no PIN yet 422 `owner_pin_missing`) and turns Membaca on
  with it; `{ "enabled": false }` needs no PIN. While it is off, a session keeps `pos.read` only, whatever UMKMall's
  consent says, from its next request: every write tool answers "Pemilik mematikan izin Mencatat". No new consent or
  session is needed when it comes back on.
- `GET /agent/access` answers `{ enabled, read, write }` (`enabled` is Membaca). Owner sessions only.
- Stores that existed before migration `0082` kept their state: on became both on, off both off.

Locally, without UMKMall: `POST /auth/dev/agent-session { "userId": "<a public.users id>", "scopes": [...] }`, only
when `NODE_ENV` is `development` or `test` (an unset `NODE_ENV` refuses it).

An agent session reaches only the routes its tools use (`@AgentRoute()`, pinned by `src/guards.spec.ts`). It never
reaches staff, roles, devices, store settings, payment methods, expenses, sales, void, refund, or a product edit.

## 1b. Any MCP client: OAuth (Claude, Codex, Hermes, Cursor...)

Plan [2026-12-13-001](plans/2026-12-13-001-feat-umk-1924-mcp-oauth-plan.md). With `POS_OAUTH_ISSUER` and
`POS_OAUTH_CONSENT_URL` set, any client that follows the MCP authorization spec connects to `<issuer>/mcp` with no key:
it opens Tokolio's consent page, the owner signs in with Google, checks the app's name and host, and presses Izinkan
(writing needs the owner's PIN). Pengaturan, Aplikasi AI lists the connected apps and cuts one off at once.

- Discovery: `/mcp` without a token answers 401 with `WWW-Authenticate: Bearer resource_metadata="<issuer>/.well-known/oauth-protected-resource/mcp"`;
  `/.well-known/oauth-authorization-server` names the endpoints. PKCE S256 only, public clients only (`none`).
- Client registration: Client ID Metadata Documents (`client_id` is an https URL; fetched to public addresses only,
  10 kB, 5 s, no redirects) or Dynamic Client Registration (`POST /oauth/register`, stateless: the client id is signed).
  Redirect URIs: https, loopback http (any port, RFC 8252) or a private-use scheme.
- Tokens: the access token is a 1-hour agent session tied to the grant (`gid`); the refresh token rotates on every use
  (60 days idle), and a reused refresh token or code revokes the grant. `POST /oauth/revoke` ends the grant.
- Scopes: `pos.read` always, `pos.write` only when the owner switched on "Izinkan juga mencatat" with their PIN. A grant
  is the owner's consent on its own: "Mencatat" below does not change a grant's scopes. "Membaca" off is the master
  switch: it revokes every grant of the store at once (`agent_access_off` logs `appsDisconnected`), and switching it on
  again brings none back; each app asks the owner again. `/oauth/*` is limited per address (60 a minute), so set
  `POS_TRUSTED_PROXIES` to the proxies in front of pos-api or every app shares the proxy's count.
- Every call is recorded with `consentRef = oauth:<grantId>`; connecting and cutting off are `agent_app_connect` and
  `agent_app_revoke` in Log aktivitas.

Setup lines (also on Pengaturan, Aplikasi AI):

```bash
claude mcp add --transport http tokolio https://mcp.tokolio.com/mcp   # then /mcp to sign in
codex mcp add tokolio --url https://mcp.tokolio.com/mcp && codex mcp login tokolio
```

```yaml
# Hermes Agent config.yaml
mcp_servers:
  tokolio:
    url: "https://mcp.tokolio.com/mcp"
    auth: oauth
```

Claude.ai and Claude Desktop: Settings, Connectors, Add custom connector, the same URL.

## 2. Connect

`POST /mcp`, MCP Streamable HTTP, stateless, JSON answers. Header `Authorization: Bearer <sessionToken>`. No token
→ 401; an owner or cashier token → 403.

New Teman AI context, optional headers on every `/mcp` request (each `A-Z a-z 0-9 : . _ -`, up to 100; a malformed
one → 422 before any tool runs):

| Header | Meaning |
|---|---|
| `X-Umkmall-Goal` | the Target Bisnis goal the call serves |
| `X-Umkmall-Assistant` | the Asisten running it |
| `X-Umkmall-Run` | the run or session |
| `X-Umkmall-Mode` | `agentic` (the agent works, the owner approves) or `guided` (the agent drafts, the owner finishes) |

- **MCP Inspector:** `npx @modelcontextprotocol/inspector`, transport "Streamable HTTP", URL
  `http://localhost:3000/mcp`, header `Authorization: Bearer <token>`.
- **Claude Code:** `claude mcp add --transport http umkmall-pos http://localhost:3000/mcp --header "Authorization: Bearer <token>"`.

A tool answers JSON as text. A refusal is `isError: true` with one Indonesian sentence the agent can read back to the
owner (the route's own message and field errors); a fault is always the same generic sentence, never details.

## 3. Registry, usage and provenance

- **Registry:** every tool in `tools/list` carries `_meta["umkmall/registry"]`: `scope` (`pos.read` | `pos.write`),
  `modes` (`agentic`, and `guided` for writes), `suits` (which UMKMall goal or tool it serves), `manualPath` (where
  the owner does it by hand in pos-web: the hand-over path when they say no or prefer to do it themselves),
  `connection: "UMKMall POS"`, `coinCost: 0` (coins are off) and `serves` (V3-05): the ids of the New Teman AI
  solutions the tool serves (`V3_SOLUTIONS` in `src/agent/tools.ts`: `target-bisnis`, `rapor-goal`, `asisten`,
  `hasil-saya`, `hpp`, `catatan-keuangan`, `upgrade-foto-produk`, `konten-feed-9-kotak`, `kemasan-siap-jual`,
  `latihan-chat`, `cek-chat`, `balasan-siap-pakai`, `caption-writer`), so V3 wires a tool to a goal or an assistant
  by id.
- **Limits:** at most 300 `/mcp` requests per store per minute (429 with an Indonesian sentence).
- **Usage:** every call is recorded in `pos.agent_tool_calls` (kept 180 days): tool, outcome (`ok`, `preview`, `refused`), the four
  context headers, the consent, the user acted for, the ids a write created and the duration. Never the input or the
  answer. Read it with `agent_activity` (or `GET /agent/activity` as the owner).
- **Provenance:** every confirmed write answers `provenance`: `source: "umkmall-pos"`, `tool`, `by: "agent"`,
  `actorId`, `goalRef`, `assistantRef`, `runRef`, `consentRef`, `at`. Hasil Saya and Rapor Goal can keep it as the
  result's source.

## 4. Write rules

Every write tool takes `idempotencyKey` (8 to 100 of `A-Z a-z 0-9 : . _ -`, required) and `confirm`, and needs the
`pos.write` scope.

- Without `confirm: true` it answers a preview (`preview: true` and what would change) and writes nothing. Show the
  preview to the owner, then call again with `confirm: true` and the same key.
- With `confirm: true` it runs once per key: a retry with the same key and input answers the first result; the same
  key with another input is refused ("sudah dipakai").
- A write the POS refused (a 4xx: bad input, a missing category) frees the key for a corrected retry. A write whose
  answer was lost (no answer or a 5xx) keeps the key and answers "belum pasti". For `record_sale` and
  `record_receivable_payment` send it again with the **same** key: the tool replays the lost call (the exact body it
  sent) under the route's own idempotency key, which answers the first result and never records twice; never use a
  new key there. For the other writes check the catalog first, and use a new key only if it is really not there.
  Keys expire after 7 days. The stored answer keeps no phone, address or customer name (`memberName`, a member's
  `name`): a replay answers without them; read them again with `search_members` if needed.
- **The agent never changes an existing product** (owner ruling 24 Nov 2026: no price change, no void, no drawer cash):
  it creates categories and products with one base price, and HPP imports create new SKUs only. Price changes are the
  owner's, in the POS.
- Money is integer rupiah. The server validates every price.

## 5. Tools

### `business_context`
The business layer of New Teman AI context: `store` (name, business type, address), `categories`, `productCount`,
`thisMonth` (the dashboard for this month) and `profile` (`GET /insights/business-profile`, V3-04):
`bestSellers90Days` (top 5 by sales), `priceRange` (lowest, median, highest selling price of active sellable
products), `busiestHours30Days` (top 3 hours by orders), `revenueLast30Days` as a band (`band`, `label`: never the
figure), `salesDaysLast30Days`, `firstSaleDate`. Read it at the start of a session and before a Target Bisnis
assessment instead of asking the owner what the POS already knows.

### `search_products`
Catalog search. In: `q?`, `sku?` (exact, e.g. `UMK-<ref>`), `categoryId?`, `stock?` (`low` | `out`), `type?` (`product` | `service` | `non_stock` | `ingredient`: the
ingredients a recipe can use), `page?`, `perPage?` (1 to 100). Out: the `GET /catalog/products` page (price, unit, units and tiers, `stock` null for
non-stock items, `costPrice`).

### `get_product`
In: `productId` (uuid). Out: `GET /catalog/products/:id`.

### `get_product_stock`
In: `productId` (uuid). Out: `GET /stock/products/:id` (on hand and FIFO batches with unit cost).

### `list_categories`
Out: `GET /catalog/categories`.

### `store_summary`
In: `period?` (`today` | `week` | `month` | `year`). Out: `GET /reports/dashboard`.

### `sales_report`
In: `from`, `to` (YYYY-MM-DD, store timezone). Out: `GET /reports/sales` without the `cashier` of each line (staff
names stay in the POS). For Catatan Keuangan and the cashflow and capital templates.

### `product_report`
In: `from`, `to`. Out: `GET /reports/products` (qty in base units, sales, cost, gross profit per product).

### `product_margins`
In: `from`, `to`. Out: the products report, each row plus `averagePrice`, `averageUnitCost` (rupiah, rounded),
`marginPercent` (one decimal; null without sales) and `hppRef` (the UMKMall HPP ref of an imported product, else
null). For "planned vs actual margin" in Strategi Harga dan Profit.

### `profit_loss`
In: `period?` (`today` | `week` | `month`) or `from` and `to`. Out: `GET /reports/profit-loss` (revenue without tax,
cost of goods, gross profit, expenses by category, net profit, previous period).

### `purchasing_report`
In: `from`, `to`. Out: `GET /reports/purchasing` (received purchases per supplier and product, unit costs). Real
ingredient costs for the next HPP run.

### `agent_activity`
In: `days?` (1 to 90, default 7), `limit?` (1 to 500, default 100). Out: the store's agent calls, newest first (see
section 3).

### `hpp_product_data`
Everything UMKMall's HPP calculators need, pulled from the POS (owner direction 26 Nov 2026: UMKMall pulls the
products and does the calculation; the POS provides the data). In: `from`, `to`, `q?`, `page?`, `perPage?` (1 to 100,
default 50). Out: `products`, one row each with `sellingPrice`, `costPrice`, `units`, `priceTiers`, `stock`, `hppRef`,
`sold` (qty, sales, cost, average price and unit cost in the period) and `purchases` (qty, total, average and last
unit cost, last date: what buying it really cost); `operatingExpenses` (total and by category: fixed-cost
candidates); `period` (revenue and gross profit); paging; `purchasesTruncated` when the period's purchase lines were
more than the report shows.

A product that has a recipe (UMK-2127) also carries `recipe`: `id` (the id a `subRecipeId` takes), `yieldQty`,
`yieldUnit`, `laborCost`, `lines` (`kind`, `name`, `quantity`, `unit`, `wastePercent`, `unitCost`, `cost`,
`missingCost`, `deleted`), `batchCost`, `costPerPortion`, `fullCostPerPortion`, `missingCostIngredientIds`. A product
without a recipe has no `recipe` key: its row is exactly as before. It comes from `GET /recipes/breakdown`, the
recipe screen's own figures (no second cost calculation), and a `pos.read` consent is enough. **`cogs` is
`costPerPortion`** (ingredients, waste and packaging: variable cost). `fullCostPerPortion` ("HPP lengkap") adds the
labour per batch divided by the yield and nothing else: the POS allocates no fixed costs to products
(`fixedCostsIncluded: false`), so it is still not UMKMall's `hpp`, which adds allocated fixed costs. A line with
`missingCost: true` has an ingredient with no purchase and no manual cost: its cost counts as 0, so the totals are
too low until the owner fills it.

### `create_category`
In: `name` + write controls. Out: the created category and `provenance`.

### `create_product`
In: `name`, `categoryId`, `sellingPrice` and optionally `sku`, `unit`, `costPrice`, `type`, `lowStockThreshold`,
`barcodes` + write controls. No extra units, wholesale tiers or deactivation. A menu item made to order is `non_stock`.

### `import_hpp_products`
UMKMall HPP (Strategi Harga dan Profit, Kalkulator HPP) → new POS products: the "Pakai di POS" step. In: `products`
(1 to 50 rows of `{ ref, name, cogs, price, unit? }`) + write controls.

- `ref`: the UMKMall HPP product id (letters, digits, `-`, `_`, up to 40). The POS product gets SKU `UMK-<ref>`.
- `cogs`: the variable cost per unit (ingredients and modal). **Never send UMKMall's `hpp`**: it adds allocated fixed
  costs, which the POS books as expenses, so profit would count them twice. Rounded up to whole rupiah.
- `price`: the selling price the owner chose (else the recommended one).
- A new ref becomes a `non_stock` product in category "Dari HPP UMKMall" (created when missing): `action: "create"`,
  then `result: "created"`.
- A ref whose SKU already exists, imported before or made by hand, is left exactly as it is: `action`/`result`
  `"exists"`, with `current` (its cost and price now) next to the proposed `costPrice` and `sellingPrice`, so the
  owner can decide and change it in the POS (`manualPath`).
- A row the POS refused answers `result: "error"` with its message; a row whose answer was lost answers `"unknown"`.

### `list_payment_methods`
Out: `GET /payment-methods` (id, name, `kind`: cash, debit, credit = kasbon, wallet = QRIS toko, online).

### `list_suppliers`
Needs `pos.write` (phones and addresses). Out: `GET /suppliers`.

### `current_shift`
Needs `pos.write`. Out: `GET /shifts/current`: the owner's open shift (sales, expected cash) or `shift: null`.

### `search_members`
Needs `pos.write`. In: `q?` (name or code). Out: `GET /members/picker`.

### `list_receivables`
Needs `pos.write`. In: `memberId?`, `status?` (`open` | `settled` | `cancelled`), `q?`, `page?`, `perPage?`. Out:
`GET /receivables` (each kasbon with `rest`, the balance left).

### `open_shift`
In: `openingCash` + write controls. Opens the owner's shift. **Only when the owner asks**: the agent never opens a
shift on its own to record a sale (owner ruling 24 Nov 2026). Refused when a shift is already open. In a store
without staff it is not needed: the owner's first cash action opens the shift (UMK-2120).

### `record_sale`
In: `lines` (`productId`, `qty`, `unit?`), `memberId?`, `voucherCode?`, `paymentMethodId?` (default Tunai),
`downPayment?` (kasbon only, default 0), `note?` + write controls.

- The sale goes into the owner's open shift; with none open the tool answers "Belum ada shift yang dibuka" and records
  nothing. Exception (UMK-2120, owner decision 28 Nov 2026): in a store without active staff the sale opens the owner's
  shift itself, in the sale's transaction, with the cash counted at the last close (`GET /shifts/current` answers
  `autoOpen: true`). A cash kasbon instalment does the same.
- A line `price`, `discountPercent` or `discountAmount`, or an order `discount`, is **refused** (UMK-2069, as the
  route's 422 does for an agent): the tool answers `isError: true` with an Indonesian sentence, in the preview and
  with `confirm: true` alike, and quotes and records nothing. The sale never uses an agent's price.
- **The agent never sends a price or a discount** (an agent's `POST /sales` refuses `price` and `discount`, 422). The
  preview is the server's full quote (`POST /sales/quote` with the method: line prices with units and wholesale tiers,
  voucher discount, tax after discounts, total, cash rounding, amount due).
- The preview also says `wouldPay` (and `kasbonRest` for kasbon) and refuses a kasbon without a member or with a down
  payment that leaves nothing owed. Stock is checked at confirm only (the sale's own lock).
- On confirm the tool pays the exact amount: cash pays the amount due (rounded up to Rp100), debit and QRIS the total,
  kasbon `downPayment` (the rest becomes the member's receivable).
- Online methods are refused for an agent session by the sale itself (422 on `paymentMethodId`), not only by the tool. One payment method per sale. The route's own `Idempotency-Key` is derived from
  the agent key, so a retry with the same key is deduplicated by the tool and again by the route. The receipt names the seller "Agent UMKMall".

### `create_member`
In: `name`, `code?`, `phone?`, `address?` + write controls. Send the store's own code when known; otherwise one is
made up from the key (`AG` + 10 hex), and a collision answers 409: send a `code` then.

### `record_receivable_payment`
In: `receivableId`, `amount`, `paymentMethodId?` (default Tunai: cash goes into the owner's open shift) + write
controls. The preview shows `balanceBefore` and `balanceAfter` and refuses an amount above the balance, as the
confirm does.

### `create_supplier`
In: `name`, `phone?`, `address?` + write controls.

### `ledger_entries`
The POS's money movements for UMKMall's Catatan Keuangan, cash basis (`GET /agent/ledger`, `reports.view`). In:
`from`, `to`. Out: `entries`, each `{ id, date, direction, kind, category, label, amount, method, receiptNumber, note }`
with a stable `id` (`sale:`, `kasbon_payment:`, `refund:`, `expense:`, `cash:` + the POS row id), so a repeated pull
can be deduplicated; `totals` (in, out, net); `truncated` past 2000 entries (ask shorter periods). Kinds:

| kind | direction | What it is |
|---|---|---|
| `sale` | in | a sale paid by a non-kasbon method: the money received (paid minus change) |
| `kasbon_payment` | in | a kasbon payment, the down payment included |
| `refund` | out | money given back when a sale was voided, per payment returned |
| `expense`, `supplier_payment` | out | live (not voided) expenses and supplier payments, `category` from the POS list |
| `cash_in`, `cash_out` | in, out | drawer cash put in or taken out by hand, `category` = the reason (`tambah_modal`, `setor_bank`, `ambil_pemilik`, `lainnya`) |

A kasbon sale itself brings in no money (only its payments do). The POS categories are the POS's; UMKMall maps them
to its own (for example `ambil_pemilik` → uang pribadi, `setor_bank` → a transfer). Data only: nothing is written.
`note` is the free text the owner or a cashier typed on an expense or a drawer cash entry, passed through as it is: it
can hold anything they wrote (a name, a phone number). Treat it as the owner's data and show it only to them.
`totals` add up the entries in this answer (all of them unless `truncated`).

### `add_product_photo`
In: `productId`, `imageBase64` (JPG, PNG or WebP, at most 2 MB, no `data:` prefix) + write controls. Adds a photo to
the product (`POST /catalog/products/:id/images`), e.g. the result of Upgrade Foto Produk. **Append only**: the agent
never deletes or replaces a photo and never edits the product; the owner manages photos in the POS. The preview checks
the product and the size; the idempotency record keeps the photo's sha256, not the photo. At most 10 photos per product through
the agent (the owner can add more in the POS); the 11th answers an error on `file`. `/mcp` accepts bodies up to
3 MB for this tool (every other route keeps 100 kB).

### `stock_in`
Goods received from a supplier (UMK-2070). Needs `pos.write`. In: `supplierId`, `lines` (1 to 200, one per product:
`productId`, `qty` 1 to 100,000, `unitCost` 0 to Rp1,000,000,000: what the store paid per unit, whole rupiah),
`paymentMethod?`, `note?` + write controls. One route, `POST /purchasing/orders/stock-in` with an `Idempotency-Key`:
the purchase is written and approved in one transaction (stock in at those costs, FIFO), once per key; a retry with
the same key answers the first purchase, another body under the key is 422. The agent cannot create a draft purchase
nor approve one (`POST /purchasing/orders` and `/approve` are not agent routes). Only stock-tracked products
(`type: product`); a cost never changes a selling price. The preview checks the same bounds and shows each product's
`stockBefore` and `stockAfter`. After a lost answer send it again with the same key.

### `create_recipe`
A recipe for a NEW product (UMK-2127). Needs `pos.write`. In: exactly one of `newProduct` (`name`, `categoryId`,
`sellingPrice`, `unit?`, `type?` `non_stock` | `product`) or `productId`; `yieldQty` (portions one batch makes),
`yieldUnit?`, `laborCost?` (rupiah per batch), `note?`, `lines` (1 to 100 of `{ ingredientId | subRecipeId, quantity,
wastePercent? }`) + write controls. `ingredientId` is a product of type `ingredient` (`search_products` with
`type: "ingredient"`; the owner creates ingredients in the POS, the agent does not: they are costed by purchases or a
manual cost); `subRecipeId` is a recipe id from `hpp_product_data`; `quantity` is in base units (gram, ml, pcs) or
portions of the sub-recipe. **Packaging (plastic, box, sticker) is an ordinary ingredient line.**

- `newProduct`: the product is made with a SKU from the key (`RC-<12 hex>`) and **no cost price**, then the recipe
  (`POST /catalog/products`, `POST /recipes` as the agent). Preview without `confirm` checks every line against the
  store and writes nothing; once per `idempotencyKey`. If the recipe is refused after the product was made (422) the
  answer says so; fix the lines and send again with the SAME key: the product of the first try is reused, never made
  twice. `sellingPrice` is a whole rupiah amount of **at least Rp1** (the catalog refuses Rp0, so a
  product is never made active at Rp0); refused in the preview too. The first try of a key can leave the product
  without a recipe and free the key: the retry must carry the SAME product (name, category, price, unit, type),
  else it is refused as another request (422 "Kunci idempotensi ini sudah dipakai…") and no product is made.
  Out: `productId`, the `recipe` (cost per portion and "HPP lengkap" as the recipe screen shows them) and
  `provenance`.
- `productId` of an existing product: **a draft only** (`draft: true`, `written: false`, the checked recipe and the
  product's current cost and price). The agent never changes an existing product; the owner enters it in the POS.
- The agent never sets `costPrice` (not an input) and never applies a recipe cost: "Pakai sebagai harga modal"
  (`POST /recipes/:id/apply-cost`) is not an agent route, and no selling price changes.
- Refused with the route's own message: unknown or other-store ingredient or sub-recipe (404), a product that is not
  an ingredient, a cycle or a sub-recipe nest deeper than the limit, waste above the limit, a cost above Rp1 trillion.

### `goal_outcome`
Real orders before and after a goal, for Rapor Goal (V3: reach is not orders). `GET /insights/goal-outcome`,
`reports.view`. In: `beforeFrom`, `beforeTo`, `afterFrom`, `afterTo` (YYYY-MM-DD store days; each window at most
366 days, the before window ends before the after one starts), optional `productIds` (up to 50 ids: the products the
goal promoted) or `categoryId`, and optional `voucherCode` (a campaign voucher, matched without case). Out: `before`
and `after`, each `{ from, to, days, orders, revenue, averageOrder, itemsSold, customers, newCustomers,
returningCustomers, ordersWithoutCustomer, perDay: { orders, revenue, itemsSold } }`; `change` (percent, one
decimal, of the per-day figures, the average order and customers; null when the before figure is 0); `counts` (the
rule in a sentence); `unknowns` (Indonesian sentences: sales outside the POS, cause is not proven, a window still
running, windows of different length, orders without a customer). Put `unknowns` in the report beside the numbers.

- Completed sales only, by `paid_at`; a voided sale is left out of both windows (so a later void lowers the window
  it was sold in). Revenue is `total - tax` (after every discount); with a product or category scope it is the
  matching lines net of their line discounts, and `orders` counts sales with at least one matching line.
- A customer is new when the window holds their first completed sale at the store. Only sales that name a customer
  count towards customers.
- A product or category id of another store matches nothing (zero); it is never echoed as found.

### `business_alerts`
What needs the owner today (`GET /insights/alerts`, `reports.view`), for "apa yang perlu saya urus hari ini" and
for nudges (pull only: the POS pushes nothing yet). Out: `date` (store day), `total` (alerts that are not `info`),
`alerts`: each `{ kind, severity (high | medium | info), count, message, items }`. Kinds, only when they hold:

| kind | items |
|---|---|
| `stock_out`, `stock_low` | `productId`, `name`, `onHand`, `threshold`, `unit` (the dashboard's low-stock rule) |
| `expiring` | stock expiring within 7 days or past its date (the dashboard's rule), `high` when one is past |
| `cost_rise` | recipe cost per portion 5% or more above the stored cost price (UMK-2126): costs, price, `risePercent` |
| `kasbon_overdue` | `receivableId`, `rest`, `dueDate`, `daysLate`: never the customer's name or phone |
| `shift_left_open` | `shiftId`, `openedOn`: a till session opened on an earlier store day and not closed |
| `awaiting_payment` | none: the count of sales still waiting for a payment |
| `daily_target` | `target`, `today`, `percent` (`info`; only when the owner set a target; `count` 0 once reached) |

At most 10 items per kind; `count` counts them all.

### `promo_candidates`
Products worth promoting, best first (`GET /insights/promo-candidates`, `reports.view`), before Konten Feed 9 Kotak,
the caption writer or Upgrade Foto Produk picks products. In: `limit?` (1 to 50, default 10). Out: `windowDays` (30),
`rule`, `total`, `rows`: `{ productId, name, sku, category, sellingPrice, unitCost, marginPercent, soldLast30Days,
salesLast30Days, trend (up | down | flat: the last 15 days against the 15 before), onHand (null when not
stock-tracked), hasPhoto, score, reasons }` (`reasons`: Indonesian sentences to show the owner).

- Left out: products sold at a loss (margin 0 or less), out of stock, without a price or awaiting one, inactive,
  deleted, and ingredients.
- `unitCost` is the average cost of what sold in the 30 days, else the stored cost price, else null (margin
  unknown, said in `reasons`).
- `score` adds the margin (capped at 80, 15 when unknown), 15 for any sale in the window, 10 for a rising trend, 10
  for comfortable stock (more than twice the low-stock threshold, or not tracked) and 5 for a photo.

### `create_voucher`
A NEW voucher for a promotion (V3-07, `POST /vouchers/agent`, `vouchers.manage` from `pos.write`). In: `name`,
`code` (no spaces, stored upper case, unique per store: 409 otherwise), `type` (`percentage` | `flat`), `nominal`,
`kuota` (1 to 10000), `startDate`, `expired` (store days), `minimalBuying?`, plus `confirm` and `idempotencyKey`.
Out: the voucher as `POST /vouchers` answers it.

- At most 30% off: a percentage voucher up to 30; a flat one only with `minimalBuying`, and `nominal` at most 30% of
  it. It starts on the store's today or later and runs at most 92 days. A breach answers 422 on its field.
- The agent never changes or deletes a voucher: `PATCH` and `DELETE /vouchers/:id` are not agent routes.
- The preview checks the same limits (except the start date against today, checked on confirm) and shows the
  discount on a sample purchase (`example`).

### `voucher_report`
How vouchers did (V3-07, `GET /insights/vouchers`, `reports.view`). In: `from`, `to` (store days), `code?`. Out:
`from`, `to`, `totals { uses, discountGiven, revenue }`, `vouchers`: `{ id, code, name, type, nominal, minimalBuying,
startDate, expired, kuotaLeft, deleted, uses, discountGiven, revenue, averageOrder }`, most used first, and
`unknowns`. Completed sales only, by paid date; revenue is without tax. A deleted voucher shows only when it was used
in the window.

### `business_health`
In: `months?` (`6` | `12` | `all`, default 12; statuses always read the last 12 complete months). Out: `GET /reports/business-health`: `overall` and seven `metrics` (key, label,
status `healthy` | `attention` | `fix` | `not_enough_data` | `not_applicable`, `basis` official or POS rule,
`valueBps`), `monthly` rows (revenue without tax, cost, gross and net profit, open days with a sale), `stock`,
`kasbon` (remaining, OJK kolektibilitas buckets, average days to pay; no names), `recording`, `dataQuality` and
`position`. The thresholds and their sources are in `src/business-health/standard.ts`. A status is for the owner and
is never a credit score (POJK 29/2024). For Rapor goal and Catatan Keuangan.

### `business_health_pdf`
The "Rapor usaha" PDF for a bank or lender (`GET /reports/business-health/pdf`, owner or agent session only; an admin
gets 403). In: `months?` as in `business_health`. Out: `filename`, `mimeType` (`application/pdf`), `bytes`, `sha256`,
`documentId`, `sealed`, `base64`. The file is PDF/A-3b, Indonesian with English, in SAK EMKM order, with the same
figures attached as `rapor-usaha.json` and `laba-rugi.csv`, and sealed (PKCS#7 detached, SHA-256) when the server has
`POS_PDF_SEAL_P12`. The seal shows the file came from the POS unchanged; it is not an audit. No customer name or phone.
The agent hands the file to the owner and never sends it anywhere itself (no share tool).

## 6. Not yet

Online payment methods through the agent; supplier payments and expenses "outside the drawer"; stock count drafts
(rest of UMK-1980); the full scripted end-to-end run (rest of UMK-1982).
