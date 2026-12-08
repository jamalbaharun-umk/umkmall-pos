# U5: business health report ("Kesehatan usaha") for owners, later for lenders

Requested by the owner on 2026-12-08. Full plan, standards and sources (Indonesian):
[Plan: Rapor kesehatan usaha](https://claude.ai/artifact/SLYsRPAvrroXfsDU25XvY7). This file is the repo copy of its
engineering parts. Status: **built** (design 72, owner approved 2026-12-08): API, agent tools `business_health` and `business_health_pdf`, page, dashboard card, closed days, CSV and the bank PDF (U4, PDF/A-3b, sealed when `POS_PDF_SEAL_P12` is set). Not yet: sharing with a lender (level 2) and a PSrE seal.

## Goal

Two levels on one page, one set of figure definitions, one PDF and one agent tool:

1. **Level 1, owner (build now).** A page of its own, **Kesehatan usaha** (`/kesehatan-usaha`, one line in `nav.ts`,
   Laporan group), with every metric, and a **dashboard card** with the summary. Each metric gets a status
   (Sehat, Perlu perhatian, Bahaya) against one written standard. Data never leaves the store; no consent needed.
2. **Level 2, lenders (later).** Starts only when three gates open: at least 6 months of real sales (KUR Mikro's
   minimum business age), live Xendit QRIS (UMK-1977), and an agreement with a bank, BPR or an OJK-licensed
   alternative credit scorer (POJK 29/2024). Adds recorded consent, a PSrE-certified seal and a "Bagikan rapor ini"
   button on the same page.

## Metrics (level 1)

All figures reuse existing definitions: dated by `sales.paid_at`, `FINAL_SALE_STATUSES` only, voids as reversals on
the void day, integer rupiah, tenant from the session.

| Metric | Formula | Existing source |
| --- | --- | --- |
| Net sales | Σ sale totals − tax | `ProfitLossService` `revenue` |
| Gross profit | net sales − cost of goods sold | `ReportsService` metrics `grossProfit` |
| Profit after store costs | gross profit − shrinkage − expenses | `ProfitLossService` `netProfit` |
| Margin per product | (product net sales − cost) ÷ product net sales | product report |
| Inventory turnover | yearly COGS ÷ average of month-start and month-end inventory value | FIFO batches |
| Days of inventory | 365 ÷ turnover | derived |
| Dead stock 30/60/90 days | batch value of stocked products with no sale in the window | `ReportsService.unsold` |
| Overdue kasbon | remaining kasbon past its due date | receivables report, aging |
| Average days to pay | value-weighted days from kasbon date to settled, for kasbon settled in the period | `receivables` + `receivable_payments` |
| Recording days | store days with ≥ 1 final sale ÷ calendar days since the store started | `sales.paid_at`, Asia/Jakarta |
| Data quality | non-cash share, voids/refunds, manual prices, sales without cost (`costMissing`), history length | existing tables |

Status thresholds (proposal, owner decision K1) live in one code constant with a definitions version, printed in
the PDF notes and shared by the page, the dashboard, the PDF and the agent. Margin is compared with the store's own
12-month average, not a fixed number. A status is for the owner and is never a credit score: credit scoring is a
licensed activity under POJK 29/2024.

No new table for the figures. If month-start inventory value cannot be rebuilt fast enough for 12 months, U2 may add
one monthly summary table after a measured performance test.

## Bank-ready PDF (from level 1)

- PDF/A-3b (ISO 19005-3) with embedded fonts, XMP metadata, and attached `rapor-usaha.json` and `rapor-usaha.csv`
  (ISO 8601 dates, IDR integers). pdfkit supports PDF/A-3b since 0.14.
- Sections in SAK EMKM order: identity, profit and loss by month, "Ringkasan posisi dari catatan POS" (store cash,
  inventory at FIFO cost, kasbon receivable, supplier payable; never called a balance sheet), business indicators,
  data quality, notes (basis, FIFO, void treatment, tax held for remittance, every definition).
- Indonesian labels first, English below. Footer on every page: document number, "Halaman x dari y",
  "Disusun otomatis dari catatan POS oleh pemilik toko. Tidak diaudit."
- PAdES B-B seal with a POS server key (env secret) so any change is detected; level 2 replaces it with a PSrE
  certificate and timestamp (B-LT) plus a verification QR.

## Agent

`business_health` (`pos.read`, `GET /reports/business-health?months=6|12`) and `business_health_pdf` (`pos.read`,
`GET /reports/business-health/pdf`, the same PDF as an MCP attachment, max 3 MB). Both `@AgentRoute()`, pinned in
`src/guards.spec.ts`, in `AGENT_TOOL_NAMES`, the registry and `docs/agent-integration.md`. No customer names. No
share tool, ever: sharing (level 2) is the owner's in-app consent after a fresh sign-in.

## Units

| Unit | Scope | Definition of Done |
| --- | --- | --- |
| U1 Design | page, dashboard card, PDF; desktop and phone | [manual] all personas approve; [manual] owner decides K1–K6 |
| U2 API | `GET /reports/business-health`, `/summary`, thresholds constant | [test] figures equal profit-loss, product and kasbon reports for the same period; [test] cross-tenant; [test] 403 without `reports.view`; [test] awaiting and cancelled sales excluded; [cmd] 12-month query < 1 s on generated data |
| U3 Page and dashboard | `/kesehatan-usaha`, `nav.ts` line, dashboard card | [qa] 375 and 1280 px; [qa] loading, empty, error, under-3-months states; [test] ActionRow and tap-target guards green |
| U4 PDF | PDF/A-3b, attachments, bilingual, PAdES seal | [cmd] veraPDF passes PDF/A-3b; [test] seal valid, broken after one changed byte; [test] PDF figures equal the API |
| U5 Agent | two read tools | [test] agent e2e compares names, registry, docs; [test] no customer names |
| U6 Test data and release | 12-month data generator, browser QA, persona round, README | [qa] persona round with zero findings; [manual] README feature rows with UMKM and UMKMall use cases |
| U7 Consent (level 2) | `business_report_shares` table, share screen, audit events | [test] 403 without fresh sign-in; [test] purge deletes rows; [test] RLS on |
| U8 PSrE seal (level 2) | certified seal, timestamp, verification page | [manual] verified in Adobe and on the page |
| U9 Partner API (level 2) | time-limited token from a consent | [test] expired and revoked tokens refused |

## Owner decisions

K1 status thresholds · K2 visibility (`reports.view`) · K3 server-key seal at level 1 · K4 optional NIB field in
Profil toko · K5 bilingual PDF · K6 names: "Kesehatan usaha" (menu, dashboard), "Rapor usaha" (PDF).
