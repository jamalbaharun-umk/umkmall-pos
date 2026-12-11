import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';

export type ComposioRequest = {
  method: string;
  path: string;
  apiKey?: string;
  body: Record<string, unknown> | null;
};

/**
 * Composio's v3 API as POS uses it (connected-account link, read, delete; tool execute), scripted per test. Stands
 * in for Composio Cloud (A6); a real key run is still owed.
 */
export class FakeComposio {
  requests: ComposioRequest[] = [];
  /** Status of every account read back. */
  accountStatus = 'ACTIVE';
  /** Answer every call with this HTTP status instead. */
  failStatus: number | null = null;
  /** Answer tool calls with successful: false. */
  refuseTools = false;
  /** Answer this tool slug with HTTP 500. */
  failOnSlug: string | null = null;
  private n = 0;
  private server!: Server;

  async start(): Promise<string> {
    this.server = createServer((req, res) => void this.handle(req, res));
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  stop() {
    // Keep-alive sockets from pos-api's fetch would hold the server (and the jest process) open.
    this.server.closeAllConnections();
    return new Promise<void>((r) => this.server.close(() => r()));
  }

  reset() {
    this.requests = [];
    this.accountStatus = 'ACTIVE';
    this.failStatus = null;
    this.refuseTools = false;
    this.failOnSlug = null;
  }

  calls(method: string, prefix: string) {
    return this.requests.filter(
      (r) => r.method === method && r.path.startsWith(prefix),
    );
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    let raw = '';
    for await (const c of req) raw += String(c);
    const path = req.url ?? '';
    this.requests.push({
      method: req.method ?? '',
      path,
      apiKey: req.headers['x-api-key'] as string | undefined,
      body: raw ? (JSON.parse(raw) as Record<string, unknown>) : null,
    });
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (this.failStatus)
      return send(this.failStatus, { error: { message: 'upstream secret' } });
    if (req.method === 'POST' && path === '/api/v3/connected_accounts/link') {
      this.n += 1;
      return send(201, {
        connected_account_id: `ca_${this.n}`,
        redirect_url: `https://connect.composio.test/link/${this.n}`,
        link_token: 'lt',
      });
    }
    const acc = /^\/api\/v3\/connected_accounts\/([^/?]+)/.exec(path);
    if (acc && req.method === 'GET')
      return send(200, { id: acc[1], status: this.accountStatus });
    if (acc && req.method === 'DELETE') return send(200, { success: true });
    if (req.method === 'POST' && path.startsWith('/api/v3/tools/execute/')) {
      if (this.refuseTools)
        return send(200, { successful: false, data: {}, error: 'no' });
      const slug = path.split('/').pop();
      if (slug === this.failOnSlug) return send(500, { error: 'down' });
      const data =
        slug === 'GOOGLESHEETS_CREATE_GOOGLE_SHEET1'
          ? { spreadsheetId: 'sheet_1' }
          : slug === 'INSTAGRAM_CREATE_MEDIA_CONTAINER'
            ? { id: 'media_1' }
            : { id: 'done_1' };
      return send(200, { successful: true, data, error: null });
    }
    send(404, { error: 'not found' });
  }
}

export const COMPOSIO_ENV = [
  'COMPOSIO_API_KEY',
  'COMPOSIO_BASE_URL',
  'COMPOSIO_AUTH_CONFIGS',
];
