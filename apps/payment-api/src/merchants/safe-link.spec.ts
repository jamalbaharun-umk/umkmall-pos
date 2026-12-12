import { isSafeLink } from './merchants.service';

describe('isSafeLink (security audit 2026-12-04)', () => {
  it('takes only a plain https address', () => {
    expect(isSafeLink('https://sandbox-payment-b2b.singapay.id/kyb/abc')).toBe(
      true,
    );
    expect(isSafeLink('http://gateway.test/verify')).toBe(false);
    expect(isSafeLink('javascript:alert(1)')).toBe(false);
    expect(isSafeLink('data:text/html,hi')).toBe(false);
    expect(isSafeLink('https://user:pw@gateway.test/')).toBe(false);
    expect(isSafeLink('not a url')).toBe(false);
  });
});
