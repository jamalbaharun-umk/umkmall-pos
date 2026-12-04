import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';
import { toCsv } from '../src/reports/csv';

describe('CSV format (UMK-2182)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
  });

  it('toCsv: semicolon between cells, a byte order mark first, cells with ; quoted, formulas neutralised', () => {
    const out = toCsv(
      ['A', 'B'],
      [
        ['x;y', '=1+1'],
        ['plain, comma', 3],
      ],
    );
    expect(out).toBe('﻿A;B\r\n"x;y";\'=1+1\r\n"plain, comma";3\r\n');
  });

  it('a report download starts with the byte order mark and uses semicolons', async () => {
    const s = await createStore();
    // Read the bytes as sent: the text parser may drop a leading byte order mark.
    const res = await request(app.getHttpServer())
      .get('/reports/shifts/csv?from=2026-11-01&to=2026-11-02')
      .set('Authorization', s.auth)
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const raw = (res.body as Buffer).toString('utf8');
    expect(raw.charCodeAt(0)).toBe(0xfeff);
    expect(raw.split('\r\n')[0]).toBe(
      '﻿Kasir;Buka;Tutup;Transaksi;Uang masuk dari jualan;Harga beli barang;Untung dari jualan;Pembulatan;Kas awal;Pembayaran kasbon;Kas masuk;Kas keluar;Harusnya ada;Uang di laci;Uang kurang/lebih',
    );
  });
});
