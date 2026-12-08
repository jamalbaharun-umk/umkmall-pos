import { SignPdf } from '@signpdf/signpdf';
import { P12Signer } from '@signpdf/signer-p12';
import {
  DEFAULT_BYTE_RANGE_PLACEHOLDER,
  SIG_FLAGS,
  SUBFILTER_ADOBE_PKCS7_DETACHED,
} from '@signpdf/utils';
import { loadEnv } from '../../config';

/**
 * The digital seal of the store-report PDF (plan 2026-12-08-001): a PKCS#7 detached signature (SHA-256) over the
 * whole file, so any change after it is made shows. The key is the server's own (`POS_PDF_SEAL_P12`), not the owner's:
 * it says "this file came from UMKMall POS unchanged", never that the figures were audited. Level 2 replaces it with
 * a certified (PSrE) certificate. The key and passphrase are read only here and never logged.
 */

/** Room for the signature: a 2048 or 4096-bit key with its certificate chain fits in 16 KB of hex. */
const SIGNATURE_LENGTH = 8192;

export type SealKey = { p12: Buffer; passphrase: string };

/** The configured seal key, or null when none is set. */
export function sealKey(): SealKey | null {
  const env = loadEnv();
  if (!env.POS_PDF_SEAL_P12) return null;
  return {
    p12: Buffer.from(env.POS_PDF_SEAL_P12, 'base64'),
    passphrase: env.POS_PDF_SEAL_PASSPHRASE,
  };
}

/**
 * Adds the signature dictionary and its invisible field to the current page, before the document ends. The widget has
 * no area and the Print flag, as PDF/A asks of an annotation without an appearance.
 */
export function addSealPlaceholder(
  doc: PDFKit.PDFDocument,
  info: { reason: string; location: string; name: string },
): void {
  // pdfkit's references are untyped here; the shape is pdfkit's own (see @signpdf/placeholder-pdfkit).
  /* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
  const pdf = doc as any;
  const signature = pdf.ref({
    Type: 'Sig',
    Filter: 'Adobe.PPKLite',
    SubFilter: SUBFILTER_ADOBE_PKCS7_DETACHED,
    ByteRange: [
      0,
      DEFAULT_BYTE_RANGE_PLACEHOLDER,
      DEFAULT_BYTE_RANGE_PLACEHOLDER,
      DEFAULT_BYTE_RANGE_PLACEHOLDER,
    ],
    Contents: Buffer.from(String.fromCharCode(0).repeat(SIGNATURE_LENGTH)),
    Reason: new String(info.reason),
    M: new Date(),
    Location: new String(info.location),
    Name: new String(info.name),
    Prop_Build: { Filter: { Name: 'Adobe.PPKLite' } },
  });
  // Our own form dictionary, not pdfkit's initForm: that one names a form font and asks for appearances, which a
  // PDF/A file may not do. The only field is the seal.
  const form = pdf.ref({
    Type: 'AcroForm',
    SigFlags: SIG_FLAGS.SIGNATURES_EXIST | SIG_FLAGS.APPEND_ONLY,
    Fields: [],
  });
  // pdfkit's own end step would treat an AcroForm in the catalog as its form and ask for a form font; the catalog
  // gets ours only at that step, after which pdfkit writes the catalog as it is.
  pdf.endAcroForm = () => {
    pdf._root.data.AcroForm = form;
    return pdf;
  };
  const widget = pdf.ref({
    Type: 'Annot',
    Subtype: 'Widget',
    FT: 'Sig',
    F: 4,
    Rect: [0, 0, 0, 0],
    V: signature,
    T: new String('Segel UMKMall POS'),
    P: pdf.page.dictionary,
  });
  pdf.page.annotations.push(widget);
  form.data.Fields.push(widget);
  signature.end();
  widget.end();
  form.end();
  /* eslint-enable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
}

/** Fills the placeholder with the signature over every byte outside it. */
export async function signPdf(bytes: Buffer, key: SealKey): Promise<Buffer> {
  const signer = new P12Signer(key.p12, { passphrase: key.passphrase });
  return new SignPdf().sign(bytes, signer);
}
