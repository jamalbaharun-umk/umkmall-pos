# Open the Tokolio MCP server to any AI app, with the owner's sign-in and consent

Owner ask (2026-12-13 03:18 WIB): "persiapkan integrasi sebagai MCP, saya mau nanti tokolio bisa di setup dari claude,
codex, hermes, dll. harus login untuk get usernya dan kasih authorization".

## Goal

Any MCP client that follows the MCP authorization spec (Claude.ai and Claude Desktop custom connectors, Claude Code,
Codex CLI/IDE, Hermes Agent, Cursor, MCP Inspector) connects to `https://<mcp host>/mcp` with no key and no
copy-pasted token: the client opens Tokolio's page in a browser, the owner signs in with Google (Clerk, as today),
sees which app is asking and what it may do, says yes (writing needs their PIN), and the app gets its own tokens for
that store. The owner sees every connected app and can cut any of them off at any time.

## Research (2026-12-13)

- MCP authorization (spec 2025-11-25 and 2026-07-28): the MCP server is an OAuth 2.1 resource server; it answers 401
  with `WWW-Authenticate: Bearer resource_metadata=...`, publishes Protected Resource Metadata (RFC 9728) naming its
  authorization server, and that server publishes Authorization Server Metadata (RFC 8414). PKCE S256 is required,
  the `resource` parameter (RFC 8707) binds a token to the MCP server.
- Client registration: **Client ID Metadata Documents** (CIMD: `client_id` is an https URL of a JSON document) are the
  recommended way since 2025-11-25; **Dynamic Client Registration** (RFC 7591) is deprecated in 2026-07-28 but still
  what many clients fall back to. Codex: CIMD when the server advertises `client_id_metadata_document_supported`,
  `none` among the token auth methods and accepts a loopback callback, else DCR. Hermes (`auth: oauth`): CIMD, else
  DCR. Claude: both. So Tokolio supports both, public clients only (`token_endpoint_auth_method: none`).
- Sources: modelcontextprotocol.io specification 2026-07-28 basic/authorization (client registration);
  learn.chatgpt.com docs/extend/mcp (Codex); hermesagent.com docs user-guide/features/mcp.

## Design

