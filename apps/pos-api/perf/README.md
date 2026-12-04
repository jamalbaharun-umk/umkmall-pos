# pos-api load test and query audit

LOCAL ONLY. A reproducible way to fill a database with a realistic volume, load pos-api's important routes and read
the plans of the slow queries. Plan: `docs/plans/2026-12-04-003-feat-umk-1924-u5-query-performance-plan.md`.

## What is in it

- `seed.sql`: one big store (10 000 products, 150 000 sales over a year, about 3.5 lines each, 3 000 members, kasbon,
  ~300 audit rows a day, expenses) and 60 ordinary stores (400 products, 8 000 sales each). In all: 630 000 sales,
  2.2 million sale lines and as many stock movements, 1.5 GB. Sizes are psql variables (`-v big_sales=…`).
- `run.mjs`: signs in to the big store with the dev sign-in, opens a shift, then runs each scenario with N workers in a
  closed loop for D seconds and prints requests per second and p50/p95/p99. Scenarios: checkout (`POST /sales`),
  quote, product search, list and low-stock filter, barcode scan, dashboard and its widgets, sales history and search,
  the sales, products, unsold and profit-and-loss reports, members, kasbon list and reports, shifts, audit log,
  expenses, summaries. No dependency: Node 22's `fetch`.
- `results/before.json`, `results/after.json`: the runs behind the table below.

## How to run it

```bash
# From apps/pos-api. A migrated database of its own (the test setup migrates PGTEST_DB; any suite will do).
PGTEST_DB=pos_perf npx jest test/db.e2e-spec.ts
PGPASSWORD=pos psql -h localhost -p 5544 -U pos -d pos_perf -f perf/seed.sql      # ~6 min; prints the big store's user id
PGPASSWORD=pos psql -h localhost -p 5544 -U pos -d pos_perf -c "alter database pos_perf set statement_timeout = '20s'"

npm run build
NODE_ENV=development PORT=3300 DATABASE_URL=postgres://pos_app:<key>@localhost:5544/pos_perf \
  POS_SESSION_SECRET=<32+ chars> UMKMALL_WEB_URL=http://127.0.0.1:9 POS_SERVICE_KEY=<16+ chars> node dist/main.js

node perf/run.mjs --user <big store user id> --concurrency 10 --duration 10 --out perf/results/mine.json
```

`<key>` is the local pos_app password the test setup sets (`PGTEST_APP_KEY` in `test/support/env.ts`). The statement
timeout keeps a query that never ends from loading the scenarios after it; `--timeout` does the same on the client.

To read plans, preload `pg_stat_statements,auto_explain` with `auto_explain.log_min_duration = '30ms'` and
`auto_explain.log_analyze = on`, run a scenario once (`--concurrency 1 --duration 1 --only <name>`) and read the
Postgres log.

## Results (2026-12-04, 4 vCPU container, Postgres 16, 10 workers, 10 s each)

| Scenario | req/s before | req/s after | p95 before | p95 after |
| --- | ---: | ---: | ---: | ---: |
| Tidak laku 30 hari (dashboard card) | 0 (timeout) | 16 | > 20 s | 764 ms |
| Laporan tidak laku | 0 (timeout) | 14 | > 20 s | 842 ms |
| Dashboard overview widget | 16 | 310 | 792 ms | 45 ms |
| Sales history search | 34 | 267 | 451 ms | 56 ms |
| Sales report, 30 days | 4 | 8 | 3 047 ms | 1 631 ms |
| Products report, 30 days | 9 | 16 | 1 577 ms | 864 ms |
| Profit and loss, 30 days | 16 | 31 | 1 015 ms | 430 ms |
| Product list | 31 | 78 | 417 ms | 181 ms |
| Product list, low stock | 18 | 34 | 653 ms | 378 ms |
| Product search (till) | 29 | 39 | 457 ms | 319 ms |
| Kasbon summary / aging | 27 / 25 | 69 / 60 | 459 / 510 ms | 200 / 224 ms |
| Kasbon list | 11 | 14 | 1 414 ms | 824 ms |
| Shift list | 36 | 77 | 352 ms | 195 ms |
| Customer summary | 17 | 30 | 717 ms | 452 ms |
| Checkout (`POST /sales`) | 98 | 76 to 98 | 142 ms | 150 to 216 ms |

