import { acceptableRedirect, redirectMatches } from './redirect';

describe('OAuth redirect URIs (plan 2026-12-13-001)', () => {
  it('accepts https, loopback http and private-use schemes only', () => {
    for (const ok of [
      'https://claude.ai/api/mcp/auth_callback',
      'http://127.0.0.1:1455/callback',
      'http://localhost/cb',
      'http://[::1]:8080/cb',
      'cursor.app:/oauth/callback',
    ])
      expect([ok, acceptableRedirect(ok) !== null]).toEqual([ok, true]);
    for (const bad of [
      'http://example.com/cb',
      'https://example.com/cb#frag',
      'https://u:p@example.com/cb',
      'javascript:alert(1)',
      'data:text/html,x',
      'file:///etc/passwd',
      'relative/path',
      'myapp:/cb',
    ])
      expect([bad, acceptableRedirect(bad)]).toEqual([bad, null]);
  });

  it('matches exactly, except a loopback port (RFC 8252 7.3)', () => {
    const reg = [
      'http://127.0.0.1/callback',
      'https://claude.ai/api/mcp/auth_callback',
    ];
    expect(
      redirectMatches('https://claude.ai/api/mcp/auth_callback', reg),
    ).toBe(true);
    expect(
      redirectMatches('https://claude.ai/api/mcp/auth_callback/', reg),
    ).toBe(false);
    expect(redirectMatches('http://127.0.0.1:61234/callback', reg)).toBe(true);
    expect(redirectMatches('http://127.0.0.1:61234/other', reg)).toBe(false);
    expect(redirectMatches('http://localhost:61234/callback', reg)).toBe(false);
    expect(redirectMatches('https://evil.example/callback', reg)).toBe(false);
  });
});
