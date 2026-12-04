-- LOCAL ONLY. Fills a migrated `pos` schema with a realistic multi-store volume for EXPLAIN ANALYZE and the load test
-- (perf/README.md). Never run against a shared or production database: it inserts thousands of stores.
--
-- Shape (defaults, override with psql -v): one big store (the one the load test signs in to) and :small_stores
-- ordinary ones, a year of history each.
--   big store:   :big_products products, :big_sales sales (~3.3 lines each), :big_members members, an audit trail
--   small store: :small_products products, :small_sales sales, :small_members members
-- The big store's user id is printed at the end; perf/run.mjs signs in with it.
\set ON_ERROR_STOP on
\if :{?big_products} \else \set big_products 10000 \endif
\if :{?big_sales} \else \set big_sales 150000 \endif
\if :{?big_members} \else \set big_members 3000 \endif
\if :{?small_stores} \else \set small_stores 60 \endif
\if :{?small_products} \else \set small_products 400 \endif
\if :{?small_sales} \else \set small_sales 8000 \endif
\if :{?small_members} \else \set small_members 150 \endif

set search_path = pos, public;
select setseed(0.42);

begin;

create temp table seed_store as
select gen_random_uuid() as user_id, gen_random_uuid() as tenant_id, s = 0 as big,
  case when s = 0 then :big_products else :small_products end as n_products,
  case when s = 0 then :big_sales else :small_sales end as n_sales,
  case when s = 0 then :big_members else :small_members end as n_members
from generate_series(0, :small_stores) s;

insert into public.users (id) select user_id from seed_store;
insert into tenants (id, user_id, created_at) select tenant_id, user_id, now() - interval '400 days' from seed_store;

insert into payment_methods (tenant_id, name, is_cash, is_debit, is_credit, is_wallet)
select tenant_id, m.name, m.cash, m.debit, m.credit, m.wallet from seed_store,
  (values ('Tunai', true, false, false, false), ('Debit', false, true, false, false),
          ('Kasbon', false, false, true, false), ('QRIS toko', false, false, false, true))
    as m(name, cash, debit, credit, wallet);

create temp table seed_category as
select tenant_id, gen_random_uuid() as id, c as idx from seed_store, generate_series(1, 20) c;
insert into categories (id, tenant_id, name) select id, tenant_id, 'Kategori ' || idx from seed_category;

-- Products: price 1.000 to 200.000 in steps of 500, cost 70 %.
create temp table seed_product as
select st.tenant_id, gen_random_uuid() as id, p as idx,
  (select id from seed_category c where c.tenant_id = st.tenant_id and c.idx = 1 + (p % 20)) as category_id,
  (2 + floor(random() * 398))::bigint * 500 as price
from seed_store st, generate_series(1, st.n_products) p;
create index on seed_product (tenant_id, idx);
analyze seed_product;

insert into products (id, tenant_id, category_id, name, sku, cost_price, selling_price, low_stock_threshold, created_at)
select id, tenant_id, category_id,
  (array['Kopi','Teh','Gula','Beras','Sabun','Mie','Susu','Roti','Minyak','Kecap','Saus','Air'])[1 + idx % 12]
    || ' ' || (array['Kapal','Melati','Sedap','Indah','Jaya','Makmur','Sari','Murni'])[1 + (idx / 12) % 8]
    || ' ' || idx,
  'SKU-' || idx, price * 7 / 10, price, 5, now() - interval '400 days'
from seed_product;

insert into product_barcodes (tenant_id, product_id, code)
select tenant_id, id, '899' || lpad(idx::text, 10, '0') from seed_product;

-- One opening batch per product.
create temp table seed_batch as select tenant_id, id as product_id, gen_random_uuid() as id, price * 7 / 10 as cost from seed_product;
insert into stock_batches (id, tenant_id, product_id, qty_initial, qty_remaining, unit_cost, received_at, source)
select id, tenant_id, product_id, 100000, 100000 - (random() * 2000)::int, cost, now() - interval '400 days', 'opening'
from seed_batch;
create index on seed_batch (product_id);
analyze seed_batch;

