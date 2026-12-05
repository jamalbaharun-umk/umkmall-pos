/**
 * CSV the way Indonesian spreadsheets open it: semicolon between cells (their list separator, as in the product import
 * sample) and a byte order mark so Excel reads UTF-8. Quoting follows RFC 4180. Cells starting with = + - @ (or tab/CR, also after spaces) are prefixed with ' so spreadsheets never run them, and a cell with a comma or tab is quoted.
 */
export function toCsv(
  header: string[],
  rows: (string | number | null)[][],
): string {
  const cell = (v: string | number | null) => {
    if (v === null) return '';
    if (typeof v === 'number') return String(v);
    const s = /^[\s]*[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    // A comma or tab is quoted too: a spreadsheet that splits on them would otherwise start a new cell mid-text, and a
    // cell such as `Toko,=HYPERLINK(...)` would run (security audit 2026-12-04).
    return /[";,\t\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return (
    '\uFEFF' +
    [header, ...rows].map((r) => r.map(cell).join(';')).join('\r\n') +
    '\r\n'
  );
}