- **pos-api is both the authorization server and the resource server.** Issuer = `POS_OAUTH_ISSUER` (the public
  origin that serves pos-api's `/mcp`, `/oauth/*` and `/.well-known/*`, e.g. `https://mcp.tokolio.com`); consent page =
  `POS_OAUTH_CONSENT_URL` (pos-web's `/hubungkan`, e.g. `https://app.tokolio.com/hubungkan`). Both unset = the feature
  is off (every OAuth route 404, `/mcp` keeps today's agent session only).
- **Endpoints** (`src/oauth/`): `GET /.well-known/oauth-protected-resource[/mcp]`,
  `GET /.well-known/oauth-authorization-server`, `POST /oauth/register` (DCR), `GET /oauth/authorize`,
  `POST /oauth/token` (`authorization_code`, `refresh_token`), `POST /oauth/revoke` (RFC 7009).
  Owner routes: `POST /oauth/consent/preview|approve|deny`, `GET /oauth/grants`, `POST /oauth/grants/:id/revoke`.
- **No tenant-less tables.** A DCR client id is stateless: a signed token holding the client's name and redirect
  URIs (`tcl_<jwt>`). A pending authorization request is a signed 10-minute ticket handed to the consent page. Both are
  signed in `src/tenancy/session.ts` with their own audience, so neither can be used as a session.
- **CIMD fetch** (`src/oauth/client-metadata.ts`): https only, no credentials, a host that resolves only to public
  addresses (no loopback, private, link-local, CGNAT or multicast; SSRF), no redirects, 5 s, 10 kB, JSON with
  `client_id` equal to the URL and `redirect_uris`; cached 10 minutes.
- **Redirect URIs**: exact match with the registered list, except a loopback `http://127.0.0.1|localhost|[::1]` URI
  whose port may differ (RFC 8252 7.3). Otherwise https only. The consent screen shows the app's name, its web
  address and where it sends the owner back, with a warning when that is not the app's own host or this computer.
- **Grants** (`pos.oauth_grants`, tenant-scoped): one row per approval: client id and name, scopes, the owner actor,
  created, last used, revoked. **Codes** (`pos.oauth_codes`): hash only, 5 minutes, single use, bound to the client,
  redirect URI, PKCE challenge and resource. **Refresh tokens** (`pos.oauth_refresh_tokens`): hash only, rotated on
  every use, 60 days idle; a used token presented again revokes the whole grant (theft detection).
- **Access token** = a POS agent session (`kind: 'agent'`) carrying `gid` (the grant) and the grant's scopes, 1 hour.
  The tools' loopback calls keep working unchanged. The session guard checks the grant row on every request (revoked
  = 401 at once) and takes the scopes from the row. A grant session does not depend on the "Asisten UMKMall" switches
  (those are UMKMall's own connection); the grant IS the owner's consent. Follow-up after review of PR 321: "Membaca"
  off is the master switch and revokes every grant of the store in its transaction.
- **Scopes**: `pos.read` (always) and `pos.write`. Writing is ticked off by default on the consent screen and needs the
  owner's PIN (the same rule as "Mencatat", V3-06). Only the owner (Pemilik) may approve; a cashier or helper session
  is told so.
- **Audit**: `agent_app_connect` and `agent_app_revoke` (Akses), written in the transaction of the grant change.
  Every `/mcp` call is already recorded in `agent_tool_calls`; a grant session records `consentRef = oauth:<grantId>`.
- **Purge**: the three new tables carry `tenant_id`, so the U8 purge removes them.
- **pos-web**: `/hubungkan` (consent; signed out = the sign-in card, then back here with the ticket kept in a 10-minute
  cookie), and Pengaturan, "Aplikasi AI" (connected apps, Putuskan) with the setup lines for Claude, Codex and Hermes.

## Definition of Done

- [test] Metadata documents answer the issuer, endpoints, S256, `none`, scopes and CIMD support; `/mcp` without a
  token answers 401 with `WWW-Authenticate` naming the resource metadata.
- [test] DCR registers a public client; a bad redirect URI (http non-loopback, fragment) is refused 400.
- [test] Full flow: authorize -> ticket -> owner approves -> code -> token with PKCE -> `tools/list` and a read tool
  over `/mcp` with the access token; a wrong verifier, a reused code, another redirect URI or another client fail.
- [test] Refresh rotates; reusing an old refresh token revokes the grant and its access tokens (401).
- [test] Write scope needs the owner's PIN; without it the grant is read only and a write tool is refused.
- [test] Owner revokes a grant: its access token answers 401 at once; refresh fails. Cross-tenant: store B lists none
  of A's grants and gets 404 revoking one. A cashier cannot approve (403).
- [test] CIMD: a document is fetched and validated (client id mismatch, private address refused) with an injected
  fetcher; the guard that refuses private addresses is unit tested.
- [test] Tickets and client ids are refused as sessions, and sessions as tickets (audience separation).
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.
- [manual] Owner: set `POS_OAUTH_ISSUER` and `POS_OAUTH_CONSENT_URL`, route the MCP host to pos-api, then
  `claude mcp add --transport http tokolio https://mcp.tokolio.com/mcp`, `codex mcp add tokolio --url ...` and
  Hermes `auth: oauth` against the live server.

## Files

- `apps/pos-api/src/oauth/*` (controller, service, client metadata, redirect rules), `src/db/schema/oauth.ts`,
  migration, `src/tenancy/session.ts` (grant claim, ticket and client-id tokens), `src/staff/staff-access.ts` (grant
  check), `src/agent/agent.controller.ts` (401 challenge), `src/config.ts`, `src/audit/events.ts`, `app.module.ts`.
- `apps/pos-api/test/oauth.e2e-spec.ts`, `src/oauth/*.spec.ts`.
- `apps/pos-web/src/routes/hubungkan.tsx`, `routes/pengaturan/aplikasi-ai.tsx`, `lib/sign-in.ts`, `lib/session.server.ts`,
  Pengaturan's menu line.
- `docs/agent-integration.md` (section "Any MCP client: OAuth"), `.env.example`.

## Not in this change

- Device-code flow (Hermes `--flow device` on headless hosts): paste-back of the redirect URL works instead.
- Per-tool consent or a narrower scope set than read/write.
- A cashier or admin approving for a store (owner only for now).
