import {
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
  HttpStatus,
  Module,
  Param,
  Post,
  Body,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { WindowLimiter } from '../agent/rate-limit';
import { validate } from '../common/validation';
import {
  CreditPayments,
  type PurchaseSettleMode,
  type PurchaseSettlement,
} from '../payments-client/credit-payments.service';
import { PaymentApiError } from '../payments-client/payments.client';
import { parseId } from '../staff/http';
import { RequirePermission } from '../staff/require-permission';
import { CurrentSession } from '../tenancy/decorators';
import type { PosSession } from '../tenancy/session';
import { AssistantModule, quotaActorOf } from './assistant.controller';
import {
  CREDIT_PACKAGES,
  packageOf,
  PAID_CREDIT_MONTHS,
  PPN_PER_CENT,
  receiptNumberOf,
  taxOf,
} from './packages';
import { CreditPurchases, type PurchaseRow } from './purchases.service';

const PurchaseInput = z.object({ package: z.string().max(20) }).strict();
const Key = z
  .string({ required_error: 'Wajib diisi' })
  .regex(/^[A-Za-z0-9_.:-]{8,100}$/, 'Format tidak valid');
const ListQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(20),
});

/** New purchases per store per minute: each one makes a bill at the gateway. */
export const PURCHASES_PER_MINUTE = 6;

const unavailable = () =>
  new HttpException(
    {
      message: 'Pembayaran belum bisa dihubungi. Coba lagi sebentar lagi.',
      code: 'payment_unavailable',
    },
    HttpStatus.SERVICE_UNAVAILABLE,
  );

/** What the screen sees of a purchase. Of the bill only the QR and its times: no payment id, no gateway reference. */
function view({ purchase: p, payment }: PurchaseSettlement) {
  const waiting = p.status === 'awaiting_payment';
  return {
    id: p.id,
    package: p.packageCode,
    amount: p.amount,
    credits: p.credits,
    status: p.status,
    createdAt: p.createdAt,
    paidAt: p.paidAt,
    creditsExpireAt: p.creditsExpireAt,
    receiptNumber: p.paidAt ? receiptNumberOf(p.id, p.paidAt) : null,
    payment:
      waiting && payment
        ? {
            qrString: payment.checkout?.qrString ?? null,
            expiresAt: payment.expiresAt,
            lastSyncedAt: payment.lastSyncedAt,
            // For the screen's words only: the QR's time is over, and payment-api has not closed the bill yet
            // (it waits a while for money on its way). The purchase's status is payment-api's alone.
            expired:
              !!payment.expiresAt && new Date(payment.expiresAt) <= new Date(),
          }
        : null,
  };
}

const listed = (p: PurchaseRow) => view({ purchase: p, payment: null });

/**
 * Buying assistant credits (plan 2026-12-11-006, unit A4). Every route needs `payments.manage` (the owner; a custom
 * role may be given it) and a person's session: an owner or a cashier, never UMKMall's agent or a helper. The tenant
 * is the session's; another store's purchase id answers 404.
 */
@Controller('assistant/credits')
export class CreditPurchasesController {
  private readonly limit = new WindowLimiter(PURCHASES_PER_MINUTE, 60_000);

  constructor(
    private readonly purchases: CreditPurchases,
    private readonly payments: CreditPayments,
  ) {}

  @Get('packages')
  @RequirePermission('payments.manage')
  packages(@CurrentSession() s: PosSession) {
    quotaActorOf(s);
    return {
      enabled: this.payments.enabled,
      taxPerCent: PPN_PER_CENT,
      validMonths: PAID_CREDIT_MONTHS,
      packages: CREDIT_PACKAGES.map((p) => ({ ...p, ...taxOf(p.price) })),
    };
  }

