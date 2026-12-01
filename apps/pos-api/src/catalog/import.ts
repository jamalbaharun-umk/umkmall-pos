/**
 * UMK-2129: product import from a CSV file (an Excel sheet saved as CSV, or a Moka/Majoo export). Pure: parsing,
 * header mapping and the checks of one row. What needs the database (SKU, barcode or name already in the store) is
 * added by ImportService. Every message is Indonesian and names the row (the header is row 1).
 */

/** At most this many product rows per file (a6-16: raised from 500, a shop's whole list fits one file). */
export const IMPORT_MAX_ROWS = 2_000;
/** The CSV text the routes take (the JSON body limit of the import routes is set in http.ts). */
export const IMPORT_MAX_CHARS = 1_600_000;

export type ImportField =
  | 'name'
  | 'sellingPrice'
  | 'costPrice'
  | 'sku'
  | 'category'
  | 'unit'
  | 'barcode'
  | 'stock'
  | 'size'
  | 'color'
  | 'packName'
  | 'packQty'
  | 'packPrice'
  | 'tierMinQty'
  | 'tierPrice'
  | 'expiresAt';

/** Header names per field, compared lower case with spaces, dots, dashes and underscores removed. */
const HEADERS: Record<ImportField, string[]> = {
  name: [
    'nama',
    'namaproduk',
    'namabarang',
    'name',
    'productname',
    'itemname',
    'produk',
    'barang',
  ],
  sellingPrice: ['hargajual', 'harga', 'price', 'sellingprice', 'hargajualrp'],
  costPrice: [
    'hargamodal',
    'modal',
    'hpp',
    'cost',
    'costprice',
    'hargabeli',
    'hargapokok',
  ],
  sku: ['sku', 'kode', 'kodeproduk', 'kodebarang', 'code', 'itemcode'],
  category: ['kategori', 'category', 'kategoriproduk'],
  unit: ['satuan', 'unit', 'uom'],
  barcode: ['barcode', 'kodebarcode', 'ean'],
  stock: [
    'stok',
    'stock',
    'stokawal',
    'qty',
    'quantity',
    'kuantitas',
    'jumlah',
    'jumlahstok',
  ],
  // UMK-2163: rows that share a name and carry a size and/or colour become one product with variants.
  size: ['ukuran', 'size', 'varianukuran', 'variansize'],
  color: ['warna', 'color', 'colour', 'varianwarna', 'variancolor'],
  // a6-16: one bigger unit (a dus of 24 at its own price), one wholesale tier and the opening stock's expiry date.
  packName: ['satuanlain', 'satuanbesar', 'satuan2', 'kemasan', 'packunit'],
  packQty: ['isi', 'isisatuanlain', 'isidus', 'isikemasan', 'packqty'],
  packPrice: [
    'hargasatuanlain',
    'hargadus',
    'hargakemasan',
    'hargapack',
    'packprice',
  ],
  tierMinQty: [
    'mingrosir',
    'minimalgrosir',
    'jumlahgrosir',
    'beligrosir',
    'wholesaleminqty',
  ],
  tierPrice: ['hargagrosir', 'grosir', 'wholesaleprice'],
  expiresAt: [
    'kedaluwarsa',
    'kadaluarsa',
    'kadaluwarsa',
    'tanggalkedaluwarsa',
    'expired',
    'expiry',
    'expirydate',
    'exp',
  ],
};

const key = (h: string) => h.toLowerCase().replace(/[\s._\-()]/g, '');

/** A whole-file refusal (422 `CSV_INVALID`): nothing is read and nothing is saved. */
export class ImportFileError extends Error {}

/** RFC 4180 records with the delimiter of the header line (`;` from an Indonesian Excel, `,` or a tab). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const count = (c: string) => firstLine.split(c).length - 1;
  const delim = [';', ',', '\t'].reduce(
    (best, c) => (count(c) > count(best) ? c : best),
    ',',
  );
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delim) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (quoted)
    throw new ImportFileError('Ada tanda kutip (") yang tidak ditutup.');
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

/**
 * Whole rupiah from a cell: "68000", "68.000", "68,000", "Rp 68.000", "68.000,00". Null for a blank cell, NaN for
 * anything else ("abc", "1,5", "-1"): money is integer rupiah, never a float.
 */
