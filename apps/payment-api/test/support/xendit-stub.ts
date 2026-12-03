import { randomUUID } from 'node:crypto';
import { createServer, IncomingMessage, Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * TEST ONLY. A stand-in for Xendit's HTTP API (Payments API v3 and xenPlatform accounts), shaped after its
 * public reference, so the real client and adapter run over a real socket. It keeps bills, payments, refunds
 * and sub-accounts in memory; the test plays the payer and Xendit's reviewer.
 */
export interface StubBill {
  payment_request_id: string;
  reference_id: string;
  status: string;
  request_amount: number;
  latest_payment_id: string | null;
  forUserId: string | undefined;
  channel_properties: unknown;
}
export interface StubRefund {
  refund_id: string;
  reference_id: string;
  payment_id: string;
  amount: number;
  status: string;
  metadata: Record<string, unknown>;
}

export class XenditStub {
  readonly bills = new Map<string, StubBill>();
  readonly refunds: StubRefund[] = [];
  readonly accounts = new Map<string, { status: string; updated: string }>();
  /** Every request, as `METHOD path`, with the headers that matter. */
  readonly seen: { call: string; auth?: string; forUserId?: string }[] = [];
  /** While true a paid bill is answered without `latest_payment_id`, as before Xendit has linked the payment. */
  hidePaymentId = false;
  /** While true a new bill ignores the expiry it was asked for. */
  ignoreExpiry = false;
  /** The status a new sub-account gets (test mode: LIVE at once). */
  newAccountStatus = 'LIVE';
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
  pay(bill: StubBill) {
    bill.latest_payment_id = `py-${randomUUID()}`;
    bill.status = 'SUCCEEDED';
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
    const forUserId = req.headers['for-user-id'] as string | undefined;
    this.seen.push({
      call: `${req.method} ${url.pathname}`,
      auth: req.headers.authorization,
      forUserId,
    });
    const notFound: [number, unknown] = [404, { error_code: 'DATA_NOT_FOUND' }];
    const parts = url.pathname.split('/').filter(Boolean);

    if (req.method === 'POST' && url.pathname === '/v3/accounts') {
      const id = randomUUID().replace(/-/g, '').slice(0, 24);
      this.accounts.set(id, {
        status: this.newAccountStatus,
        updated: new Date().toISOString(),
      });
      return [200, { id, status: this.newAccountStatus }];
    }
    if (parts[0] === 'v2' && parts[1] === 'accounts' && parts[2]) {
      const account = this.accounts.get(parts[2]);
      if (!account) return notFound;
      return [200, { id: parts[2], ...account }];
    }
    if (req.method === 'POST' && url.pathname === '/v3/payment_requests') {
      const bill: StubBill = {
        payment_request_id: `pr-${randomUUID()}`,
        reference_id: body.reference_id as string,
        status: 'REQUIRES_ACTION',
        request_amount: body.request_amount as number,
        latest_payment_id: null,
        forUserId,
        channel_properties: this.ignoreExpiry ? {} : body.channel_properties,
      };
      this.bills.set(bill.payment_request_id, bill);
      return [201, this.billView(bill)];
    }
    if (parts[1] === 'payment_requests' && parts[2]) {
      const bill = this.bills.get(parts[2]);
      // A sub-account's bill is found only for that sub-account.
      if (!bill || bill.forUserId !== forUserId) return notFound;
      if (parts[3] === 'cancel') {
        if (bill.status !== 'REQUIRES_ACTION')
          return [400, { error_code: 'INACTIVE_PAYMENT_REQUEST' }];
        bill.status = 'CANCELED';
      }
      return [200, this.billView(bill)];
    }
    if (parts[1] === 'payments' && parts[2]) {
      const bill = [...this.bills.values()].find(
        (b) => b.latest_payment_id === parts[2],
      );
      if (!bill) return notFound;
      return [
        200,
        {
          payment_id: parts[2],
          status: 'SUCCEEDED',
          request_amount: bill.request_amount,
          captures: [
            { capture_id: 'cptr-1', capture_amount: bill.request_amount },
          ],
        },
      ];
    }
    if (url.pathname === '/v3/refunds' && req.method === 'GET') {
      const paymentId = url.searchParams.get('payment_id');
      return [200, this.refunds.filter((r) => r.payment_id === paymentId)];
    }
    if (url.pathname === '/v3/refunds' && req.method === 'POST') {
      const refund: StubRefund = {
        refund_id: `rfd-${randomUUID()}`,
        reference_id: body.reference_id as string,
        payment_id: body.payment_id as string,
        amount: body.amount as number,
        status: 'PENDING',
        metadata: (body.metadata ?? {}) as Record<string, unknown>,
      };
      this.refunds.push(refund);
      return [200, refund];
    }
    return [404, { error_code: 'NOT_FOUND' }];
  }

  private billView(bill: StubBill) {
    return {
      ...bill,
      forUserId: undefined,
      latest_payment_id: this.hidePaymentId ? null : bill.latest_payment_id,
      actions: [
        {
          type: 'PRESENT_TO_CUSTOMER',
          descriptor: 'QR_STRING',
          value: `00020101021226XENDIT.${bill.payment_request_id}`,
        },
      ],
    };
  }
}