  /**
   * Starts a purchase and answers its QRIS bill. `Idempotency-Key` names the request: a repeat answers the same
   * purchase and the same bill. 201 for a new purchase, 200 for a repeat.
   */
  @Post('purchases')
  @RequirePermission('payments.manage')
  async create(
    @CurrentSession() s: PosSession,
    @Headers('idempotency-key') key: unknown,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const actor = quotaActorOf(s);
    const input = validate(PurchaseInput, body);
    const { idempotencyKey } = validate(z.object({ idempotencyKey: Key }), {
      idempotencyKey: key,
    });
    const pack = packageOf(input.package);
    if (!pack)
      throw new HttpException(
        {
          message: 'Paket kuota tidak dikenal.',
          errors: { package: 'Paket kuota tidak dikenal.' },
        },
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    if (!this.payments.enabled)
      throw new HttpException(
        {
          message: 'Pembelian kuota belum tersedia di POS ini.',
          code: 'credit_purchase_unavailable',
        },
        HttpStatus.CONFLICT,
      );
    if (!this.limit.hit(actor.tenantId))
      throw new HttpException(
        { message: 'Terlalu banyak permintaan, tunggu sebentar.' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    const { created, purchase } = await this.purchases.create(
      actor,
      pack,
      this.payments.method,
      idempotencyKey,
    );
    res.status(created ? 201 : 200);
    return view(await this.settle(actor.tenantId, purchase.id, 'charge'));
  }

  @Get('purchases')
  @RequirePermission('payments.manage')
  async list(@CurrentSession() s: PosSession, @Query() query: unknown) {
    const actor = quotaActorOf(s);
    const page = await this.purchases.list(
      actor.tenantId,
      validate(ListQuery, query),
    );
    return { ...page, items: page.items.map(listed) };
  }

  /** The waiting screen's poll: payment-api's stored status. Grants the credits when the payment is in. */
  @Get('purchases/:id')
  @RequirePermission('payments.manage')
  async get(@CurrentSession() s: PosSession, @Param('id') id: string) {
    const actor = quotaActorOf(s);
    const purchaseId = parseId(id);
    try {
      return view(
        await this.payments.settle(actor.tenantId, purchaseId, 'read'),
      );
    } catch (error) {
      // A poll with no answer from payment-api shows what the POS knows; the screen keeps polling.
      if (error instanceof PaymentApiError && error.kind === 'unavailable')
        return listed(await this.purchases.find(actor.tenantId, purchaseId));
      throw this.refusal(error);
    }
  }

  /** "Cek pembayaran": payment-api asks the gateway first (a lost notification is found here). */
  @Post('purchases/:id/check')
  @HttpCode(200)
  @RequirePermission('payments.manage')
  async check(@CurrentSession() s: PosSession, @Param('id') id: string) {
    const actor = quotaActorOf(s);
    return view(await this.settle(actor.tenantId, parseId(id), 'sync'));
  }

  /** Gives an unpaid purchase up: the bill is closed first. A bill paid a moment earlier makes it paid instead. */
  @Post('purchases/:id/cancel')
  @HttpCode(200)
  @RequirePermission('payments.manage')
  async cancel(@CurrentSession() s: PosSession, @Param('id') id: string) {
    const actor = quotaActorOf(s);
    return view(await this.settle(actor.tenantId, parseId(id), 'cancel'));
  }

  /** The receipt of a paid purchase: UMKMall sells, the store buys, PPN shown. 409 for one that is not paid. */
  @Get('purchases/:id/receipt')
  @RequirePermission('payments.manage')
  async receipt(@CurrentSession() s: PosSession, @Param('id') id: string) {
    const actor = quotaActorOf(s);
    const p = await this.purchases.find(actor.tenantId, parseId(id));
    if (p.status !== 'paid' || !p.paidAt)
      throw new HttpException(
        {
          message: 'Pembelian ini belum dibayar, jadi belum ada struknya.',
          code: 'not_a_receipt',
        },
        HttpStatus.CONFLICT,
      );
    return {
      id: p.id,
      number: receiptNumberOf(p.id, p.paidAt),
      paidAt: p.paidAt,
      seller: 'UMKMall',
      buyer: await this.purchases.storeName(actor.tenantId),
      package: p.packageCode,
      credits: p.credits,
      creditsExpireAt: p.creditsExpireAt,
      total: p.amount,
      taxPerCent: PPN_PER_CENT,
      ...taxOf(p.amount),
    };
  }

  private async settle(
    tenantId: string,
    id: string,
    mode: PurchaseSettleMode,
  ): Promise<PurchaseSettlement> {
    try {
      return await this.payments.settle(tenantId, id, mode);
    } catch (error) {
      throw this.refusal(error);
    }
  }

  /** payment-api's refusal as the screen may see it: fixed words and our own code, never its message. */
  private refusal(error: unknown): unknown {
    if (!(error instanceof PaymentApiError)) return error;
    if (error.kind === 'unavailable') return unavailable();
    return new HttpException(
      {
        message: 'Pembayaran untuk pembelian ini belum bisa diproses.',
        code: 'credit_purchase_refused',
      },
      HttpStatus.CONFLICT,
    );
  }
}

/** The purchases in the database; imported by PaymentsModule, whose `CreditPayments` writes through it. */
@Module({
  imports: [AssistantModule],
  providers: [CreditPurchases],
  exports: [CreditPurchases],
})
export class CreditPurchaseStoreModule {}

@Module({
  imports: [CreditPurchaseStoreModule],
  controllers: [CreditPurchasesController],
})
export class CreditPurchasesModule {}
