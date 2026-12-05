import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { Uuid } from '../catalog/catalog.schemas';
import { LocalDate, Paging, validate } from '../common/validation';
import { WRITE_OFF_REASONS } from '../db/schema';
import { IdempotencyKey } from '../sales/sales.schemas';
import { parseId } from '../staff/http';
import { seesProductCost } from '../staff/cost-visibility';
import { RequirePermission } from '../staff/require-permission';
import { AgentRoute, CurrentSession } from '../tenancy/decorators';
import type { PosSession } from '../tenancy/session';
import { StockService } from './stock.service';

// Comma-separated product ids, at most one product-list page (100).
const OnHandQuery = z.object({
  ids: z
    .string()
    .transform((s) => s.split(',').filter(Boolean))
    .pipe(z.array(Uuid).max(100)),
});

const OpeningInput = z
  .object({
    productId: Uuid,
    qty: z.number().int().positive().max(1_000_000),
    unitCost: z.number().int().nonnegative().max(1_000_000_000_000).optional(),
    // UMK-2087: optional best-before date; the service refuses one before today.
    expiresAt: LocalDate.optional(),
  })
  .strict();

// a6-07: "Kurangi stok". A reason from the list; the note is free text (never logged).
const WriteOffInput = z
  .object({
    qty: z
      .number({ invalid_type_error: 'Isi jumlah yang dikurangi' })
      .int('Jumlah harus bilangan bulat')
      .positive('Jumlah harus lebih dari 0')
      .max(1_000_000),
    reason: z.enum(WRITE_OFF_REASONS),
    note: z.string().trim().max(200, 'Catatan maksimal 200 huruf').optional(),
  })
  .strict();

@Controller('stock')
export class StockController {
  constructor(private readonly stock: StockService) {}

  /** On-hand per tracked product, for the product list's stock column. Untracked and foreign ids are omitted. */
  @Get('on-hand')
  onHand(@CurrentSession() s: PosSession, @Query() query: unknown) {
    return this.stock.onHand(s.tenantId, validate(OnHandQuery, query).ids);
  }

  /** Paged (design 71): newest first, `page`/`perPage` (at most 100), with the total. */
  @Get('products/:id/movements')
  movements(
    @CurrentSession() s: PosSession,
    @Param('id') id: string,
    @Query() query: unknown,
  ) {
    const q = validate(z.object(Paging), query);
    return this.stock.movements(s.tenantId, parseId(id), q.page, q.perPage);
  }

  @AgentRoute()
  @Get('products/:id')
  async get(@CurrentSession() s: PosSession, @Param('id') id: string) {
    const stock = await this.stock.productStock(s.tenantId, parseId(id));
    if (seesProductCost(s)) return stock;
    // A batch's unit cost is the product's cost: hidden like the catalog's costPrice.
    return {
      ...stock,
      batches: stock.batches.map((b) => {
        const batch: Partial<typeof b> = { ...b };
        delete batch.unitCost;
        return batch;
      }),
    };
  }

  @Post('products/:id/write-offs')
  @RequirePermission('catalog.manage')
  writeOff(
    @CurrentSession() s: PosSession,
    @Param('id') id: string,
    @Headers('idempotency-key') key: unknown,
    @Body() body: unknown,
  ) {
    const { idempotencyKey } = validate(
      z.object({ idempotencyKey: IdempotencyKey }),
      { idempotencyKey: key },
    );
    return this.stock.writeOff(
      s.tenantId,
      s.actorId,
      parseId(id),
      idempotencyKey,
      validate(WriteOffInput, body),
    );
  }

  @Post('opening')
  @RequirePermission('catalog.manage')
  opening(@CurrentSession() s: PosSession, @Body() body: unknown) {
    return this.stock.opening(
      s.tenantId,
      s.actorId,
      validate(OpeningInput, body),
    );
  }
}
