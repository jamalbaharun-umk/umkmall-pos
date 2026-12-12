import {
  isPublicAddress,
  metadataUrl,
  parseDocument,
  publicOnlyLookup,
} from './client-metadata';

describe('client metadata documents (plan 2026-12-13-001)', () => {
  it('connects only to public addresses', () => {
    for (const a of [
      '127.0.0.1',
      '10.1.2.3',
      '172.20.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '224.0.0.1',
      '::1',
      '::',
      'fe80::1',
      'fd00::1',
      '2002:7f00:1::1',
      '2001:0:4136:e378:8000:63bf:3fff:fdd2',
      '::ffff:127.0.0.1',
      '::ffff:10.0.0.1',
      '::ffff:7f00:1',
      'not-an-ip',
    ])
      expect([a, isPublicAddress(a)]).toEqual([a, false]);
    for (const a of [
      '1.1.1.1',
      '142.250.4.100',
      '2606:4700::1111',
      '2001:4860:4860::8888',
      '::ffff:8.8.8.8',
    ])
      expect([a, isPublicAddress(a)]).toEqual([a, true]);
  });

  it('refuses a host that resolves to any private address', (done) => {
    const lookup = publicOnlyLookup(((
      _h: string,
      _o: object,
      cb: (e: null, a: { address: string; family: number }[]) => void,
    ) =>
      cb(null, [
        { address: '8.8.8.8', family: 4 },
        { address: '10.0.0.1', family: 4 },
      ])) as never);
    lookup('rebind.example', {}, (err) => {
      expect(err?.code).toBe('EADDRNOTPUBLIC');
      done();
    });
  });

  it('takes only https URLs with a path as metadata URLs', () => {
    expect(
      metadataUrl('https://claude.ai/oauth/mcp-client.json'),
    ).not.toBeNull();
    for (const bad of [
      'http://example.com/client.json',
      'https://example.com/',
      'https://user:pw@example.com/c.json',
      'https://example.com/c.json?x=1',
      'https://example.com/c.json#f',
      'https://127.0.0.1/c.json',
      'https://example.com:8443/c.json',
      'tcl_abc',
    ])
      expect([bad, metadataUrl(bad)]).toEqual([bad, null]);
  });

  it('checks the document against its URL', () => {
    const id = 'https://app.example.com/client.json';
    expect(
      parseDocument(id, {
        client_id: id,
        client_name: 'App',
        redirect_uris: ['http://127.0.0.1/cb'],
      }),
    ).toMatchObject({ name: 'App', redirectUris: ['http://127.0.0.1/cb'] });
    expect(
      parseDocument(id, {
        client_id: 'https://x.example/c.json',
        redirect_uris: ['http://127.0.0.1/cb'],
      }),
    ).toEqual({
      error: 'client_id_mismatch',
    });
    expect(
      parseDocument(id, {
        client_id: id,
        redirect_uris: ['http://evil.example/cb'],
      }),
    ).toEqual({
      error: 'invalid_redirect_uri',
    });
    expect(
      parseDocument(id, {
        client_id: id,
        redirect_uris: ['http://127.0.0.1/cb'],
        token_endpoint_auth_method: 'private_key_jwt',
      }),
    ).toEqual({ error: 'unsupported_auth_method' });
    expect(parseDocument(id, 'nope')).toEqual({
      error: 'invalid_client_metadata',
    });
    // No name: the host stands in.
    expect(
      parseDocument(id, {
        client_id: id,
        redirect_uris: ['https://app.example.com/cb'],
      }),
    ).toMatchObject({
      name: 'app.example.com',
    });
  });
});
