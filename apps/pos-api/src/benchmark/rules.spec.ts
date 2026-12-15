import {
  median,
  mode,
  normaliseRegion,
  peakWindow,
  periods,
  position,
  roundedPosition,
} from './rules';

describe('benchmark rules (G3a)', () => {
  it('normalises region names', () => {
    expect(normaliseRegion('  Kec.  Tembalang ', 'district')).toBe('tembalang');
    expect(normaliseRegion('Kecamatan Tembalang', 'district')).toBe(
      'tembalang',
    );
    expect(normaliseRegion('Kab. Semarang', 'city')).toBe('kabupaten semarang');
    expect(normaliseRegion('Kota  Semarang', 'city')).toBe('kota semarang');
    expect(normaliseRegion('Provinsi Jawa Tengah', 'province')).toBe(
      'jawa tengah',
    );
  });

  it('finds the median, the mode and the position', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2);
    expect(median([])).toBeNull();
    expect(mode([17, 6, 17, 6, 8])).toBe(6);
    expect(position(10, [1, 2, 10, 20])).toEqual({
      below: 2,
      above: 1,
      place: 63,
    });
    expect(position(1, []).place).toBe(50);
  });

  it('finds the busiest two hours', () => {
    const h = Array<number>(24).fill(0);
    h[6] = 3;
    h[7] = 4;
    h[17] = 5;
    expect(peakWindow(h)).toBe(6);
    expect(peakWindow(Array<number>(24).fill(0))).toBeNull();
  });

  it('takes the last three whole months and the three before', () => {
    expect(periods('2026-12-15')).toEqual({
      current: { from: '2026-09-01', to: '2026-11-30' },
      previous: { from: '2026-06-01', to: '2026-08-31' },
      monthTo: '2026-11-01',
    });
    expect(periods('2026-02-03').previous.from).toBe('2025-08-01');
  });

  it('rounds the shown position so one store joining or leaving does not show', () => {
    const others = [...Array(15).fill(5), ...Array(7).fill(20)];
    expect(position(10, others)).toEqual({ below: 15, above: 7, place: 68 });
    expect(roundedPosition(10, others)).toEqual({
      below: 15,
      above: 7,
      place: 70,
    });
    // One of the stores below leaves: the count below and the place stay the same.
    expect(roundedPosition(10, others.slice(1))).toEqual({
      below: 15,
      above: 6,
      place: 70,
    });
    expect(roundedPosition(10, [])).toEqual({ below: 0, above: 0, place: 50 });
  });
});
