import type { Alert, PromoFacts, SummaryFacts } from './facts';

/**
 * What the light model is told for Asisten otomatis (A5). It writes only from the facts it is given: figures,
 * counts and product names. No customer data ever reaches it (design 81).
 */
export const AUTO_INSTRUCTIONS = [
  'Kamu Asisten POS untuk pemilik toko kecil di Indonesia.',
  'Tulis dalam bahasa Indonesia sehari-hari, ramah dan singkat: paling banyak 3 kalimat pendek.',
  'Pakai hanya angka dan nama di data yang diberikan. Jangan mengarang angka, nama atau alasan.',
  'Tulis rupiah seperti Rp1.250.000. Teks biasa saja: tanpa judul, tanpa daftar, tanpa tanda bintang, tanpa tanda pisah panjang.',
  'Akhiri dengan satu saran yang bisa langsung dikerjakan hari ini bila ada.',
].join('\n');

const rp = (n: number) => `Rp${n.toLocaleString('id-ID')}`;

export function summaryPrompt(f: SummaryFacts): string {
  const lines = [
    'Tulis ringkasan pagi dari data jualan kemarin ini.',
    `Hasil jualan kemarin: ${rp(f.sales)}.`,
    f.usual !== null
      ? `Rata-rata 7 hari sebelumnya: ${rp(f.usual)} (${f.changePercent! >= 0 ? 'naik' : 'turun'} ${Math.abs(f.changePercent!)}%).`
      : 'Belum ada jualan pada 7 hari sebelumnya untuk dibandingkan.',
    f.top
      ? `Paling laku kemarin: ${f.top.name}, ${f.top.qty} ${f.top.unit}.`
      : 'Kemarin belum ada produk terjual.',
    f.lowStock.total > 0
      ? `Stok menipis atau habis: ${f.lowStock.rows.map((r) => `${r.name} tinggal ${r.onHand} ${r.unit}`).join(', ')}${f.lowStock.total > f.lowStock.rows.length ? ` dan ${f.lowStock.total - f.lowStock.rows.length} lainnya` : ''}.`
      : 'Tidak ada stok yang menipis.',
    f.kasbonDue.count > 0
      ? `Kasbon jatuh tempo: ${f.kasbonDue.count}, jumlah ${rp(f.kasbonDue.amount)}.`
      : 'Tidak ada kasbon jatuh tempo.',
  ];
  return lines.join('\n');
}

export function alertLine(a: Alert): string {
  switch (a.kind) {
    case 'stock_low':
      return `Stok menipis atau habis (${a.total} produk): ${a.rows.map((r) => `${r.name} tinggal ${r.onHand} ${r.unit}`).join(', ')}.`;
    case 'kasbon_due':
      return `${a.count} kasbon jatuh tempo, jumlah ${rp(a.amount)}.`;
    case 'sales_drop':
      return `Jualan kemarin ${rp(a.sales)}, turun ${a.dropPercent}% dari biasanya ${rp(a.usual)}.`;
    case 'unsold_30':
      return `${a.total} produk tidak laku 30 hari, misalnya ${a.names.join(', ')}.`;
    case 'cash_diff':
      return `Selisih kas saat tutup kasir kemarin: ${a.shifts} kali, jumlah ${rp(a.amount)}.`;
  }
}

export function alertsPrompt(alerts: Alert[]): string {
  return [
    'Tulis satu pesan peringatan singkat dari hal-hal berikut, yang paling penting dulu.',
    ...alerts.map(alertLine),
  ].join('\n');
}

export function promoPrompt(f: PromoFacts): string {
  return [
    'Tulis satu ide promo minggu ini dari produk berikut. Sebutkan produknya dan kenapa cocok.',
    'Usulan voucher: diskon 10% untuk semua belanja, mulai besok selama 7 hari, 100 pemakaian.',
    ...f.candidates.map(
      (c) =>
        `${c.name}: terjual ${c.soldLast30Days} dalam 30 hari, penjualan ${c.trend === 'up' ? 'naik' : c.trend === 'down' ? 'turun' : 'tetap'}${c.marginPercent !== null ? `, margin ${c.marginPercent}%` : ''}.`,
    ),
  ].join('\n');
}
