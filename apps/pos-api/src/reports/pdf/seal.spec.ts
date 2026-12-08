import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { PdfBuilder } from './pdf-document';
import { addSealPlaceholder, signPdf } from './seal';

/* eslint-disable @typescript-eslint/no-unsafe-call */
// node-forge comes with @signpdf/signer-p12 and has no types here; the test only makes a throwaway key with it.
const forge: any = createRequire(__filename)('node-forge');

/** A self-signed seal key as PKCS#12, the shape `POS_PDF_SEAL_P12` holds (base64 of these bytes). */
function testP12(passphrase: string): Buffer {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.now() - 60_000);
  cert.validity.notAfter = new Date(Date.now() + 86_400_000);
  const name = [{ name: 'commonName', value: 'UMKMall POS test seal' }];
  cert.setSubject(name);
  cert.setIssuer(name);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], passphrase, {
    algorithm: '3des',
  });
  return Buffer.from(forge.asn1.toDer(p12).getBytes(), 'binary');
}

describe('PDF seal', () => {
  it('signs the whole file once: the digest in the signature is the SHA-256 of every byte outside it', async () => {
    const b = new PdfBuilder(
      {
        storeName: 'Warung Bu Sari',
        title: 'Rapor usaha / Business report',
        period: '1 sampai 30 Nov 2026',
        generatedAt: '1 Des 2026, 10.00',
        actorName: 'Pemilik',
      },
      { pdfa: true, footerNote: 'Tidak diaudit.' },
    );
    b.note('Isi rapor.');
    b.attach('rapor-usaha.json', Buffer.from('{}'), 'application/json', 'x');
    const unsigned = await b.finish((doc) =>
      addSealPlaceholder(doc, {
        reason: 'Rapor usaha uji',
        location: 'Indonesia',
        name: 'UMKMall POS',
      }),
    );
    const signed = await signPdf(unsigned, {
      p12: testP12('rahasia'),
      passphrase: 'rahasia',
    });

    const text = signed.toString('latin1');
    const range = /\/ByteRange \[(\d+) (\d+) (\d+) (\d+)\]/.exec(text);
    expect(range).not.toBeNull();
    const [a, b1, c, d] = range!.slice(1).map(Number);
    expect(a).toBe(0);
    expect(c + d).toBe(signed.length);
    // The gap is exactly the hex signature between < and >.
    const hex = text.slice(b1 + 1, c - 1);
    expect(hex.replace(/0+$/, '').length).toBeGreaterThan(1000);
    const covered = Buffer.concat([
      signed.subarray(a, a + b1),
      signed.subarray(c, c + d),
    ]);
    const msg = forge.pkcs7.messageFromAsn1(
      forge.asn1.fromDer(
        forge.util.createBuffer(Buffer.from(hex, 'hex').toString('binary')),
        { parseAllBytes: false },
      ),
    );
    const digestAttr = msg.rawCapture.authenticatedAttributes.find(
      (attr: any) =>
        forge.asn1.derToOid(attr.value[0].value) ===
        forge.pki.oids.messageDigest,
    );
    const digest = Buffer.from(
      digestAttr.value[1].value[0].value,
      'binary',
    ).toString('hex');
    expect(digest).toBe(createHash('sha256').update(covered).digest('hex'));
    // One byte changed outside the signature no longer matches.
    const tampered = Buffer.from(covered);
    tampered[100] ^= 1;
    expect(createHash('sha256').update(tampered).digest('hex')).not.toBe(
      digest,
    );
    // Still PDF/A-3b, with the seal as the only form field.
    expect(text).toContain('<pdfaid:part>3</pdfaid:part>');
    expect(text).toContain('/SigFlags 3');
    expect(text).toContain('/SubFilter /adbe.pkcs7.detached');
  }, 60_000);
});
