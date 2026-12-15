import {
  CODE_ALPHABET,
  orderCode,
  slugOf,
  waNumber,
  waitedMinutes,
} from './rules';

describe('katalog online rules (G2b)', () => {
  it('makes short codes that cannot be misread', () => {
    for (let i = 0; i < 200; i += 1) {
      const c = orderCode();
      expect(c).toMatch(/^[A-Z2-9]{4}$/);
      for (const ch of c) expect(CODE_ALPHABET).toContain(ch);
      expect(c).not.toMatch(/[01OIL]/);
    }
  });

  it('makes the page address from the store name', () => {
    expect(slugOf('Toko Sari Makmur')).toBe('sari-makmur');
    expect(slugOf('Warung Bu Ani')).toBe('warung-bu-ani');
    expect(slugOf('Toko')).toBe('toko');
    expect(
      slugOf('Kopi Kenangan Senja & Roti Bakar Mantap Sekali Jaya Abadi'),
    ).toMatch(/^[a-z0-9-]{3,36}$/);
    expect(slugOf('ÉS')).toBe('toko-es');
    expect(slugOf('!!!')).toBe('toko-ku');
  });

  it('reads a WhatsApp number', () => {
    expect(waNumber('0812-3456-7890')).toBe('6281234567890');
    expect(waNumber('+62 812 3456 7890')).toBe('6281234567890');
    expect(waNumber('12345')).toBeNull();
    expect(waNumber(null)).toBeNull();
  });

  it('says how long an order waited only past 30 minutes', () => {
    const t = new Date('2026-12-15T10:00:00Z');
    expect(waitedMinutes(t, new Date('2026-12-15T10:29:59Z'))).toBeNull();
    expect(waitedMinutes(t, new Date('2026-12-15T10:45:00Z'))).toBe(45);
  });
});