export function parseMoney(raw: string): number | null {
  let t = raw
    .trim()
    .replace(/^rp\.?\s*/i, '')
    .replace(/\s/g, '');
  if (t === '') return null;
  // A zero fraction ("68.000,00", "68,000.00", "68000,00") is whole rupiah; the rest must parse without it.
  const whole = /^(.+)[.,]00$/.exec(t);
  if (whole && /^\d+$|^\d{1,3}(?:[.,]\d{3})+$/.test(whole[1])) t = whole[1];
  if (/^\d+$/.test(t)) return Number(t);
  const grouped = /^\d{1,3}(?:([.,])\d{3})(?:\1\d{3})*$/.exec(t);
  if (grouped) return Number(t.replace(/[.,]/g, ''));
  return NaN;
}

const MONEY_MAX = 1_000_000_000_000;

/**
 * a6-16: an expiry date as `YYYY-MM-DD` from "2027-01-31", "31/01/2027", "31-01-2027" or "31.1.2027" (an Indonesian
 * sheet writes the day first). Null for a blank cell, undefined for anything else or a date that does not exist.
 */
export function parseDate(raw: string): string | null | undefined {
  const t = raw.trim();
  if (!t) return null;
  let y: number, m: number, d: number;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (dmy) [d, m, y] = [Number(dmy[1]), Number(dmy[2]), Number(dmy[3])];
  else return undefined;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  )
    return undefined;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** A whole number cell ("24", "1.000"); null when blank, NaN when not a whole number. */
function parseCount(raw: string): number | null {
  const t = raw.trim().replace(/\./g, '');
  if (!t) return null;
  return /^\d+$/.test(t) ? Number(t) : NaN;
}

export type ImportRow = {
  /** Row number in the file (the header is row 1). */
  row: number;
  name: string;
  sellingPrice: number | null;
  costPrice: number | null;
  sku: string | null;
  category: string | null;
  unit: string | null;
  barcode: string | null;
  /** Opening stock; null = the product does not track stock ("Tanpa stok"). */
  stock: number | null;
  /** UMK-2163: a variant row has a size and/or colour; rows with the same name are one product. */
  size: string | null;
  color: string | null;
  /** a6-16: one bigger unit sold whole ("Dus", 24 pcs, Rp78.000). */
  pack: { name: string; unitQty: number; price: number } | null;
  /** a6-16: one wholesale tier (from `minQty` pcs, each at `price`). */
  tier: { minQty: number; price: number } | null;
  /** a6-16: expiry of the opening stock, `YYYY-MM-DD`. */
  expiresAt: string | null;
  errors: string[];
};

/** The header row mapped to fields; a column with an unknown header is ignored. */
export function mapHeader(
  header: string[],
): Partial<Record<ImportField, number>> {
  const map: Partial<Record<ImportField, number>> = {};
  header.forEach((h, i) => {
    const k = key(h);
    for (const f of Object.keys(HEADERS) as ImportField[])
      if (map[f] === undefined && HEADERS[f].includes(k)) map[f] = i;
  });
  if (map.name === undefined || map.sellingPrice === undefined)
    throw new ImportFileError(
      'Kolom "Nama" dan "Harga jual" wajib ada di baris pertama.',
    );
  return map;
}

/**
 * UMK-2177: what the preview tells the owner about the header line: each column the import reads (and as which
 * field), and each one it ignores, so a column named "Quantity" or "Stok" is never silently dropped.
 */
export function readColumns(text: string): {
  read: { header: string; field: ImportField }[];
  ignored: string[];
} {
  const header = parseCsv(text)[0] ?? [];
  const map = mapHeader(header);
  const read: { header: string; field: ImportField }[] = [];
  const ignored: string[] = [];
  header.forEach((h, i) => {
    const field = (Object.keys(map) as ImportField[]).find((f) => map[f] === i);
    if (field) read.push({ header: h.trim(), field });
    else if (h.trim()) ignored.push(h.trim());
  });
  return { read, ignored };
}

