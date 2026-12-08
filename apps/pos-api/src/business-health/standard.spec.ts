import {
  badKasbonStatus,
  completenessStatus,
  marginStatus,
  netProfitStatus,
  oldStockStatus,
  overallStatus,
  ratioBps,
  recordingDaysStatus,
  salesTrendStatus,
} from './standard';

describe('business health standard', () => {
  it('ratios are integer basis points, null on a zero base', () => {
    expect(ratioBps(1, 3)).toBe(3333);
    expect(ratioBps(2, 3)).toBe(6667);
    expect(ratioBps(-1, 8)).toBe(-1250);
    expect(ratioBps(5, 0)).toBeNull();
  });

  it('kasbon macet: under 5% healthy, 5% to 10% attention, above 10% fix (OJK, Bank Indonesia)', () => {
    const big = (bps: number) => badKasbonStatus(bps, 1_000_000, 5);
    expect(big(499)).toBe('healthy');
    expect(big(500)).toBe('attention');
    expect(big(1000)).toBe('attention');
    expect(big(1001)).toBe('fix');
    expect(badKasbonStatus(null, 0, 0)).toBe('not_applicable');
    // Under the minimum of Rp500.000 or 3 open kasbon: never worse than attention.
    expect(badKasbonStatus(10000, 499_999, 5)).toBe('attention');
    expect(badKasbonStatus(10000, 1_000_000, 2)).toBe('attention');
  });

  it('old stock: under 5% healthy, up to 15% attention, above fix; minimum Rp1.000.000 and 10 items', () => {
    expect(oldStockStatus(499, 2_000_000, 20)).toBe('healthy');
    expect(oldStockStatus(1500, 2_000_000, 20)).toBe('attention');
    expect(oldStockStatus(1501, 2_000_000, 20)).toBe('fix');
    expect(oldStockStatus(9000, 999_999, 20)).toBe('attention');
    expect(oldStockStatus(9000, 2_000_000, 9)).toBe('attention');
    expect(oldStockStatus(null, 0, 0)).toBe('not_applicable');
  });

  it('net profit, margin, sales trend, open days and cost price follow their bands', () => {
    expect(netProfitStatus([1, 2, 3])).toBe('healthy');
    expect(netProfitStatus([1, -2, 3])).toBe('attention');
    expect(netProfitStatus([-1, -2, 3])).toBe('fix');
    expect(netProfitStatus([1, 2])).toBe('not_enough_data');
    expect(marginStatus(299, 2000)).toBe('healthy');
    expect(marginStatus(300, 2000)).toBe('attention');
    expect(marginStatus(801, 2000)).toBe('fix');
    expect(marginStatus(0, -1)).toBe('fix');
    expect(salesTrendStatus(-499)).toBe('healthy');
    expect(salesTrendStatus(-500)).toBe('attention');
    expect(salesTrendStatus(-2001)).toBe('fix');
    expect(salesTrendStatus(3000)).toBe('healthy');
    expect(recordingDaysStatus(8000)).toBe('healthy');
    expect(recordingDaysStatus(7999)).toBe('attention');
    expect(recordingDaysStatus(4999)).toBe('fix');
    expect(completenessStatus(10000)).toBe('healthy');
    expect(completenessStatus(9500)).toBe('attention');
    expect(completenessStatus(9499)).toBe('fix');
  });

  it('the worst status decides; not used and not enough data are left out', () => {
    expect(overallStatus(['healthy', 'attention', 'not_applicable'])).toBe(
      'attention',
    );
    expect(overallStatus(['healthy', 'fix', 'attention'])).toBe('fix');
    expect(overallStatus(['not_applicable', 'not_enough_data'])).toBe(
      'not_enough_data',
    );
    expect(overallStatus(['healthy', 'not_applicable'])).toBe('healthy');
  });
});
