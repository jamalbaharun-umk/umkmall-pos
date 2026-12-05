import { safeLinkOf } from './payments.client';

describe('safeLinkOf (security audit 2026-12-04)', () => {
  it('passes only a plain https address to the owner', () => {
    expect(safeLinkOf('https://gateway.test/verify/1')).toBe(
      'https://gateway.test/verify/1',
    );
    expect(safeLinkOf('javascript:alert(1)')).toBeNull();
    expect(safeLinkOf('http://gateway.test/')).toBeNull();
    expect(safeLinkOf('https://a:b@gateway.test/')).toBeNull();
  });
});
