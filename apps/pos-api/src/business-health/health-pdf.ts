import { createHash } from 'node:crypto';
import { toCsv } from '../reports/csv';
import { dateLabel, int, rp } from '../reports/pdf/format';
import { PdfBuilder, type PdfMeta } from '../reports/pdf/pdf-document';
import type { BusinessHealthService } from './business-health.service';
import { BAD_KASBON_DAYS, OLD_STOCK_DAYS, type MetricKey } from './standard';

export type HealthReport = Awaited<ReturnType<BusinessHealthService['report']>>;
export type HealthProducts = Awaited<
  ReturnType<BusinessHealthService['products']>
>;

/** On every page (design 72): who made it and that nobody audited it. */
export const NOT_AUDITED =
  'Dari catatan POS, disusun pemilik toko. Tidak diaudit. / From POS records, compiled by the owner. Unaudited.';

/** The written bands of each measure, as on the screen (Indonesian first, English after). */
const BANDS: Record<MetricKey, string> = {
  bad_kasbon:
    'Sehat di bawah 5%, Perlu perhatian 5% sampai 10%, Perlu diperbaiki di atas 10% (minimal Rp500.000 dan 3 kasbon belum lunas)',
  old_stock:
    'Sehat di bawah 5%, Perlu perhatian 5% sampai 15%, Perlu diperbaiki di atas 15% (minimal Rp1.000.000 dan 10 jenis barang)',
  net_profit:
    'Sehat untung 3 bulan berturut-turut, Perlu perhatian rugi 1 dari 3 bulan, Perlu diperbaiki rugi 2 atau 3 bulan',
  margin:
    'Dibanding rata-rata 12 bulan toko sendiri: Sehat turun kurang dari Rp3 per Rp100, Perlu perhatian Rp3 sampai Rp8, Perlu diperbaiki lebih dari Rp8 atau rugi',
  sales_trend:
    '3 bulan terakhir dibanding 3 bulan sebelumnya: Sehat turun kurang dari 5%, Perlu perhatian 5% sampai 20%, Perlu diperbaiki lebih dari 20%',
  recording_days:
    'Hari buka ada jualan: Sehat 80% atau lebih, Perlu perhatian 50% sampai 79%, Perlu diperbaiki di bawah 50%',
  record_completeness:
    'Jualan yang punya harga modal: Sehat 100%, Perlu perhatian 95% sampai 99%, Perlu diperbaiki di bawah 95%',
};

const SOURCES: Record<MetricKey, string> = {
  bad_kasbon:
    'Kolektibilitas OJK (POJK 40/2019): telat lebih dari 90 hari = macet; batas 5% kredit bermasalah Bank Indonesia',
  old_stock: 'Umur 180 hari mengikuti praktik penyisihan stok usang (IAS 2)',
  net_profit:
    'Laba rugi menurut SAK EMKM; bank menilai kemampuan bayar dari laba usaha',
  margin: 'Aturan POS, dibanding toko sendiri',
  sales_trend: 'Aturan POS',
  recording_days: 'Aturan POS; KUR Mikro meminta usaha aktif minimal 6 bulan',
  record_completeness: 'Aturan POS',
};

const STATUS_EN: Record<string, string> = {
  healthy: 'Healthy',
  attention: 'Needs attention',
  fix: 'Needs fixing',
  not_enough_data: 'Not enough data',
  not_applicable: 'Not used',
};

const pct = (bps: number | null) =>
  bps == null ? 'Belum ada' : `${(bps / 100).toFixed(1).replace('.', ',')}%`;