/** Every row of the file with its own errors (checks of the row alone and duplicates inside the file). */
export function readRows(text: string): ImportRow[] {
  if (text.length > IMPORT_MAX_CHARS)
    throw new ImportFileError(
      `Berkas terlalu besar. Maksimal ${IMPORT_MAX_ROWS.toLocaleString('id-ID')} baris produk.`,
    );
  const records = parseCsv(text);
  if (records.length === 0) throw new ImportFileError('Berkas ini kosong.');
  const map = mapHeader(records[0]);
  const data = records.slice(1);
  if (data.length === 0)
    throw new ImportFileError('Berkas ini kosong: hanya ada baris judul.');
  if (data.length > IMPORT_MAX_ROWS)
    throw new ImportFileError(
      `Berkas berisi ${data.length} baris produk. Maksimal ${IMPORT_MAX_ROWS} baris per impor.`,
    );
  const cell = (r: string[], f: ImportField) =>
    map[f] === undefined ? '' : (r[map[f]] ?? '').trim();
  const rows = data.map((r, i): ImportRow => {
    const errors: string[] = [];
    const name = cell(r, 'name');
    if (!name) errors.push('Nama wajib diisi');
    else if (name.length > 120) errors.push('Nama maksimal 120 karakter');
    const price = parseMoney(cell(r, 'sellingPrice'));
    if (price === null) errors.push('Harga jual wajib diisi');
    else if (Number.isNaN(price))
      errors.push('Harga jual bukan angka rupiah bulat');
    else if (price <= 0) errors.push('Harga jual harus lebih dari 0');
    else if (price > MONEY_MAX) errors.push('Harga jual terlalu besar');
    const cost = parseMoney(cell(r, 'costPrice'));
    if (cost !== null && Number.isNaN(cost))
      errors.push('Harga modal bukan angka rupiah bulat');
    else if (
      cost !== null &&
      price !== null &&
      !Number.isNaN(price) &&
      cost > price
    )
      errors.push('Harga modal melebihi harga jual');
    const sku = cell(r, 'sku') || null;
    if (sku && (/\s/.test(sku) || sku.length < 3 || sku.length > 64))
      errors.push('SKU 3 sampai 64 karakter tanpa spasi');
    const barcode = cell(r, 'barcode') || null;
    if (
      barcode &&
      (/\s/.test(barcode) || barcode.length < 3 || barcode.length > 64)
    )
      errors.push('Barcode 3 sampai 64 karakter tanpa spasi');
    const category = cell(r, 'category') || null;
    if (category && category.length > 120)
      errors.push('Kategori maksimal 120 karakter');
    const unit = cell(r, 'unit') || null;
    if (unit && unit.length > 20) errors.push('Satuan maksimal 20 karakter');
    const stockText = cell(r, 'stock');
    let stock: number | null = null;
    if (stockText) {
      if (!/^\d+$/.test(stockText.replace(/\./g, '')))
        errors.push('Stok harus bilangan bulat');
      else {
        stock = Number(stockText.replace(/\./g, ''));
        if (stock > 1_000_000) errors.push('Stok terlalu besar');
      }
    }
    const size = cell(r, 'size') || null;
    if (size && size.length > 30) errors.push('Ukuran maksimal 30 karakter');
    const color = cell(r, 'color') || null;
    if (color && color.length > 30) errors.push('Warna maksimal 30 karakter');
    // a6-16: the bigger unit is its three cells together, the tier its two; half of one is a mistake, not a skip.
    let pack: ImportRow['pack'] = null;
    const packName = cell(r, 'packName');
    const packQty = parseCount(cell(r, 'packQty'));
    const packPrice = parseMoney(cell(r, 'packPrice'));
    if (packName || packQty !== null || packPrice !== null) {
      if (!packName || packQty === null || packPrice === null)
        errors.push(
          'Satuan lain perlu tiga kolom: Satuan lain, Isi, Harga satuan lain',
        );
      else if (packName.length > 20)
        errors.push('Satuan lain maksimal 20 karakter');
      else if (Number.isNaN(packQty) || packQty < 2 || packQty > 10_000)
        errors.push('Isi satuan lain harus bilangan bulat 2 sampai 10.000');
      else if (
        Number.isNaN(packPrice) ||
        packPrice <= 0 ||
        packPrice > MONEY_MAX
      )
        errors.push('Harga satuan lain bukan angka rupiah bulat');
      else pack = { name: packName, unitQty: packQty, price: packPrice };
    }
    let tier: ImportRow['tier'] = null;
    const tierMin = parseCount(cell(r, 'tierMinQty'));
    const tierPrice = parseMoney(cell(r, 'tierPrice'));
    if (tierMin !== null || tierPrice !== null) {
      if (tierMin === null || tierPrice === null)
        errors.push(
          'Harga grosir perlu dua kolom: Min grosir dan Harga grosir',
        );
      else if (Number.isNaN(tierMin) || tierMin < 2 || tierMin > 1_000_000)
        errors.push('Min grosir harus bilangan bulat, paling sedikit 2');
      else if (
        Number.isNaN(tierPrice) ||
        tierPrice <= 0 ||
        tierPrice > MONEY_MAX
      )
        errors.push('Harga grosir bukan angka rupiah bulat');
      else tier = { minQty: tierMin, price: tierPrice };
    }
    const expiry = parseDate(cell(r, 'expiresAt'));
    if (expiry === undefined)
      errors.push('Tanggal kedaluwarsa tidak dikenal. Contoh: 31/01/2027');
    else if (expiry && !stock)
      errors.push('Tanggal kedaluwarsa perlu stok awal');
    if ((size || color) && (pack || tier || expiry))
      errors.push(
        'Satuan lain, harga grosir dan kedaluwarsa belum bisa untuk produk bervarian: atur di layar produk',
      );
    return {
      row: i + 2,
      name,
      sellingPrice: price !== null && !Number.isNaN(price) ? price : null,
      costPrice: cost !== null && !Number.isNaN(cost) ? cost : null,
      sku,
      category,
      unit,
      barcode,
      stock,
      size,
      color,
      pack,
      tier,
      expiresAt: expiry ?? null,
      errors,
    };
  });
  // Duplicates inside the file: the first row keeps its place, a later one is reported (never merged).
  const firstOf = (pick: (r: ImportRow) => string | null, label: string) => {
    const seen = new Map<string, number>();
    for (const r of rows) {
      const v = pick(r);
      if (!v) continue;
      const k = v.toLowerCase();
      const first = seen.get(k);
      if (first !== undefined)
        r.errors.push(`${label} ganda dengan baris ${first}`);
      else seen.set(k, r.row);
    }
  };
  firstOf((r) => r.sku, 'SKU');
  firstOf((r) => r.barcode, 'Barcode');
  // A variant row repeats its product's name; its size and colour must differ instead.
  firstOf((r) => (r.size || r.color ? null : r.name || null), 'Nama');
  firstOf(
    (r) =>
      r.name && (r.size || r.color)
        ? `${r.name}|${r.size ?? ''}|${r.color ?? ''}`
        : null,
    'Varian',
  );
  checkGroups(rows);
  return rows;
}

