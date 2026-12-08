import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { codedError } from '../common/validation';
import type { Db } from '../db/db.module';
import { InjectDb } from '../db/db.module';
import { MAX_BYTES, withExportSlot } from '../reports/pdf/export-limits';
import { dateTimeLabel } from '../reports/pdf/format';
import { PdfTooLargeError } from '../reports/pdf/pdf-document';
import { addSealPlaceholder, sealKey, signPdf } from '../reports/pdf/seal';
import { ReportsService } from '../reports/reports.service';
import type { PosSession } from '../tenancy/session';
import { AGENT_LABEL } from '../db/schema/sales';
import {
  BusinessHealthService,
  type HealthPeriod,
} from './business-health.service';
import {
  buildHealthPdf,
  documentId,
  healthCsv,
  healthJson,
} from './health-pdf';

/** Products printed on the PDF; the page and the CSV carry the rest. */
export const PDF_PRODUCTS = 10;

const TOO_LARGE =
  'Rapor terlalu panjang untuk satu PDF. Pilih periode yang lebih pendek.';

type Row = Record<string, unknown>;

export type HealthPdf = {
  filename: string;
  bytes: Buffer;
  documentId: string;
  sealed: boolean;
};

/**
 * "Rapor usaha" PDF for a bank or lender (plan 2026-12-08-001 U4, design 72): PDF/A-3b with the figures attached as
 * JSON and CSV, sealed when the server has a seal key. Built in memory, never stored.
 */
@Injectable()
export class HealthPdfService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly health: BusinessHealthService,
    private readonly reports: ReportsService,
  ) {}

  async build(s: PosSession, period: HealthPeriod): Promise<HealthPdf> {
    return withExportSlot(s.tenantId, async () => {
      const tz = await this.reports.timezone(s.tenantId);
      const [r, products, [store], [now]] = await Promise.all([
        this.health.report(s.tenantId, period),
        this.health.products(s.tenantId, period, {
          page: 1,
          perPage: PDF_PRODUCTS,
        }),
        this.db.execute(
          sql`select name, owner_name, address, phone from pos.store_profiles where tenant_id = ${s.tenantId}`,
        ),
        this.db.execute(
          sql`select to_char(now() at time zone ${tz}, 'YYYY-MM-DD HH24:MI') as t`,
        ),
      ]);
      const st = (store ?? {}) as Row;
      const identity = {
        name: (st.name as string | null) ?? 'Toko',
        ownerName: (st.owner_name as string | null) ?? null,
        address: (st.address as string | null) ?? null,
        phone: (st.phone as string | null) ?? null,
      };
      const docId = documentId(r, s.tenantId);
      const key = sealKey();
      const b = buildHealthPdf(
        r,
        products,
        {
          storeName: identity.name,
          storeAddress: identity.address ?? undefined,
          generatedAt: dateTimeLabel((now as Row).t as string),
          actorName: s.kind === 'agent' ? AGENT_LABEL : 'Pemilik',
        },
        identity,
        docId,
        key != null,
      );
      b.attach(
        'rapor-usaha.json',
        healthJson(
          r,
          { name: identity.name, ownerName: identity.ownerName },
          docId,
        ),
        'application/json',
        'Semua angka rapor / All figures of the report',
      );
      b.attach(
        'laba-rugi.csv',
        healthCsv(r),
        'text/csv',
        'Laba rugi per bulan / Monthly income statement',
      );
      let bytes: Buffer;
      try {
        bytes = await b.finish(
          key
            ? (doc) =>
                addSealPlaceholder(doc, {
                  reason: `Rapor usaha ${docId} dari catatan POS`,
                  location: 'Indonesia',
                  name: 'UMKMall POS',
                })
            : undefined,
        );
        if (key) bytes = await signPdf(bytes, key);
        if (bytes.length > MAX_BYTES) throw new PdfTooLargeError();
      } catch (e) {
        if (e instanceof PdfTooLargeError)
          throw codedError('EXPORT_TOO_LARGE', '_', TOO_LARGE);
        throw e;
      }
      return {
        filename: `rapor-usaha-${r.to}.pdf`,
        bytes,
        documentId: docId,
        sealed: key != null,
      };
    });
  }
}
