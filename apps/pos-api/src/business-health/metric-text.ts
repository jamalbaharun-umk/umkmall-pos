import { rp } from '../reports/pdf/format';
import type { MetricKey } from './standard';

// "Kesehatan usaha" in everyday Indonesian (design 72): each measure's big line (`value`) and the line under it
// (`detail`). Made here once, so the page, the dashboard card, the CSV and the PDF say the same words.

type Status =
  'healthy' | 'attention' | 'fix' | 'not_enough_data' | 'not_applicable';

export type TextInput = {
  totals: { revenue: number; netProfit: number };
  basis: { lastThree: { netProfit: number }[] };
  margin: { recentBps: number | null };
  stock: { oldValue: number; items: number };
  kasbon: { bad: number; badCount: number };
  recording: { days: number; openDays: number; windowDays: number };
};

/**
 * A share in basis points as a whole percent: 3000 → "30%". Above 0 but under 0.5% is "kurang dari 1%"; under 100%
 * but rounding to it shows one decimal, rounded down (9973 → "99,7%"), so a figure short of 100% never reads 100%.
 */
export function pct(bps: number): string {
  if (bps > 0 && bps < 50) return 'kurang dari 1%';
  if (bps < 10000 && Math.round(bps / 100) >= 100)
    return `${(Math.floor(bps / 10) / 10).toFixed(1).replace('.', ',')}%`;
  return `${Math.round(bps / 100)}%`;
}
/** A margin in basis points as rupiah per Rp100 of sales: 2400 → "Rp24". */
const per100 = (bps: number) => `Rp${Math.abs(Math.round(bps / 100))}`;

const NOT_APPLICABLE: Partial<Record<MetricKey, string>> = {
  bad_kasbon:
    'Toko ini tidak punya kasbon, jadi ukuran ini tidak dinilai dan tidak ikut status keseluruhan.',
  old_stock: 'Belum ada barang berstok, jadi tidak dinilai.',
};

export function metricText(
  m: { key: MetricKey; status: Status; valueBps: number | null },
  h: TextInput,
  period: 6 | 12 | 'all',
): { value: string; detail: string } {
  if (m.status === 'not_applicable')
    return {
      value: 'Tidak dipakai',
      detail:
        NOT_APPLICABLE[m.key] ?? 'Ukuran ini tidak dinilai untuk toko ini.',
    };
  const enough = m.status !== 'not_enough_data';
  const months =
    period === 'all' ? 'sejak mulai pakai' : `dalam ${period} bulan`;
  switch (m.key) {
    case 'bad_kasbon':
      return {
        value:
          m.valueBps == null
            ? 'Belum ada kasbon'
            : `${pct(m.valueBps)} dari sisa kasbon`,
        detail:
          h.kasbon.badCount === 0
            ? 'Tidak ada kasbon yang telat lebih dari 90 hari.'
            : `${h.kasbon.badCount} kasbon telat lebih dari 90 hari, total ${rp(h.kasbon.bad)}.`,
      };
    case 'old_stock':
      return {
        value:
          m.valueBps == null
            ? 'Belum ada stok'
            : `${pct(m.valueBps)} dari nilai stok`,
        detail:
          h.stock.oldValue === 0
            ? 'Semua barang berstok laku dalam 180 hari terakhir.'
            : `Stok senilai ${rp(h.stock.oldValue)} tidak laku 180 hari.`,
      };
    case 'net_profit': {
      const losses = h.basis.lastThree.filter((r) => r.netProfit < 0).length;
      const total = h.totals.netProfit;
      return {
        value:
          !enough || h.basis.lastThree.length < 3
            ? 'Butuh 3 bulan penuh'
            : losses === 0
              ? 'Untung 3 bulan berturut-turut'
              : `Rugi ${losses} dari 3 bulan terakhir`,
        detail:
          total >= 0
            ? `Untung setelah biaya toko ${rp(total)} ${months}.`
            : `Rugi setelah biaya toko ${rp(-total)} ${months}.`,
      };
    }
    case 'margin': {
      const recent = h.margin.recentBps;
      const drop = m.valueBps;
      return {
        value:
          recent == null
            ? 'Butuh 3 bulan penuh'
            : recent < 0
              ? `Rugi ${per100(recent)} dari tiap Rp100`
              : `Untung ${per100(recent)} dari tiap Rp100`,
        detail:
          drop == null
            ? 'Dibandingkan setelah ada 6 bulan penuh.'
            : Math.round(drop / 100) === 0
              ? 'Sama dengan rata-rata 12 bulan toko Anda.'
              : drop > 0
                ? `Turun ${per100(drop)} dibanding rata-rata 12 bulan toko Anda.`
                : `Naik ${per100(drop)} dibanding rata-rata 12 bulan toko Anda.`,
      };
    }
    case 'sales_trend': {
      const change = m.valueBps;
      return {
        value: `${rp(h.totals.revenue)} ${months}`,
        detail:
          change == null
            ? 'Dibandingkan setelah ada 6 bulan penuh.'
            : Math.round(change / 100) === 0
              ? 'Hasil jualan 3 bulan terakhir sama dengan 3 bulan sebelumnya.'
              : `Hasil jualan 3 bulan terakhir ${change > 0 ? 'naik' : 'turun'} ${pct(Math.abs(change))} dari 3 bulan sebelumnya.`,
      };
    }
    case 'recording_days':
      return {
        value:
          m.valueBps == null || h.recording.openDays === 0
            ? 'Belum ada hari buka'
            : `${pct(m.valueBps)} hari buka ada jualan`,
        detail:
          h.recording.openDays === 0
            ? `Belum ada hari buka dalam ${h.recording.windowDays} hari terakhir.`
            : `${h.recording.days} dari ${h.recording.openDays} hari buka dalam ${h.recording.windowDays} hari terakhir. Terus catat semua jualan supaya angkanya bisa dipercaya.`,
      };
    case 'record_completeness':
      return {
        value:
          m.valueBps == null
            ? 'Belum ada jualan'
            : `${pct(m.valueBps)} jualan punya harga modal`,
        detail:
          m.valueBps === 10000
            ? 'Semua barang terjual punya harga modal.'
            : 'Ada barang terjual tanpa harga modal, jadi untungnya terlihat lebih besar. Isi harga modal di Produk.',
      };
  }
}
