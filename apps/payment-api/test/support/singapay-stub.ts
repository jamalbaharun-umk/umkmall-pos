import { randomBytes } from 'node:crypto';
import { createServer, IncomingMessage, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  dateStamp,
  signWebhook,
  tokenSignature,
} from '../../src/adapters/singapay/singapay.signature';

/**
 * TEST ONLY. A stand-in for Singapay's HTTP API (token, accounts, dynamic QRIS, virtual accounts), shaped
 * after its public reference, so the real client and adapter run over a real socket. It keeps sub-accounts,
 * QRIS transactions and virtual accounts in memory; the test plays the payer and Singapay's KYB reviewer.
 */
export const STUB_CREDENTIALS = {
  clientId: 'stub-client-id-0001',
  clientSecret: 'stub-client-secret-0123456789abcdef',
  apiKey: 'stub-api-key-0001',
};

export interface StubQris {
  id: number;
  account: string;
  merchant_reff_no: string;
  amount: number;
  status: string;
  expired_at: string;
  qr_data: string;
}
export interface StubVa {
  id: string;
  account: string;
  merchant_reff_no: string;
  bank_code: string;
  amount: number;
  number: string;
  name: string;
  status: string;
  expired_at: number;
  paid: boolean;
}
export interface StubAccount {
  id: string;
  name: string;
  status: string;
  account_type: string;
  kyb_status: string | null;
  kyb_rejection_reason: string | null;
  kyb_onboarding_url: string | null;
}

const ulid = () => randomBytes(13).toString('hex').toUpperCase();

export class SingapayStub {
  readonly accounts = new Map<string, StubAccount>();
  readonly qris: StubQris[] = [];
  readonly vas: StubVa[] = [];
  /** Every request, as `METHOD path`. */
  readonly seen: string[] = [];
  tokensIssued = 0;
  /** While set, the next QR is made and then answered with this status instead of the QR (a lost answer). */
  failNextGenerate: number | null = null;
  /** While true a new QR ignores the expiry it was asked for (one hour later). */
  ignoreExpiry = false;
  private readonly tokens = new Set<string>();
  private server?: Server;