Checkout varies between runs by as much with the new indexes as without them (82, 98 / 84, 84 req/s in back-to-back
runs), so the indexes cost it nothing measurable. Ten workers on ONE store serialize on the store's receipt counter,
which is by design (receipt numbers without gaps); one till rings a sale in 15 to 25 ms.

## Report pages in SQL (2026-12-04, after PR 262)

The report tables page on the server (design 71). Reading the page with LIMIT/OFFSET instead of building the whole
report and slicing it changes little by itself: what costs is the totals, which must still read every line of the range
to stay exact. The sales report now reads its lines in two passes instead of four (one per person serves the cashier
picker, the quantity total, the row count and the cashier names), and a page answers 20 rows instead of up to 5 000.
Same container, 10 workers, 10 s, two runs after (`perf/results/paging-before.json`, `paging-after-1.json`,
`paging-after-2.json`):

| Scenario | req/s before | req/s after | p95 before | p95 after |
| --- | ---: | ---: | ---: | ---: |
| Sales report, a page of 30 days | 6 | 9 | 2 003 ms | 1 365 to 1 553 ms |
| Sales report, whole (agent, PDF) | 6 | 8 | 2 683 ms | 1 613 to 1 729 ms |
| Products report, a page of 30 days | 13 | 15 to 17 | 1 146 ms | 905 to 968 ms |
| Laporan kasir, a page of 90 days | 61 | 51 to 64 | 206 ms | 220 to 291 ms |
| Laporan kasbon, a page | 32 | 31 to 36 | 391 ms | 352 to 420 ms |

The kasir and kasbon pages were already cheap and stay within run-to-run noise. The seed has no purchases, so the
purchasing page measures only the request itself (about 800 req/s). The sales report's remaining cost is its figures over
57 000 lines a month (see "Left as it is").

## What was slow and why

1. **JIT compilation** (the biggest single cost). Postgres compiles a query when its estimated cost passes
   `jit_above_cost`. Short queries with rough estimates (a `generate_series` of 7 days estimated at 1 000 rows, four
   correlated sums over 10 000 products) crossed it and spent 50 to 270 ms compiling a query that runs in 5 ms. pos-api
   and payment-api now open their connections with `jit=off`. Dashboard overview: 252 ms → 7 ms alone.
2. **No index from a product to its sale lines.** "Tidak laku 30 hari" asks each unsold product's last sale; without
   `sale_lines (tenant_id, product_id)` each one scanned 2.2 million lines and the card never answered.
3. **Report lines read by sale id alone.** `sale_lines (sale_id)` exists, but the planner preferred a scan of every
   store's lines (2.2 million) to 13 000 index lookups. The composite FK index `sale_lines (tenant_id, sale_id)` turns it
   into a nested loop: sales report lines 290 ms → 79 ms (167 ms with only the old index).
4. **A shift's sales read through the store's index.** The shift list's cash-sale count combined `sales (shift_id)` with
   the store's 150 000 sales in a BitmapAnd per shift. `sales (tenant_id, shift_id)`: 150 ms → 31 ms.
5. **A member's sales.** New vs returning customers (customer summary, promo results) read every sale of the store.
   `sales (tenant_id, member_id) where member_id is not null`: 99 ms → 66 ms.
6. **Kasbon reports hashed every sale of the store** to find the receipt number of 7 500 kasbon. The lookup is now a
   lateral primary-key read (`offset 0` keeps the planner from turning it back into the join): 176 ms → 59 ms. The kasbon
   list joins sales and members on the composite keys, so only the store's rows are read.
7. **Product list chip counts** ran four correlated sums of the batches per product. One lateral sum per product now
   answers low, out and expiring together.

## Left as it is (worth a decision later)

- `GET /sales` without a date sums every receipt of the store for the summary (65 ms at 150 000 sales). The history
  screen now asks the last 30 store days unless a date or a search is given (`historyRange` in pos-web).
- The sales report still reads every line of the range (57 000 lines a month here): 180 ms alone, more under load. A
  daily summary table would make it constant, at the cost of a second source of truth.
- Production Postgres on SSD usually runs with `random_page_cost = 1.1`; with it the planner picks the index plans above
  by itself even without some of the rewrites. Worth setting per environment (a database setting, not the app's).
- The new indexes are created by a normal migration (`CREATE INDEX`, which blocks writes to `sales` and `sale_lines`
  while it builds: about 3 s for 630 000 sales here). Nothing is deployed yet; once a big database exists, build such
  indexes `CONCURRENTLY` by hand before the migration runs.
