import { metricText, pct, type TextInput } from './metric-text';

const h: TextInput = {
  totals: { revenue: 38_400_000, netProfit: 3_840_000 },
  basis: {
    lastThree: [{ netProfit: 1 }, { netProfit: -5 }, { netProfit: 2 }],
  },
  margin: { recentBps: 2400 },
  stock: { oldValue: 819_000, items: 20 },
  kasbon: { bad: 1_260_000, badCount: 3 },
  recording: { days: 130, openDays: 157, windowDays: 90 },
};
const m = (
  key: Parameters<typeof metricText>[0]['key'],
  status: Parameters<typeof metricText>[0]['status'],
  valueBps: number | null,
) => ({ key, status, valueBps });

describe('business health words (design 72)', () => {
  it('a share short of 100% never reads 100% (V3-72-01)', () => {
    expect(pct(9973)).toBe('99,7%');
    expect(pct(9999)).toBe('99,9%');
    expect(pct(10000)).toBe('100%');
    expect(pct(9940)).toBe('99%');
    expect(pct(28)).toBe('kurang dari 1%');
    expect(pct(0)).toBe('0%');
    expect(
      metricText(m('record_completeness', 'attention', 9973), h, 6).value,
    ).toBe('99,7% jualan punya harga modal');
  });

  it('says each measure as the screen does', () => {
    expect(metricText(m('bad_kasbon', 'fix', 3000), h, 6)).toEqual({
      value: '30% dari sisa kasbon',
      detail: '3 kasbon telat lebih dari 90 hari, total Rp1.260.000.',
    });
    expect(metricText(m('old_stock', 'attention', 900), h, 6)).toEqual({
      value: '9% dari nilai stok',
      detail: 'Stok senilai Rp819.000 tidak laku 180 hari.',
    });
    expect(metricText(m('margin', 'healthy', 200), h, 6)).toEqual({
      value: 'Untung Rp24 dari tiap Rp100',
      detail: 'Turun Rp2 dibanding rata-rata 12 bulan toko Anda.',
    });
    expect(metricText(m('sales_trend', 'healthy', 1200), h, 6)).toEqual({
      value: 'Rp38.400.000 dalam 6 bulan',
      detail: 'Hasil jualan 3 bulan terakhir naik 12% dari 3 bulan sebelumnya.',
    });
    expect(metricText(m('net_profit', 'attention', null), h, 'all')).toEqual({
      value: 'Rugi 1 dari 3 bulan terakhir',
      detail: 'Untung setelah biaya toko Rp3.840.000 sejak mulai pakai.',
    });
    expect(metricText(m('recording_days', 'healthy', 8300), h, 6).value).toBe(
      '83% hari buka ada jualan',
    );
    // V3-72b-01: a store under 3 months still shows its share, with no clash against the line under it.
    const young = {
      ...h,
      recording: { days: 13, openDays: 41, windowDays: 90 },
    };
    expect(
      metricText(m('recording_days', 'not_enough_data', 3171), young, 6),
    ).toEqual({
      value: '32% hari buka ada jualan',
      detail:
        '13 dari 41 hari buka dalam 90 hari terakhir. Terus catat semua jualan supaya angkanya bisa dipercaya.',
    });
    const none = { ...h, recording: { days: 0, openDays: 0, windowDays: 90 } };
    expect(
      metricText(m('recording_days', 'not_enough_data', null), none, 6),
    ).toEqual({
      value: 'Belum ada hari buka',
      detail: 'Belum ada hari buka dalam 90 hari terakhir.',
    });
    expect(metricText(m('bad_kasbon', 'not_applicable', null), h, 6)).toEqual({
      value: 'Tidak dipakai',
      detail:
        'Toko ini tidak punya kasbon, jadi ukuran ini tidak dinilai dan tidak ikut status keseluruhan.',
    });
  });
});
