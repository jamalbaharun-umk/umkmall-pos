import {
  ImportFileError,
  parseCsv,
  parseMoney,
  readColumns,
  readRows,
  spreadGroupErrors,
} from './import';

describe('product import parsing (UMK-2129)', () => {
  it('reads rupiah as whole numbers and refuses fractions or words', () => {
    expect(parseMoney('68000')).toBe(68000);
    expect(parseMoney('68.000')).toBe(68000);
    expect(parseMoney('68,000')).toBe(68000);
    expect(parseMoney('Rp 68.000')).toBe(68000);
    expect(parseMoney('Rp16.500')).toBe(16500);
    expect(parseMoney('68.000,00')).toBe(68000);
    expect(parseMoney('68,000.00')).toBe(68000);
    expect(parseMoney('1.250.000')).toBe(1250000);
    expect(parseMoney('')).toBeNull();
    for (const bad of [
      'abc',
      '1,5',
      '16.5',
      '-1',
      '68.000,50',
      '1.2.3',
      '6.80',
    ])
      expect(parseMoney(bad)).toBeNaN();
  });

  it('parses quoted cells and picks the delimiter of the header line', () => {
    expect(parseCsv('Nama;Harga\n"Kopi; susu";5.000\r\n')).toEqual([
      ['Nama', 'Harga'],
      ['Kopi; susu', '5.000'],
    ]);
    expect(parseCsv('\uFEFFnama,harga\n"Teh ""manis""","3,000"\n\n')).toEqual([
      ['nama', 'harga'],
      ['Teh "manis"', '3,000'],
    ]);
    expect(() => parseCsv('Nama,Harga\n"Kopi,5000')).toThrow(ImportFileError);
  });

  it('checks each row and reports duplicates inside the file against the first row', () => {
    const rows = readRows(
      [
        'Nama;Harga jual;Harga modal;SKU;Kategori;Satuan;Stok',
        'Beras 5 kg;Rp68.000;60.000;BRS-5;Sembako;karung;10',
        'Gula 1 kg;16.500;;;;;',
        'Minyak 1 L;abc;;;;;',
        'Beras 5 kg;68000;;BRS-5;;;',
        ';1000;2000;a b;;;x',
      ].join('\n'),
    );
    expect(rows.map((r) => [r.row, r.errors])).toEqual([
      [2, []],
      [3, []],
      [4, ['Harga jual bukan angka rupiah bulat']],
      [5, ['SKU ganda dengan baris 2', 'Nama ganda dengan baris 2']],
      [
        6,
        [
          'Nama wajib diisi',
          'Harga modal melebihi harga jual',
          'SKU 3 sampai 64 karakter tanpa spasi',
          'Stok harus bilangan bulat',
        ],
      ],
    ]);
    expect(rows[0]).toMatchObject({
      sellingPrice: 68000,
      costPrice: 60000,
      sku: 'BRS-5',
      category: 'Sembako',
      unit: 'karung',
      stock: 10,
    });
    // No stock cell: the product does not track stock.
    expect(rows[1]).toMatchObject({ stock: null, costPrice: null, sku: null });
  });

  it('refuses a whole file without the name and price columns, empty, or over 500 rows', () => {
    expect(() => readRows('Produk;Modal\nKopi;1000')).toThrow(
      'Kolom "Nama" dan "Harga jual"',
    );
    expect(() => readRows('')).toThrow('Berkas ini kosong.');
    expect(() => readRows('Nama,Harga\n')).toThrow('hanya ada baris judul');
    const big = [
      'Nama,Harga',
      ...Array.from({ length: 501 }, (_, i) => `P${i},1000`),
    ].join('\n');
    expect(() => readRows(big)).toThrow('Maksimal 500 baris');
    const ok = [
      'Nama,Harga',
      ...Array.from({ length: 500 }, (_, i) => `P${i},1000`),
    ].join('\n');
    expect(readRows(ok)).toHaveLength(500);
  });

  it('knows Moka/Majoo-style English headers', () => {
    const [r] = readRows(
      'Item Name,Price,Cost,Category,Barcode\nEs teh,4000,1500,Minuman,899100',
    );
    expect(r).toMatchObject({
      name: 'Es teh',
      sellingPrice: 4000,
      costPrice: 1500,
      category: 'Minuman',
      barcode: '899100',
      errors: [],
    });
  });

  it('UMK-2177: reads Quantity, Qty, Stok and Jumlah as stock and lists ignored columns', () => {
    for (const h of ['Quantity', 'Qty', 'Stok', 'Jumlah', 'Stock'])
      expect(readRows(`Nama;Harga jual;${h}\nKopi;1000;7`)[0].stock).toBe(7);
    const c = readColumns('Nama;Harga;Quantity;Merek\nKopi;1000;7;Kapal Api');
    expect(c.read).toEqual([
      { header: 'Nama', field: 'name' },
      { header: 'Harga', field: 'sellingPrice' },
      { header: 'Quantity', field: 'stock' },
    ]);
    expect(c.ignored).toEqual(['Merek']);
  });
});