const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];
const monthLabel = (m: string) =>
  `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

/** Copies only the named keys, so a field added to the report later stays out of the bank file until listed here. */
function pick<T extends object, K extends keyof T>(o: T, keys: readonly K[]) {
  const out = {} as Pick<T, K>;
  for (const k of keys) out[k] = o[k];
  return out;
}

const METRIC_KEYS = [
  'key',
  'label',
  'status',
  'statusLabel',
  'basis',
  'valueBps',
  'value',
  'detail',
] as const;
const MONTH_KEYS = [
  'month',
  'from',
  'to',
  'salesCount',
  'revenue',
  'cost',
  'grossProfit',
  'shrinkage',
  'expenses',
  'netProfit',
  'marginBps',
  'recordingDays',
  'calendarDays',
  'openDays',
] as const;
const STOCK_KEYS = [
  'value',
  'items',
  'oldValue',
  'oldProducts',
  'oldDays',
  'daysOfStock',
] as const;
const KASBON_KEYS = [
  'remaining',
  'openCount',
  'late',
  'lateCount',
  'bad',
  'badCount',
  'badDays',
  'averageDaysToPay',
  'settledCount',
] as const;
const BUCKET_KEYS = [
  'current',
  'late1To90',
  'late91To120',
  'late121To180',
  'lateOver180',
] as const;
const QUALITY_KEYS = [
  'revenue',
  'salesCount',
  'manualPriceCount',
  'voidCount',
  'lineSales',
  'noCostSales',
  'windowDays',
] as const;
const METHOD_KEYS = ['cash', 'debit', 'wallet', 'online', 'kasbon'] as const;

/**
 * The figures of the report as data, for the attached JSON. Every key is named (allow-list): no customer name or
 * phone, no product name, nothing the report gains later without a decision to send it to a lender.
 */
export function healthJson(
  r: HealthReport,
  store: { name: string; ownerName: string | null },
  docId: string,
): Buffer {
  return Buffer.from(
    JSON.stringify(
      {
        schema: 'umkmall-pos/business-health',
        documentId: docId,
        definitionsVersion: r.definitionsVersion,
        currency: 'IDR',
        timezone: r.timezone,
        period: { from: r.from, to: r.to, months: r.months },
        store: { name: store.name, ownerName: store.ownerName },
        audited: false,
        creditScore: false,
        overall: r.overall,
        metrics: r.metrics.map((m) => pick(m, METRIC_KEYS)),
        monthly: r.monthly.map((m) => pick(m, MONTH_KEYS)),
        totals: pick(r.totals, [
          'revenue',
          'grossProfit',
          'netProfit',
          'marginBps',
        ]),
        stock: {
          ...pick(r.stock, STOCK_KEYS),
          aging: r.stock.aging.map((a) =>
            pick(a, ['days', 'value', 'products']),
          ),
        },
        kasbon: {
          ...pick(r.kasbon, KASBON_KEYS),
          buckets: pick(r.kasbon.buckets, BUCKET_KEYS),
        },
        recording: pick(r.recording, [
          'days',
          'openDays',
          'windowDays',
          'closedWeekdays',
        ]),
        dataQuality: {
          ...pick(r.dataQuality, QUALITY_KEYS),
          revenueByMethod: pick(r.dataQuality.revenueByMethod, METHOD_KEYS),
        },
        position: pick(r.position, [
          'asOf',
          'storeCash',
          'stock',
          'kasbon',
          'supplierDebt',
        ]),
        history: pick(r.history, [
          'firstSaleDay',
          'days',
          'enough',
          'daysUntilEnough',
          'sixMonths',
        ]),
      },
      null,
      2,
    ),
  );
}

/** The monthly income statement as CSV, the same rows as page 2. */
export function healthCsv(r: HealthReport): Buffer {
  return Buffer.from(
    toCsv(
      [
        'month',
        'revenue',
        'cost_of_goods_sold',
        'gross_profit',
        'stock_shrinkage',
        'operating_expenses',
        'net_profit',
      ],
      r.monthly.map((m) => [
        m.month,
        m.revenue,
        m.cost,
        m.grossProfit,
        m.shrinkage,
        m.expenses,
        m.netProfit,
      ]),
    ),
  );
}

/** A short, stable document number: the first 12 hex of the SHA-256 of the attached JSON's figures. */
export function documentId(r: HealthReport, tenantId: string): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        t: tenantId,
        v: r.definitionsVersion,
        from: r.from,
        to: r.to,
        m: r.monthly,
        p: r.position,
      }),
    )
    .digest('hex')
    .slice(0, 12)
    .toUpperCase();
}

/**
 * "Rapor usaha" (plan 2026-12-08-001, design 72): six parts in SAK EMKM order. Identity, income statement, the
 * position from POS records (never called a balance sheet), business indicators, how complete the records are, and
 * notes. Labels in Indonesian with English after them. No customer name or phone anywhere.
 */
export function buildHealthPdf(
  r: HealthReport,
  products: HealthProducts,
  meta: Omit<PdfMeta, 'title' | 'period'>,
  store: {
    name: string;
    ownerName: string | null;
    address: string | null;
    phone: string | null;
  },
  docId: string,
  sealed: boolean,
): PdfBuilder {
  const b = new PdfBuilder(
    {
      ...meta,
      title: 'Rapor usaha / Business report',
      period: `Periode / Period: ${dateLabel(r.from)} sampai ${dateLabel(r.to)} · Nomor dokumen / Document no. ${docId}`,
    },
    { pdfa: true, footerNote: NOT_AUDITED },
  );
  const two = (rows: [string, string][]) =>
    b.table({
      columns: [
        { label: 'Keterangan / Item', weight: 2 },
        { label: 'Isi / Value', weight: 3 },
      ],
      rows,
    });

  b.heading('1. Identitas / Identity');
  two([
    ['Nama toko / Store name', store.name],
    ['Nama pemilik / Owner', store.ownerName ?? 'Belum diisi'],
    ['Alamat / Address', store.address ?? 'Belum diisi'],
    ['Telepon / Phone', store.phone ?? 'Belum diisi'],
    [
      'Periode / Period',
      `${dateLabel(r.from)} sampai ${dateLabel(r.to)} (${r.months} bulan penuh / whole months)`,
    ],
    [
      'Mulai mencatat / First sale',
      r.history.firstSaleDay ? dateLabel(r.history.firstSaleDay) : 'Belum ada',
    ],
    ['Dibuat / Generated', meta.generatedAt],
    ['Nomor dokumen / Document no.', docId],
  ]);
  b.note(
    'Status di rapor ini untuk pemilik, bukan penilaian kredit atau skor kredit. / The statuses are for the owner, not a credit assessment or credit score.',
  );

  b.heading('2. Laporan laba rugi / Income statement (SAK EMKM)');
  const t = r.monthly.reduce(
    (a, m) => ({
      revenue: a.revenue + m.revenue,
      cost: a.cost + m.cost,
      gross: a.gross + m.grossProfit,
      shrink: a.shrink + m.shrinkage,
      exp: a.exp + m.expenses,
      net: a.net + m.netProfit,
    }),
    { revenue: 0, cost: 0, gross: 0, shrink: 0, exp: 0, net: 0 },
  );
  // SAK EMKM's income statement for the whole period, then the same lines month by month.
  two([
    ['Pendapatan / Revenue', rp(t.revenue)],
    ['Harga pokok penjualan / Cost of goods sold', rp(t.cost)],
    ['Laba kotor / Gross profit', rp(t.gross)],
    ['Susut stok / Stock shrinkage', rp(t.shrink)],
    ['Beban usaha / Operating expenses', rp(t.exp)],
    ['Laba (rugi) bersih / Net profit (loss)', rp(t.net)],
  ]);
  const withShrink = t.shrink !== 0;
  b.table({
    title: 'Per bulan / By month',
    columns: [
      { label: 'Bulan / Month', weight: 1, kind: 'code' },
      { label: 'Pendapatan / Revenue', weight: 1, align: 'right' },
      { label: 'HPP / COGS', weight: 1, align: 'right' },
      { label: 'Laba kotor / Gross', weight: 1, align: 'right' },
      ...(withShrink
        ? [{ label: 'Susut / Shrinkage', weight: 1, align: 'right' as const }]
        : []),
      { label: 'Beban / Expenses', weight: 1, align: 'right' },
      { label: 'Laba bersih / Net', weight: 1, align: 'right' },
    ],
    rows: r.monthly.map((m) => [
      monthLabel(m.month),
      rp(m.revenue),
      rp(m.cost),
      rp(m.grossProfit),
      ...(withShrink ? [rp(m.shrinkage)] : []),
      rp(m.expenses),
      rp(m.netProfit),
    ]),
    totals: [
      [
        'Total',
        rp(t.revenue),
        rp(t.cost),
        rp(t.gross),
        ...(withShrink ? [rp(t.shrink)] : []),
        rp(t.exp),
        rp(t.net),
      ],
    ],
  });
  b.note(
    `Bulan penuh saja; bulan berjalan belum masuk. Pendapatan tanpa pajak, setelah diskon. Laba kotor per Rp100 pendapatan: ${pct(r.totals.marginBps)}. / Whole months only. Revenue excludes tax, after discounts.`,
  );

  b.heading('3. Ringkasan posisi dari catatan POS / Position from POS records');
  two([
    ['Kas toko / Store cash', rp(r.position.storeCash)],
    ['Persediaan (harga beli) / Inventory at cost', rp(r.position.stock)],
    ['Kasbon belum dibayar / Receivables', rp(r.position.kasbon)],
    ['Utang ke pemasok / Payables to suppliers', rp(r.position.supplierDebt)],
  ]);
  b.note(
    `Per ${dateLabel(r.position.asOf)}. Bukan neraca: aset tetap, pinjaman, dan modal tidak tercatat di POS. / Not a balance sheet: fixed assets, loans and equity are not recorded in the POS.`,
  );

  b.heading('4. Indikator usaha / Business indicators');
  b.table({
    columns: [
      { label: 'Ukuran / Measure', weight: 2 },
      { label: 'Status', weight: 2 },
      { label: 'Nilai / Value', weight: 2.6 },
      { label: 'Acuan / Basis', weight: 1.4 },
    ],
    rows: r.metrics.map((m) => [
      m.label,
      `${m.statusLabel} / ${STATUS_EN[m.status]}`,
      m.value ?? 'Belum ada',
      m.basis === 'official'
        ? 'Aturan resmi / Official'
        : 'Aturan POS / POS rule',
    ]),
  });
  b.note('Batas sehat / Limits:');
  for (const m of r.metrics) b.note(`${m.label}: ${BANDS[m.key]}.`);
  b.note(
    `Keseluruhan / Overall: ${r.overallLabel} / ${STATUS_EN[r.overall]}. Status dinilai dari 12 bulan penuh terakhir dan butuh minimal 3 bulan data.`,
  );
  b.table({
    title: 'Stok dan kasbon / Inventory and receivables',
    columns: [
      { label: 'Keterangan / Item', weight: 3 },
      { label: 'Isi / Value', weight: 2, align: 'right' },
    ],
    rows: [
      ...(r.stock.items === 0
        ? [
            [
              'Stok / Inventory',
              'Belum ada barang berstok / No stocked goods',
            ] as [string, string],
          ]
        : ([
            [
              'Stok rata-rata habis dalam / Days of inventory',
              r.stock.daysOfStock == null
                ? 'Belum ada'
                : `${r.stock.daysOfStock} hari`,
            ],
            ...r.stock.aging.map((a): [string, string] => [
              `Stok tidak laku ${a.days} hari / Unsold ${a.days} days`,
              rp(a.value),
            ]),
          ] as [string, string][])),
      ['Sisa kasbon / Receivables outstanding', rp(r.kasbon.remaining)],
      ['Belum telat / Current', rp(r.kasbon.buckets.current)],
      [
        'Telat 1 sampai 90 hari / 1-90 days past due',
        rp(r.kasbon.buckets.late1To90),
      ],
      [
        'Telat 91 sampai 120 hari / 91-120 days',
        rp(r.kasbon.buckets.late91To120),
      ],
      [
        'Telat 121 sampai 180 hari / 121-180 days',
        rp(r.kasbon.buckets.late121To180),
      ],
      [
        'Telat lebih dari 180 hari / Over 180 days',
        rp(r.kasbon.buckets.lateOver180),
      ],
      [
        'Rata-rata lunas dalam / Average days to collect',
        r.kasbon.averageDaysToPay == null || r.kasbon.settledCount === 0
          ? 'Belum ada'
          : `${r.kasbon.averageDaysToPay} hari`,
      ],
    ],
  });
  if (products.rows.length > 0)
    b.table({
      title: `Untung tiap produk, ${products.rows.length} terbesar / Gross profit by product`,
      columns: [
        { label: 'Produk / Product', weight: 3 },
        { label: 'Pendapatan / Revenue', weight: 1.5, align: 'right' },
        { label: 'Laba kotor / Gross profit', weight: 1.5, align: 'right' },
        { label: 'Per Rp100', weight: 1, align: 'right' },
      ],
      rows: products.rows.map((p) => [
        p.name,
        rp(p.sales),
        rp(p.grossProfit),
        p.marginBps == null ? 'Belum ada' : rp(Math.round(p.marginBps / 100)),
      ]),
    });

  b.heading('5. Seberapa lengkap catatan / Record completeness');
  const q = r.dataQuality;
  const share = (part: number) =>
    q.revenue > 0 ? pct(Math.round((part * 10000) / q.revenue)) : 'Belum ada';
  two([
    [
      'Jualan lewat QRIS atau EDC / Card and QRIS sales',
      share(
        q.revenueByMethod.debit +
          q.revenueByMethod.wallet +
          q.revenueByMethod.online,
      ),
    ],
    ['Jualan tunai / Cash sales', share(q.revenueByMethod.cash)],
    ['Jualan kasbon / Credit sales', share(q.revenueByMethod.kasbon)],
    ['Jumlah struk / Receipts', int(q.salesCount)],
    [
      'Struk dibatalkan atau dikembalikan / Voided or refunded',
      int(q.voidCount),
    ],
    ['Harga diubah manual / Manual price changes', int(q.manualPriceCount)],
    [
      'Hari buka ada jualan / Open days with a sale',
      `${r.recording.days} dari ${r.recording.openDays} hari`,
    ],
    [
      'Usaha aktif 6 bulan / Active 6 months',
      r.history.sixMonths ? 'Terpenuhi / Met' : 'Belum / Not yet',
    ],
  ]);
  b.note(
    `Dari ${q.windowDays} hari terakhir. / From the last ${q.windowDays} days.`,
  );

  b.heading('6. Catatan / Notes');
  b.note('Acuan tiap ukuran / Reference of each measure:');
  for (const m of r.metrics) b.note(`${m.label}: ${SOURCES[m.key]}.`);
  for (const line of [
    `Cara menghitung: pendapatan dan harga pokok dari struk yang selesai, menurut tanggal bayar, tanpa pajak. Beban usaha dari pengeluaran yang dicatat. Kasbon macet = telat lebih dari ${BAD_KASBON_DAYS} hari dari jatuh tempo. Stok lama = tidak ada penjualan bersih ${OLD_STOCK_DAYS} hari.`,
    'Susunan laporan mengikuti SAK EMKM (Standar Akuntansi Keuangan Entitas Mikro, Kecil, dan Menengah). Angka dalam rupiah penuh.',
    `Versi definisi / Definitions version: ${r.definitionsVersion}.`,
    'File terlampir / Attached files: rapor-usaha.json (semua angka) dan laba-rugi.csv (laba rugi per bulan), dengan angka yang sama dengan halaman ini.',
    sealed
      ? 'Segel digital UMKMall POS: bila isi file ini diubah setelah dibuat, segelnya tidak berlaku lagi. Segel menunjukkan asal file, bukan audit angka. / Digital seal: any change after creation breaks it. It shows origin, not an audit.'
      : 'File ini tanpa segel digital. / This file carries no digital seal.',
  ])
    b.note(line);
  return b;
}
