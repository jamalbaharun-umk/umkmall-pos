/**
 * Most report tests were written when CSV used commas and no byte order mark. The export now uses semicolons and a BOM
 * (UMK-2182), so importing this file makes `res.text` of a `text/csv` response read in the old shape; `res.rawText`
 * is the bytes as sent, and `test/csv-format.e2e-spec.ts` pins those.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Response = require('superagent/lib/node/response') as {
  prototype: object;
};

const key = Symbol('raw');
Object.defineProperty(Response.prototype, 'text', {
  configurable: true,
  get(this: { [key]?: string; headers?: Record<string, string> }) {
    const raw = this[key];
    if (typeof raw !== 'string') return raw;
    return (this.headers?.['content-type'] ?? '').startsWith('text/csv')
      ? raw.slice(raw.charCodeAt(0) === 0xfeff ? 1 : 0).replace(/;/g, ',')
      : raw;
  },
  set(this: { [key]?: string }, v: string) {
    this[key] = v;
  },
});
Object.defineProperty(Response.prototype, 'rawText', {
  configurable: true,
  get(this: { [key]?: string }) {
    return this[key];
  },
});
