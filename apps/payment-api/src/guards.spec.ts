import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

// Source guards: rules a green e2e suite would not catch (CLAUDE.md, payment-api section).
const SRC = __dirname;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return name.endsWith('.ts') && !name.endsWith('.spec.ts') ? [full] : [];
  });
}

const files = sourceFiles(SRC).map((f) => ({
  f: path.relative(SRC, f),
  text: readFileSync(f, 'utf8'),
}));

const offenders = (pattern: RegExp, allowed: string[] = []) =>
  files
    .filter(({ f }) => !allowed.includes(f))
    .filter(({ text }) => pattern.test(text))
    .map(({ f }) => f);

describe('payment-api source guards', () => {
  it('sees the source tree', () => {
    expect(files.length).toBeGreaterThanOrEqual(15);
  });

  it('never uses console (log through Nest Logger, without keys or references)', () => {
    expect(offenders(/\bconsole\.\w+\(/)).toEqual([]);
  });

  it('never reads a tenant id from the request body, query or params', () => {
    expect(
      offenders(/(body|query|params|input)\s*(\.|\[['"])\s*tenant_?[iI]d/),
    ).toEqual([]);
    expect(offenders(/@(Body|Query|Param)\(\s*['"]tenant_?[iI]d['"]/)).toEqual(
      [],
    );
  });

  it('reads the service key and the tenant header only in auth/service.guard.ts', () => {
    const guard = path.join('auth', 'service.guard.ts');
    expect(
      offenders(/['"]x-(payment-service-key|tenant-id)['"]/i, [guard]),
    ).toEqual([]);
    expect(offenders(/\.PAYMENT_SERVICE_KEY\b/, [guard])).toEqual([]);
  });

  // Singapay is the one payment gateway, and its client the one file that calls out of the process.
  it('calls out of the process only in adapters/singapay/singapay.client.ts', () => {
    const client = path.join('adapters', 'singapay', 'singapay.client.ts');
    const callsOut =
      /\bfetch\(|from ['"](node:)?(https?|http2|net|tls|dgram)['"]|\b(axios|undici)\b/;
    expect(offenders(callsOut, [client])).toEqual([]);
    expect(offenders(callsOut)).toEqual([client]);
  });

  it('reads the Singapay credentials only where the gateway is built', () => {
    expect(
      offenders(/\.SINGAPAY_(CLIENT_ID|CLIENT_SECRET|API_KEY)\b/, [
        'config.ts',
        path.join('adapters', 'adapters.module.ts'),
      ]),
    ).toEqual([]);
  });

  it('never handles money as a float', () => {
    expect(
      offenders(/\b(toFixed|parseFloat)\(|\b(numeric|decimal|real)\(/),
    ).toEqual([]);
  });
});
