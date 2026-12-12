import { index, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdAt, id, pos } from './_base';
import { tenants } from './tenants';

// Plan 2026-12-13-001: any MCP client (Claude, Codex, Hermes...) connects through OAuth. The owner signs in and
// approves one app: one grant. Codes and refresh tokens are stored as sha256 only.

export const OAUTH_SCOPES = ['pos.read', 'pos.write'] as const;

export const oauthGrants = pos
  .table(
    'oauth_grants',
    {
      id: id(),
      tenantId: uuid('tenant_id')
        .notNull()
        .references(() => tenants.id, { onDelete: 'restrict' }),
      // The owner who approved (the actor the app acts for).
      actorId: text('actor_id').notNull(),
      // The client's id: an https URL (client metadata document) or a stateless registered id.
      clientId: text('client_id').notNull(),
      clientName: text('client_name').notNull(),
      // The host the owner saw on the consent screen (the client id's host, or the redirect's).
      clientHost: text('client_host').notNull(),
      scopes: text('scopes', { enum: OAUTH_SCOPES }).array().notNull(),
      createdAt: createdAt(),
      lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
      revokedAt: timestamp('revoked_at', { withTimezone: true }),
    },
    (t) => [index('oauth_grants_tenant_idx').on(t.tenantId, t.createdAt)],
  )
  .enableRLS();

export const oauthCodes = pos
  .table(
    'oauth_codes',
    {
      id: id(),
      tenantId: uuid('tenant_id')
        .notNull()
        .references(() => tenants.id, { onDelete: 'restrict' }),
      grantId: uuid('grant_id')
        .notNull()
        .references(() => oauthGrants.id, { onDelete: 'restrict' }),
      codeHash: text('code_hash').notNull(),
      clientId: text('client_id').notNull(),
      redirectUri: text('redirect_uri').notNull(),
      codeChallenge: text('code_challenge').notNull(),
      resource: text('resource').notNull(),
      expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
      usedAt: timestamp('used_at', { withTimezone: true }),
      createdAt: createdAt(),
    },
    (t) => [uniqueIndex('oauth_codes_hash_uq').on(t.codeHash)],
  )
  .enableRLS();

export const oauthRefreshTokens = pos
  .table(
    'oauth_refresh_tokens',
    {
      id: id(),
      tenantId: uuid('tenant_id')
        .notNull()
        .references(() => tenants.id, { onDelete: 'restrict' }),
      grantId: uuid('grant_id')
        .notNull()
        .references(() => oauthGrants.id, { onDelete: 'restrict' }),
      tokenHash: text('token_hash').notNull(),
      expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
      // Set when the token is exchanged for a new pair; presenting it again revokes the grant.
      usedAt: timestamp('used_at', { withTimezone: true }),
      createdAt: createdAt(),
    },
    (t) => [
      uniqueIndex('oauth_refresh_tokens_hash_uq').on(t.tokenHash),
      index('oauth_refresh_tokens_grant_idx').on(t.grantId),
    ],
  )
  .enableRLS();