create temp table seed_member as
select st.tenant_id, gen_random_uuid() as id, m as idx from seed_store st, generate_series(1, st.n_members) m;
create index on seed_member (tenant_id, idx);
analyze seed_member;
insert into members (id, tenant_id, name, code, phone, created_at)
select id, tenant_id,
  (array['Budi','Siti','Agus','Dewi','Rina','Joko','Wati','Andi','Sri','Eko'])[1 + idx % 10] || ' ' || idx,
  'M-' || idx, '0812' || lpad(idx::text, 8, '0'), now() - interval '390 days'
from seed_member;

-- One closed shift per store day for the last 365 days (opened 07:50, closed 21:10 Asia/Jakarta).
create temp table seed_shift as
select st.tenant_id, st.user_id, gen_random_uuid() as id, d as day,
  (date_trunc('day', now() at time zone 'Asia/Jakarta') - (365 - d) * interval '1 day') at time zone 'Asia/Jakarta' as day_start
from seed_store st, generate_series(0, 364) d;
create index on seed_shift (tenant_id, day);
analyze seed_shift;
insert into shifts (id, tenant_id, actor_id, actor_kind, opening_cash, opened_at, closed_at, counted_cash, expected_cash, cash_sales, sales_count)
select id, tenant_id, user_id, 'owner', 200000, day_start + interval '7 hours 50 minutes',
  day_start + interval '21 hours 10 minutes', 200000, 200000, 0, 0
from seed_shift;

-- Sales spread evenly over the year, 08:00 to 21:00 store time; numbers follow time. 85 % cash, 7 % debit,
-- 5 % kasbon to a member, 3 % store QRIS. 20 % of the others name a member.
create temp table seed_sale as
select st.tenant_id, st.user_id, gen_random_uuid() as id, s as number,
  floor((s - 1)::numeric * 365 / st.n_sales)::int as day,
  ((s - 1)::numeric * 365 / st.n_sales) - floor((s - 1)::numeric * 365 / st.n_sales) as frac,
  random() as r_method, random() as r_member, st.n_members
from seed_store st, generate_series(1, st.n_sales) s;
alter table seed_sale add column created_at timestamptz, add column shift_id uuid, add column method text, add column member_id uuid;
update seed_sale x set
  created_at = sh.day_start + interval '8 hours' + x.frac * interval '13 hours',
  shift_id = sh.id,
  method = case when x.r_method < 0.85 then 'Tunai' when x.r_method < 0.92 then 'Debit'
                when x.r_method < 0.97 then 'Kasbon' else 'QRIS toko' end
from seed_shift sh where sh.tenant_id = x.tenant_id and sh.day = x.day;
update seed_sale x set member_id = m.id
from seed_member m
where m.tenant_id = x.tenant_id and (x.method = 'Kasbon' or x.r_member < 0.2)
  and m.idx = 1 + floor(power(x.r_member * 5 - floor(x.r_member * 5), 2) * x.n_members)::int;
create index on seed_sale (id);
analyze seed_sale;

-- Lines: 1 to 6 per sale, popular products sold far more often (power law).
create temp table seed_line as
select s.tenant_id, s.id as sale_id, p.id as product_id, p.idx, p.price, g.qty, s.created_at, s.user_id
from seed_sale s
join seed_store st on st.tenant_id = s.tenant_id
cross join lateral (
  select 1 + floor(power(random(), 3) * st.n_products)::int as pidx, 1 + floor(random() * 3)::int as qty
  from generate_series(1, 1 + floor(random() * 6)::int + s.number * 0)
) g
join seed_product p on p.tenant_id = s.tenant_id and p.idx = g.pidx;
analyze seed_line;

insert into sales (id, tenant_id, number, shift_id, actor_id, actor_kind, payment_method_id, idempotency_key,
  subtotal, total, paid, change, cost_total, created_at, paid_at, completed_at, member_id, status, payment_method_code)
