import { toCsv } from './csv';

describe('toCsv (security audit 2026-12-04)', () => {
  const line = (cells: (string | number | null)[]) =>
    toCsv(['a'], [cells]).split('\r\n')[1];

  it('quotes a comma or tab, so a comma-split spreadsheet never starts a formula cell mid-text', () => {
    expect(line(['Toko,=HYPERLINK("http://x")'])).toBe(
      '"Toko,=HYPERLINK(""http://x"")"',
    );
    expect(line(['a\t=1'])).toBe('"a\t=1"');
  });

  it('neutralises a formula start, also after spaces', () => {
    expect(line(['=1+1'])).toBe("'=1+1");
    expect(line(['  @SUM(A1)'])).toBe("'  @SUM(A1)");
    expect(line([-5000, null, 'Kopi'])).toBe('-5000;;Kopi');
  });
});