const MAX_GROUP_OPTIONS = 20;
const MAX_GROUP_VARIANTS = 100;

/** The rows of one product with variants, keyed by its lower-case name, in file order. */
export function variantGroups(rows: ImportRow[]): Map<string, ImportRow[]> {
  const groups = new Map<string, ImportRow[]>();
  for (const r of rows) {
    if (!r.name || !(r.size || r.color)) continue;
    const k = r.name.toLowerCase();
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return groups;
}

/** The distinct values in file order, compared lower case (the first spelling wins). */
const distinct = (xs: Array<string | null>) =>
  xs.reduce<string[]>(
    (out, x) =>
      x && !out.some((o) => o.toLowerCase() === x.toLowerCase())
        ? [...out, x]
        : out,
    [],
  );

/** The sizes and colours a group's rows name, and the combinations they must cover. */
export function groupOptions(group: ImportRow[]) {
  return {
    sizes: distinct(group.map((r) => r.size)),
    colors: distinct(group.map((r) => r.color)),
  };
}

/**
 * The checks of a product with variants as a whole (UMK-2163): the rows share category, unit and cost, name every
 * size × colour exactly once (the product screen's rule), and leave SKU and barcode to the store, which numbers each
 * variant itself. A plain row with the name of a variant product is a duplicate.
 */
function checkGroups(rows: ImportRow[]) {
  const groups = variantGroups(rows);
  for (const r of rows)
    if (r.name && !(r.size || r.color) && groups.has(r.name.toLowerCase()))
      r.errors.push(
        `Nama ganda dengan varian di baris ${groups.get(r.name.toLowerCase())![0].row}`,
      );
  for (const group of groups.values()) {
    const [first] = group;
    for (const r of group) {
      if (r.name.length > 80)
        r.errors.push('Nama produk bervarian maksimal 80 karakter');
      if (r.sku || r.barcode)
        r.errors.push(
          'SKU dan barcode varian dibuat otomatis: kosongkan kolom ini',
        );
      if (r === first) continue;
      const same = (a: string | null, b: string | null) =>
        (a ?? '').toLowerCase() === (b ?? '').toLowerCase();
      if (!same(r.category, first.category) || !same(r.unit, first.unit))
        r.errors.push(
          `Kategori dan satuan harus sama dengan baris ${first.row}`,
        );
      if (r.costPrice !== first.costPrice)
        r.errors.push(`Harga modal harus sama dengan baris ${first.row}`);
    }
    const { sizes, colors } = groupOptions(group);
    if (sizes.length > MAX_GROUP_OPTIONS || colors.length > MAX_GROUP_OPTIONS)
      first.errors.push(
        `Maksimal ${MAX_GROUP_OPTIONS} ukuran dan ${MAX_GROUP_OPTIONS} warna`,
      );
    for (const r of group) {
      if (sizes.length && !r.size)
        r.errors.push('Isi ukuran, seperti baris lain produk ini');
      if (colors.length && !r.color)
        r.errors.push('Isi warna, seperti baris lain produk ini');
    }
    const grid = (colors.length ? colors : [null]).flatMap((c) =>
      (sizes.length ? sizes : [null]).map((sz) => ({ size: sz, color: c })),
    );
    if (grid.length > MAX_GROUP_VARIANTS) {
      first.errors.push(`Maksimal ${MAX_GROUP_VARIANTS} kombinasi varian`);
      continue;
    }
    const has = (sz: string | null, c: string | null) =>
      group.some(
        (r) =>
          (r.size ?? '').toLowerCase() === (sz ?? '').toLowerCase() &&
          (r.color ?? '').toLowerCase() === (c ?? '').toLowerCase(),
      );
    const missing = grid.filter((g) => !has(g.size, g.color));
    if (missing.length) {
      const names = missing
        .slice(0, 3)
        .map((g) => [g.color, g.size].filter(Boolean).join(' '));
      first.errors.push(
        `Varian belum lengkap: tambah baris ${names.join(', ')}${missing.length > 3 ? ` dan ${missing.length - 3} lainnya` : ''}`,
      );
    }
  }
}

/** A product with variants is saved whole or not at all: one marked row marks its other rows. */
export function spreadGroupErrors(rows: ImportRow[]) {
  for (const group of variantGroups(rows).values()) {
    const bad = group.find((r) => r.errors.length);
    if (!bad) continue;
    for (const r of group)
      if (!r.errors.length)
        r.errors.push(
          `Tidak disimpan: varian di baris ${bad.row} perlu diperbaiki`,
        );
  }
}