describe('product import variants (UMK-2163)', () => {
  const head = 'Nama;Harga jual;Harga modal;Kategori;Ukuran;Warna;SKU;Stok';
  const errorsOf = (lines: string[]) =>
    readRows([head, ...lines].join('\n')).map((r) => r.errors);

  it('reads Ukuran and Warna and keeps a full size × colour grid clean', () => {
    const rows = readRows(
      [
        head,
        'Kaos Polos;65.000;40.000;Pakaian;S;Hitam;;5',
        'Kaos Polos;65.000;40.000;Pakaian;M;Hitam;;5',
        'Kaos Polos;70.000;40.000;Pakaian;S;Putih;;',
        'kaos polos;70.000;40.000;pakaian;M;Putih;;2',
      ].join('\n'),
    );
    expect(rows.map((r) => r.errors)).toEqual([[], [], [], []]);
    expect(rows[0]).toMatchObject({ size: 'S', color: 'Hitam' });
  });

  it('names the missing combinations on the first row', () => {
    expect(
      errorsOf(['Kaos;65.000;;;S;Hitam;;', 'Kaos;65.000;;;M;Putih;;'])[0],
    ).toEqual(['Varian belum lengkap: tambah baris Hitam M, Putih S']);
  });

  it('refuses a repeated variant, a plain row with the same name, SKUs, and rows that differ in cost or category', () => {
    const errors = errorsOf([
      'Kaos;65.000;40.000;Pakaian;S;;;',
      'Kaos;66.000;40.000;Pakaian;s;;;',
      'Kaos;65.000;;;;;;',
      'Kaos;65.000;30.000;Lain;M;;KAOS-M;',
    ]);
    expect(errors[1]).toContain('Varian ganda dengan baris 2');
    expect(errors[2]).toContain('Nama ganda dengan varian di baris 2');
    expect(errors[3]).toEqual([
      'SKU dan barcode varian dibuat otomatis: kosongkan kolom ini',
      'Kategori dan satuan harus sama dengan baris 2',
      'Harga modal harus sama dengan baris 2',
    ]);
  });

  it('asks for the colour on a row of a product whose other rows have one', () => {
    expect(
      errorsOf(['Kaos;65.000;;;S;Hitam;;', 'Kaos;65.000;;;M;;;'])[1],
    ).toContain('Isi warna, seperti baris lain produk ini');
  });

  it('marks every row of a product with variants when one row is marked', () => {
    const rows = readRows(
      [head, 'Kaos;65.000;;;S;;;', 'Kaos;abc;;;M;;;'].join('\n'),
    );
    spreadGroupErrors(rows);
    expect(rows[0].errors).toEqual([
      'Tidak disimpan: varian di baris 3 perlu diperbaiki',
    ]);
  });
});
