import { AutoService, retryAfter } from './auto.service';

describe('automatic messages (A5)', () => {
  it('a failed message is tried every hour until 10.00, then once in the evening, then not that day', () => {
    expect(retryAfter(7)).toBe('hour');
    expect(retryAfter(9)).toBe('hour');
    expect(retryAfter(10)).toBe('evening');
    expect(retryAfter(15)).toBe('evening');
    expect(retryAfter(19)).toBeNull();
    expect(retryAfter(22)).toBeNull();
  });

  it('a month costs at most 30 summaries, 30 alerts and 5 ide promo', () => {
    const all = { enabled: true, summary: true, alerts: true, promo: true };
    expect(AutoService.monthlyEstimate(all)).toBe(70);
    expect(AutoService.monthlyEstimate({ ...all, promo: false })).toBe(60);
    expect(AutoService.monthlyEstimate({ ...all, enabled: false })).toBe(0);
  });
});
