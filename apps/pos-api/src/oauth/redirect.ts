// Plan 2026-12-13-001: which redirect URIs a client may use, and when a requested one matches a registered one.

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

export function isLoopback(url: URL): boolean {
  return url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname);
}

/**
 * A redirect URI a client may register: absolute, no fragment, no credentials, and https, a loopback http address
 * (a CLI's local listener, RFC 8252 7.3) or a private-use scheme of a native app (`com.example.app:/cb`, RFC 8252 7.1).
 * Never `javascript:`, `data:` or `file:`.
 */
export function acceptableRedirect(raw: string): URL | null {
  if (raw.length > 2000) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.hash || raw.includes('#') || url.username || url.password)
    return null;
  if (url.protocol === 'https:') return url;
  if (isLoopback(url)) return url;
  // A private-use scheme names a reverse domain: at least one dot, letters, digits, '+', '-' and '.'.
  if (/^[a-z][a-z0-9+.-]*\.[a-z0-9+.-]+:$/.test(url.protocol)) {
    if (['javascript:', 'data:', 'file:', 'vbscript:'].includes(url.protocol))
      return null;
    return url;
  }
  return null;
}

/**
 * True when the requested redirect URI is one the client registered. Exact string match, except that a loopback
 * address may come on any port (RFC 8252 7.3: a CLI opens whatever port is free), with the same host and path.
 */
export function redirectMatches(
  requested: string,
  registered: readonly string[],
): boolean {
  if (registered.includes(requested)) return true;
  const req = acceptableRedirect(requested);
  if (!req || !isLoopback(req)) return false;
  return registered.some((r) => {
    const reg = acceptableRedirect(r);
    return (
      !!reg &&
      isLoopback(reg) &&
      reg.hostname === req.hostname &&
      reg.pathname === req.pathname &&
      reg.search === req.search
    );
  });
}