select s.id, s.tenant_id, s.number, s.shift_id, s.user_id, 'owner', pm.id, 'seed-' || s.number,
  t.total, t.total, case when s.method = 'Kasbon' then 0 else t.total end, 0, t.cost, s.created_at, s.created_at,
  s.created_at, s.member_id, 'completed',
  case s.method when 'Tunai' then 'cash' when 'Debit' then 'edc_debit' when 'QRIS toko' then 'static_qris' end
from seed_sale s
join payment_methods pm on pm.tenant_id = s.tenant_id and pm.name = s.method
join (select sale_id, sum(price * qty) as total, sum(price * 7 / 10 * qty) as cost from seed_line group by sale_id) t
  on t.sale_id = s.id;

insert into sale_lines (tenant_id, sale_id, product_id, name, qty, list_price, unit_price, line_total, cost_total, unit)
select l.tenant_id, l.sale_id, l.product_id, 'Produk ' || l.idx, l.qty, l.price, l.price, l.price * l.qty,
  l.price * 7 / 10 * l.qty, 'PCS'
from seed_line l;

insert into stock_movements (tenant_id, product_id, batch_id, delta, reason, ref_id, actor_id, created_at)
select l.tenant_id, l.product_id, b.id, -l.qty, 'sale', l.sale_id, l.user_id, l.created_at
from seed_line l join seed_batch b on b.product_id = l.product_id;

-- Kasbon: two thirds settled in one instalment, the rest open (a quarter of those overdue).
create temp table seed_recv as
select s.tenant_id, gen_random_uuid() as id, s.id as sale_id, s.member_id, sa.total, s.created_at, s.user_id,
  random() < 0.67 as settled
from seed_sale s join sales sa on sa.id = s.id where s.method = 'Kasbon';
insert into receivables (id, tenant_id, sale_id, member_id, total, rest, due_date, last_payment_at, created_at)
select id, tenant_id, sale_id, member_id, total, case when settled then 0 else total end,
  (created_at + interval '14 days')::date, case when settled then created_at + interval '7 days' end, created_at
from seed_recv;
insert into receivable_payments (tenant_id, receivable_id, amount, payment_method_id, rest_before, actor_id, actor_kind, created_at, seq, payment_method_code)
select r.tenant_id, r.id, r.total, pm.id, r.total, r.user_id, 'owner', r.created_at + interval '7 days', 1, 'cash'
from seed_recv r join payment_methods pm on pm.tenant_id = r.tenant_id and pm.name = 'Tunai'
where r.settled;

-- Audit trail: sign-ins and shift events, ~300 a day in the big store, 10 in the others.
insert into audit_log (tenant_id, occurred_at, event, actor_id, actor_kind, target_type, target_id, details)
select sh.tenant_id, sh.day_start + interval '8 hours' + random() * interval '13 hours',
  (array['sign_in','shift_open','shift_close','drawer_cash_in','price_override'])[1 + floor(random() * 5)::int],
  sh.user_id, 'owner', 'shift', sh.id, '{}'::jsonb
from seed_shift sh join seed_store st on st.tenant_id = sh.tenant_id
cross join lateral generate_series(1, case when st.big then 300 else 10 end + (sh.day * 0)) e;

-- Expenses: about 8 a day in the big store, 1 in the others.
insert into expenses (tenant_id, kind, category, amount, expense_date, source, actor_id, actor_kind, idempotency_key, request_hash, created_at)
select sh.tenant_id, 'operational', 'lainnya', (1 + floor(random() * 200))::bigint * 1000,
  (sh.day_start at time zone 'Asia/Jakarta')::date, 'store_cash', sh.user_id, 'owner',
  'seed-' || sh.id || '-' || e, 'seed', sh.day_start + interval '12 hours'
from seed_shift sh join seed_store st on st.tenant_id = sh.tenant_id
cross join lateral generate_series(1, case when st.big then 8 else 1 end + (sh.day * 0)) e;

insert into sales_settings (tenant_id, last_sale_number) select tenant_id, n_sales from seed_store
on conflict (tenant_id) do update set last_sale_number = excluded.last_sale_number;

commit;

analyze;

select user_id as big_store_user_id, tenant_id as big_store_tenant_id from seed_store where big;
