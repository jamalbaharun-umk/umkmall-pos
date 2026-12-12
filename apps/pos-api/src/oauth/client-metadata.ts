import { Injectable } from '@nestjs/common';
import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { z } from 'zod';
import { acceptableRedirect } from './redirect';

// Plan 2026-12-13-001: OAuth Client ID Metadata Documents. An MCP client's id is an https URL; the document there
// names the client and its redirect URIs. Fetching a URL a stranger chose is an SSRF door, so the fetch below goes
// only to public addresses (checked on the address actually connected to), follows no redirect, sends nothing of
// ours, and reads at most MAX_BYTES within TIMEOUT_MS.

export const MAX_BYTES = 10 * 1024;
export const TIMEOUT_MS = 5_000;
const CACHE_MS = 10 * 60 * 1000;
const CACHE_MAX = 500;

const blocked = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  blocked.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['100::', 64],
  // Teredo and 6to4 carry an IPv4 address inside, which may be a private one.
  ['2001::', 32],
  ['2002::', 16],
  ['2001:db8::', 32],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const)
  blocked.addSubnet(net, prefix, 'ipv6');

// Kept apart: Node matches an IPv4 address against an IPv4-mapped IPv6 rule, which would refuse every IPv4 address.
const mappedV4 = new BlockList();
mappedV4.addSubnet('::ffff:0:0', 96, 'ipv6');

/** True for an address on the public internet: never loopback, private, link-local, CGNAT, documentation or multicast. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, 'ipv4');
  if (family === 6) {
    // An IPv4-mapped address is judged as the IPv4 address it carries.
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
    if (mapped) return isPublicAddress(mapped[1]);
    // Any other spelling of an IPv4-mapped address (::ffff:7f00:1) is refused outright.
    if (mappedV4.check(address, 'ipv6')) return false;
    return !blocked.check(address, 'ipv6');
  }
  return false;
}

/** A client id that may name a metadata document: https, a path, no credentials, query or fragment. */
export function metadataUrl(clientId: string): URL | null {
  if (clientId.length > 2000) return null;
  let url: URL;
  try {
    url = new URL(clientId);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  if (url.hash || url.search || clientId.includes('#')) return null;
  if (url.pathname === '/' || url.pathname === '') return null;
  if (url.port && url.port !== '443') return null;
  // A literal address is never a client's identity.
  if (isIP(url.hostname.replace(/^\[|\]$/g, ''))) return null;
  return url;
}

const Document = z.object({
  client_id: z.string(),
  client_name: z.string().trim().min(1).max(100).optional(),
  client_uri: z.string().max(2000).optional(),
  redirect_uris: z.array(z.string()).min(1).max(20),
  token_endpoint_auth_method: z.string().optional(),
});

export type ClientMetadata = {
  clientId: string;
  name: string;
  clientUri?: string;
  redirectUris: string[];
};

/** The document, validated against the URL it came from, or a reason it is refused. */
export function parseDocument(
  clientId: string,
  body: unknown,
): ClientMetadata | { error: string } {
  const doc = Document.safeParse(body);
  if (!doc.success) return { error: 'invalid_client_metadata' };
  if (doc.data.client_id !== clientId) return { error: 'client_id_mismatch' };
  // Public clients only: a document that authenticates with a secret or a key is not one this server can check.
  const method = doc.data.token_endpoint_auth_method;
  if (method !== undefined && method !== 'none')
    return { error: 'unsupported_auth_method' };
  if (doc.data.redirect_uris.some((u) => !acceptableRedirect(u)))
    return { error: 'invalid_redirect_uri' };
  const host = new URL(clientId).hostname;
  let clientUri: string | undefined;
  if (doc.data.client_uri) {
    try {
      const u = new URL(doc.data.client_uri);
      if (u.protocol === 'https:') clientUri = u.toString();
    } catch {
      // ignored: the host of the client id is what the owner sees
    }
  }
  return {
    clientId,
    name: doc.data.client_name ?? host,
    clientUri,
    redirectUris: doc.data.redirect_uris,
  };
}

type Lookup = typeof dnsLookup;

/** Resolves the host and hands the connection only a public address (the one connected to is the one checked). */
export function publicOnlyLookup(lookup: Lookup = dnsLookup) {
  return (
    hostname: string,
    options: object,
    callback: (
      err: NodeJS.ErrnoException | null,
      address: string | LookupAddress[],
      family?: number,
    ) => void,
  ) => {
    lookup(hostname, { all: true }, (err, addresses) => {
      if (err) return callback(err, '');
      const list = addresses;
      if (!list.length || list.some((a) => !isPublicAddress(a.address))) {
        const refused: NodeJS.ErrnoException = new Error('address refused');
        refused.code = 'EADDRNOTPUBLIC';
        return callback(refused, '');
      }
      if ((options as { all?: boolean }).all) return callback(null, list);
      return callback(null, list[0].address, list[0].family);
    });
  };
}

/** GET of a metadata document over https to a public address. Resolves to the parsed JSON, or null for any failure. */
export function fetchPublicJson(url: URL): Promise<unknown> {
  return new Promise((resolve) => {
    const req = request(
      url,
      {
        method: 'GET',
        headers: { accept: 'application/json' },
        lookup: publicOnlyLookup(),
        timeout: TIMEOUT_MS,
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          return resolve(null);
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (c: Buffer) => {
          size += c.length;
          if (size > MAX_BYTES) {
            req.destroy();
            return resolve(null);
          }
          chunks.push(c);
        });
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          } catch {
            resolve(null);
          }
        });
        res.on('error', () => resolve(null));
      },
    );
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
    req.end();
  });
}

/** Fetches and caches client metadata documents. Tests replace `fetchJson`. */
@Injectable()
export class ClientMetadataFetcher {
  private readonly cache = new Map<
    string,
    { at: number; value: ClientMetadata | { error: string } }
  >();

  fetchJson: (url: URL) => Promise<unknown> = fetchPublicJson;

  async get(clientId: string): Promise<ClientMetadata | { error: string }> {
    const url = metadataUrl(clientId);
    if (!url) return { error: 'invalid_client' };
    const now = Date.now();
    const hit = this.cache.get(clientId);
    if (hit && now - hit.at < CACHE_MS) return hit.value;
    const body = await this.fetchJson(url);
    const value =
      body === null
        ? { error: 'client_metadata_unreachable' }
        : parseDocument(clientId, body);
    // A failure is not cached: the client may fix its document and try again at once.
    if (!('error' in value)) {
      if (this.cache.size >= CACHE_MAX) this.cache.clear();
      this.cache.set(clientId, { at: now, value });
    }
    return value;
  }
}
