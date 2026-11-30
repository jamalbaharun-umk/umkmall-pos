import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { RequirePermission } from '../staff/require-permission';
import { CurrentSession, HelperRoute } from '../tenancy/decorators';
import type { PosSession } from '../tenancy/session';
import { parse, Uuid } from './catalog.schemas';
import {
  VariantGroupCreate,
  VariantsAdd,
  VariantUpdate,
} from './variants.schemas';
import { VariantsService } from './variants.service';

// A malformed id can never name a row of this store: 404, same as another store's id.
const idOf = (raw: string) => {
  const r = Uuid.safeParse(raw);
  return r.success ? r.data : '00000000-0000-0000-0000-000000000000';
};

/** UMK-2163: products sold in sizes and colours; each combination is a product of its own. Not agent routes. */
@Controller('catalog/variant-groups')
export class VariantGroupsController {
  constructor(private readonly variants: VariantsService) {}

  @Post()
  @RequirePermission('catalog.manage')
  create(@CurrentSession() s: PosSession, @Body() body: unknown) {
    return this.variants.create(
      s.tenantId,
      s.actorId,
      parse(VariantGroupCreate, body),
    );
  }

  /** The till's size and colour picker reads it, the helper till too. */
  @HelperRoute()
  @Get(':id')
  get(@CurrentSession() s: PosSession, @Param('id') id: string) {
    return this.variants.get(s.tenantId, idOf(id));
  }

  @Post(':id/variants')
  @RequirePermission('catalog.manage')
  add(
    @CurrentSession() s: PosSession,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.variants.add(
      s.tenantId,
      s.actorId,
      idOf(id),
      parse(VariantsAdd, body),
    );
  }

  @Patch(':id/variants/:productId')
  @RequirePermission('catalog.manage')
  update(
    @CurrentSession() s: PosSession,
    @Param('id') id: string,
    @Param('productId') productId: string,
    @Body() body: unknown,
  ) {
    return this.variants.update(
      s.tenantId,
      s.actorId,
      idOf(id),
      idOf(productId),
      parse(VariantUpdate, body),
    );
  }
}
