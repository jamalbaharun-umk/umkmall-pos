import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  Module,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { WindowLimiter } from '../agent/rate-limit';
import { CatalogModule } from '../catalog/catalog.module';
import { HoldsModule } from '../holds/holds.controller';
import { addressKey } from '../staff/address-limits';
import { parseBody, parseId } from '../staff/http';
import { RequirePermission } from '../staff/require-permission';
import { CurrentSession, Public } from '../tenancy/decorators';
import type { PosSession } from '../tenancy/session';
import {
  CatalogOnlineService,
  ListQuery,
  OrderInput,
  PublicQuery,
  RejectAllInput,
  RejectInput,
  SettingsInput,
  Slug,
} from './catalog-online.service';

/** Page reads per network address a minute. */
const PUBLIC_READS_PER_MINUTE = 240;
/** Photo reads per network address a minute: a page of 50 products asks for 50 at once. */
const PUBLIC_IMAGES_PER_MINUTE = 1200;

function slugOf(raw: string): string {
  const r = Slug.safeParse(raw);
  if (!r.success) throw new NotFoundException({ code: 'not_found' });
  return r.data;
}

/**
 * The buyer's side of "Katalog online" (design 88): no session, read by the page address. Every call is counted per
 * network address before the database; an order is also capped per address and per store in the service.
 */
@Controller('public/catalog')
export class PublicCatalogController {
  private readonly reads = new WindowLimiter(PUBLIC_READS_PER_MINUTE, 60_000);
  private readonly images = new WindowLimiter(PUBLIC_IMAGES_PER_MINUTE, 60_000);

  constructor(private readonly service: CatalogOnlineService) {}

  private limit(req: Request, limiter = this.reads) {
    if (limiter.hit(addressKey(req.ip ?? 'unknown'))) return;
    throw new HttpException(
      {
        message: 'Terlalu banyak permintaan. Coba lagi sebentar lagi.',
        code: 'too_many_attempts',
      },
      429,
    );
  }

  @Public()
  @Get(':slug')
  page(@Param('slug') slug: string, @Query() q: unknown, @Req() req: Request) {
    this.limit(req);
    return this.service.page(slugOf(slug), parseBody(PublicQuery, q));
  }

  @Public()
  @Get(':slug/products/:id/image')
  async image(
    @Param('slug') slug: string,
    @Param('id') id: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    this.limit(req, this.images);
    const image = await this.service.image(slugOf(slug), parseId(id));
    res
      .set({
        'Content-Type': image.contentType,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Cache-Control': 'public, max-age=300',
      })
      .send(image.body);
  }

  @Public()
  @Post(':slug/orders')
  @HttpCode(201)
  order(
    @Param('slug') slug: string,
    @Body() body: unknown,
    @Req() req: Request,
  ) {
    this.limit(req);
    const address = addressKey(req.ip ?? 'unknown');
    return this.service.order(
      slugOf(slug),
      parseBody(OrderInput, body),
      address,
    );
  }
}

/** The store's side: the owner's page settings and the till's "Pesanan masuk". */
@Controller()
export class CatalogOnlineController {
  constructor(private readonly service: CatalogOnlineService) {}

  @Get('catalog-online/settings')
  settings(@CurrentSession() s: PosSession) {
    if (s.kind !== 'owner') throw new ForbiddenException();
    return this.service.settings(s.tenantId);
  }

  @Put('catalog-online/settings')
  save(@CurrentSession() s: PosSession, @Body() body: unknown) {
    if (s.kind !== 'owner') throw new ForbiddenException();
    return this.service.save(s, parseBody(SettingsInput, body));
  }

  @RequirePermission('sales.create')
  @Get('catalog-orders')
  list(@CurrentSession() s: PosSession, @Query() q: unknown) {
    return this.service.list(s.tenantId, parseBody(ListQuery, q));
  }

  @RequirePermission('sales.create')
  @Get('catalog-orders/count')
  count(@CurrentSession() s: PosSession) {
    return this.service.count(s.tenantId);
  }

  @RequirePermission('sales.create')
  @Post('catalog-orders/reject-all')
  @HttpCode(200)
  rejectAll(@CurrentSession() s: PosSession, @Body() body: unknown) {
    return this.service.rejectAll(s, parseBody(RejectAllInput, body));
  }

  @RequirePermission('sales.create')
  @Post('catalog-orders/:id/accept')
  @HttpCode(200)
  accept(@CurrentSession() s: PosSession, @Param('id') id: string) {
    return this.service.accept(s, parseId(id));
  }

  @RequirePermission('sales.create')
  @Post('catalog-orders/:id/reject')
  @HttpCode(200)
  reject(
    @CurrentSession() s: PosSession,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.service.reject(s, parseId(id), parseBody(RejectInput, body));
  }
}

@Module({
  imports: [HoldsModule, CatalogModule],
  controllers: [PublicCatalogController, CatalogOnlineController],
  providers: [CatalogOnlineService],
})
export class CatalogOnlineModule {}