  async start(): Promise<string> {
    this.server = createServer((req, res) => {
      void this.read(req).then((body) => {
        const [status, answer] = this.route(req, body);
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(answer));
      });
    });
    await new Promise<void>((done) =>
      this.server!.listen(0, '127.0.0.1', done),
    );
    const { port } = this.server.address() as AddressInfo;
    return `http://127.0.0.1:${port}`;
  }

  stop() {
    return new Promise((done) => this.server?.close(done));
  }

  /** The payer scans the QR. */
  payQris(bill: StubQris) {
    bill.status = 'success';
  }

  /** The payer transfers to the virtual account. */
  payVa(va: StubVa) {
    va.paid = true;
  }

  /** Singapay's reviewer decides the store's KYB. */
  review(id: string, outcome: 'approve' | 'reject', reason = 'KTP buram') {
    const account = this.accounts.get(id)!;
    if (outcome === 'approve')
      Object.assign(account, {
        status: 'active',
        kyb_status: 'kyb_verified',
        kyb_rejection_reason: null,
        kyb_onboarding_url: null,
      });
    else
      Object.assign(account, {
        kyb_status: 'kyb_rejected',
        kyb_rejection_reason: reason,
      });
  }

  /** What Singapay would send: the body and the headers of a signed notification for `endpoint`. */
  notification(endpoint: string, body: object, at: Date = new Date()) {
    const raw = JSON.stringify(body);
    const token = randomBytes(16).toString('hex');
    const timestamp = String(Math.floor(at.getTime() / 1000));
    return {
      body,
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Timestamp': timestamp,
        'X-Signature': signWebhook(
          raw,
          endpoint,
          token,
          timestamp,
          STUB_CREDENTIALS.clientSecret,
        )!,
      },
    };
  }

  private async read(req: IncomingMessage): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const text = Buffer.concat(chunks).toString('utf8');
    return text ? (JSON.parse(text) as Record<string, unknown>) : {};
  }

  private route(
    req: IncomingMessage,
    body: Record<string, unknown>,
  ): [number, unknown] {
    const url = new URL(req.url ?? '/', 'http://stub');
    const call = `${req.method} ${url.pathname}`;
    this.seen.push(call);
    const ok = (data: unknown): [number, unknown] => [
      200,
      { status: 200, success: true, data },
    ];
    const no = (status: number): [number, unknown] => [
      status,
      {
        status,
        success: false,
        // A message that quotes the request: the client must never read it.
        error: { code: status, message: `refused ${JSON.stringify(body)}` },
      },
    ];
    if (req.headers['x-partner-id'] !== STUB_CREDENTIALS.apiKey) return no(401);

    if (call === 'POST /api/v1.1/access-token/b2b') {
      const expected = tokenSignature(
        STUB_CREDENTIALS.clientId,
        STUB_CREDENTIALS.clientSecret,
        dateStamp(new Date(), 'Asia/Jakarta'),
      );
      if (
        req.headers['x-client-id'] !== STUB_CREDENTIALS.clientId ||
        req.headers['x-signature'] !== expected
      )
        return no(401);
      const token = randomBytes(24).toString('hex');
      this.tokens.add(token);
      this.tokensIssued += 1;
      return ok({
        access_token: token,
        token_type: 'Bearer',
        expires_in: 3600,
      });
    }
    const bearer = String(req.headers.authorization ?? '').replace(
      /^Bearer /,
      '',
    );
    if (!this.tokens.has(bearer)) return no(401);

    const parts = url.pathname.split('/').filter(Boolean).slice(2);
    const [resource, a, b, c] = parts;

    if (resource === 'accounts') {
      if (req.method === 'POST' && !a) {
        const id = ulid();
        const managed = body.account_type === 'business_managed';
        const account: StubAccount = {
          id,
          name: String(body.name),
          status: managed ? 'inactive' : 'active',
          account_type: String(body.account_type),
          kyb_status: managed ? 'kyb_waiting_document' : null,
          kyb_rejection_reason: null,
          kyb_onboarding_url: managed
            ? `https://sandbox-payment-b2b.singapay.id/kyb/${randomBytes(16).toString('hex')}`
            : null,
        };
        this.accounts.set(id, account);
        return ok(account);
      }
      if (req.method === 'PATCH' && a === 'update') {
        const account = this.accounts.get(b);
        if (!account) return no(404);
        if (typeof body.name === 'string') account.name = body.name;
        return ok(account);
      }
      if (req.method === 'GET' && a) {
        const account = this.accounts.get(a);
        return account ? ok(account) : no(404);
      }
    }

    const active = (id: string) => this.accounts.get(id)?.status === 'active';

    if (resource === 'qris-dynamic') {
      if (!this.accounts.has(a)) return no(404);
      if (req.method === 'POST' && b === 'generate-qr') {
        if (!active(a)) return no(422);
        const amount = Number(body.amount);
        if (!Number.isInteger(amount) || amount < 1000) return no(422);
        const asked = new Date(String(body.expired_at));
        const bill: StubQris = {
          id: this.qris.length + 1,
          account: a,
          merchant_reff_no: String(body.merchant_reff_no),
          amount,
          status: 'open',
          expired_at: (this.ignoreExpiry
            ? new Date(asked.getTime() + 3_600_000)
            : asked
          ).toISOString(),
          qr_data: `00020101021226SINGAPAY${this.qris.length + 1}`,
        };
        this.qris.push(bill);
        if (this.failNextGenerate !== null) {
          const status = this.failNextGenerate;
          this.failNextGenerate = null;
          return no(status);
        }
        return ok(this.qrisView(bill));
      }
      if (req.method === 'GET' && b === 'inquiry-status') {
        const bill = this.qris.find(
          (q) => q.account === a && String(q.id) === c,
        );
        return bill ? ok(this.qrisView(bill)) : no(404);
      }
      if (req.method === 'GET' && !b) {
        const amount = url.searchParams.get('amount');
        return ok(
          this.qris
            .filter(
              (q) =>
                q.account === a && (!amount || String(q.amount) === amount),
            )
            .map((q) => this.qrisView(q)),
        );
      }
    }

    if (resource === 'virtual-accounts') {
      if (!this.accounts.has(a)) return no(404);
      if (req.method === 'POST' && !b) {
        if (!active(a)) return no(422);
        const va: StubVa = {
          id: ulid(),
          account: a,
          merchant_reff_no: String(body.merchant_reff_no),
          bank_code: String(body.bank_code),
          amount: Number(body.amount),
          number: `7872${String(this.vas.length + 1).padStart(12, '0')}`,
          name: String(body.name),
          status: 'active',
          expired_at: Number(body.expired_at),
          paid: false,
        };
        this.vas.push(va);
        return ok(this.vaView(va));
      }
      const reference = url.searchParams.get('merchant_reff_no');
      if (req.method === 'GET' && !b)
        return ok(
          this.vas
            .filter(
              (v) =>
                v.account === a &&
                v.status !== 'deleted' &&
                (!reference || v.merchant_reff_no === reference),
            )
            .map((v) => this.vaView(v)),
        );
      const va = this.vas.find(
        (v) => v.account === a && v.id === b && v.status !== 'deleted',
      );
      if (!va) return no(404);
      if (req.method === 'GET') return ok(this.vaView(va));
      if (req.method === 'DELETE') {
        if (va.paid) return no(422);
        va.status = 'deleted';
        return ok(null);
      }
    }

    if (resource === 'va-transactions' && req.method === 'GET') {
      const reference = url.searchParams.get('merchant_reff_no');
      return ok(
        this.vas
          .filter(
            (v) =>
              v.account === a && v.paid && v.merchant_reff_no === reference,
          )
          .map((v) => ({
            transaction_id: `VATX${v.id}`,
            merchant_reff_no: v.merchant_reff_no,
            va_number: v.number,
            status: 'paid',
            fees: { name: v.bank_code, amount: 4000, currency: 'IDR' },
            amount: { value: v.amount, currency: 'IDR' },
            processed_timestamp: String(Date.now()),
          })),
      );
    }
    return no(404);
  }

  private qrisView(bill: StubQris) {
    const expired =
      bill.status === 'open' && new Date(bill.expired_at) < new Date();
    return {
      id: bill.id,
      reff_no: `66${String(bill.id).padStart(26, '0')}`,
      merchant_reff_no: bill.merchant_reff_no,
      status: bill.status,
      status_computed: expired ? 'expired' : bill.status,
      is_expired: new Date(bill.expired_at) < new Date(),
      qr_data: bill.qr_data,
      type: 'mpm-dynamic',
      amount: bill.amount,
      total_amount: bill.amount,
      settled_to_merchant_amount:
        bill.status === 'success' ? bill.amount - 175 : null,
      expired_at: bill.expired_at,
    };
  }

  private vaView(va: StubVa) {
    return {
      id: va.id,
      number: va.number,
      name: va.name,
      merchant_reff_no: va.merchant_reff_no,
      bank: { short_name: va.bank_code, bank_code: va.bank_code },
      amount: { value: va.amount, currency: 'IDR' },
      amount_type: 'closed',
      status: va.status,
      kind: 'temporary',
      current_usage: va.paid ? 1 : 0,
      expired_at: va.expired_at,
    };
  }
}
