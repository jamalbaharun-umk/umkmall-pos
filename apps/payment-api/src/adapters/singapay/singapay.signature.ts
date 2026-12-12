import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Singapay's two signatures (docs.singapay.id: "Building the X-Signature Header", "Security and Signature
 * Validation", read 12 Dec 2026).
 * - Token request (v1.1): `X-Signature` is the HMAC-SHA512 hex of `{client_id}_{client_secret}_{YYYYMMDD}`,
 *   keyed with the client secret, for the server's current date.
 * - Webhook: `X-Signature` is the HMAC-SHA512 hex of `POST:{endpoint}:{token}:{sha256(body)}:{timestamp}`,
 *   keyed with the client secret (the docs say so in words: never the dashboard's "HMAC Validation Key").
 *   The body is parsed, its keys sorted at every level and encoded again; the token is the random Bearer value
 *   of `Authorization`; the endpoint is the path and query of the URL set in Singapay's dashboard.
 */

/** A notification older or newer than this is a replay (docs: check X-Timestamp within 5 minutes). */
export const WEBHOOK_TOLERANCE_SECONDS = 300;

const hmac512 = (data: string, key: string) =>
  createHmac('sha512', key).update(data, 'utf8').digest('hex');

/** YYYYMMDD of an instant in a time zone. */
export function dateStamp(now: Date, timeZone: 'Asia/Jakarta' | 'UTC'): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(now)
    .replaceAll('-', '');
}

export const tokenSignature = (
  clientId: string,
  clientSecret: string,
  stamp: string,
): string => hmac512(`${clientId}_${clientSecret}_${stamp}`, clientSecret);

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (typeof value === 'object' && value !== null)
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sortKeys((value as Record<string, unknown>)[key])]),
    );
  return value;
}

/** The string Singapay signs, or null when the body is not JSON. */
export function webhookStringToSign(
  rawBody: string,
  endpoint: string,
  token: string,
  timestamp: string,
): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return null;
  }
  const hashed = createHash('sha256')
    .update(JSON.stringify(sortKeys(parsed)), 'utf8')
    .digest('hex');
  return `POST:${endpoint}:${token}:${hashed}:${timestamp}`;
}

export const signWebhook = (
  rawBody: string,
  endpoint: string,
  token: string,
  timestamp: string,
  clientSecret: string,
): string | null => {
  const toSign = webhookStringToSign(rawBody, endpoint, token, timestamp);
  return toSign === null ? null : hmac512(toSign, clientSecret);
};

export interface WebhookCheck {
  rawBody: string;
  endpoint: string;
  signature: unknown;
  timestamp: unknown;
  authorization: unknown;
  clientSecret: string;
}

/** Whether the notification is Singapay's and fresh. Constant-time on the digest; false for anything malformed. */
export function verifyWebhook(check: WebhookCheck, now: Date): boolean {
  const { signature, timestamp, authorization } = check;
  if (
    typeof signature !== 'string' ||
    !/^[0-9a-f]{128}$/i.test(signature) ||
    typeof timestamp !== 'string' ||
    !/^\d{9,11}$/.test(timestamp) ||
    typeof authorization !== 'string' ||
    !authorization
  )
    return false;
  if (
    Math.abs(now.getTime() / 1000 - Number(timestamp)) >
    WEBHOOK_TOLERANCE_SECONDS
  )
    return false;
  const expected = signWebhook(
    check.rawBody,
    check.endpoint,
    authorization.replace(/^Bearer\s+/i, ''),
    timestamp,
    check.clientSecret,
  );
  if (expected === null) return false;
  return timingSafeEqual(
    Buffer.from(expected, 'hex'),
    Buffer.from(signature.toLowerCase(), 'hex'),
  );
}
