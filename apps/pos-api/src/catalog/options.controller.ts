import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { RequirePermission } from '../staff/require-permission';
import { CurrentSession, HelperRoute } from '../tenancy/decorators';
import type { PosSession } from '../tenancy/session';
import { parse, Uuid } from './catalog.schemas';
import { OptionGroupInput, ProductOptionGroupsInput } from './options.schemas';
import { OptionsService } from './options.service';
import { BundleItemsInput, BundlesService } from './bundles.service';

// A malformed id can never name a row of this store: 404, same as another store's id.
const idOf = (raw: string) => {
  const r = Uuid.safeParse(raw);
  return r.success ? r.data : '00000000-0000-0000-0000-000000000000';
};

/** UMK-2385 RM1: menu options shared by products. Not agent routes. */
@Controller('catalog/option-groups')
export class OptionGroupsController {
  constructor(private readonly options: OptionsService) {}

  /** The till reads every group to ask for choices, the helper till too. */
  @HelperRoute()
  @Get()
  list(@CurrentSession() s: PosSession) {
    return this.options.list(s.tenantId);
  }

  @HelperRoute()
  @Get(':id')
  get(@CurrentSession() s: PosSession, @Param('id') id: string) {
    return this.options.get(s.tenantId, idOf(id));
  }

  @Post()
  @RequirePermission('catalog.manage')
  create(@CurrentSession() s: PosSession, @Body() body: unknown) {
    return this.options.create(s.tenantId, parse(OptionGroupInput, body));
  }

  @Patch(':id')
  @RequirePermission('catalog.manage')
  update(
    @CurrentSession() s: PosSession,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.options.update(
      s.tenantId,
      idOf(id),
      parse(OptionGroupInput, body),
    );
  }

  @Delete(':id')
  @RequirePermission('catalog.manage')
  remove(@CurrentSession() s: PosSession, @Param('id') id: string) {
    return this.options.remove(s.tenantId, idOf(id));
  }
}

@Controller('catalog/products/:productId/option-groups')
export class ProductOptionGroupsController {
  constructor(private readonly options: OptionsService) {}

  @HelperRoute()
  @Get()
  get(@CurrentSession() s: PosSession, @Param('productId') id: string) {
    return this.options.ofProduct(s.tenantId, idOf(id));
  }

  @Put()
  @RequirePermission('catalog.manage')
  set(
    @CurrentSession() s: PosSession,
    @Param('productId') id: string,
    @Body() body: unknown,
  ) {
    return this.options.setOfProduct(
      s.tenantId,
      idOf(id),
      parse(ProductOptionGroupsInput, body),
    );
  }
}

/** UMK-2385 RM4 (design 77): a paket's fixed items. Its slots are its option groups (above). */
@Controller('catalog/products/:productId/bundle-items')
export class BundleItemsController {
  constructor(private readonly bundles: BundlesService) {}

  @HelperRoute()
  @Get()
  list(@CurrentSession() s: PosSession, @Param('productId') id: string) {
    return this.bundles.items(s.tenantId, idOf(id));
  }

  @Put()
  @RequirePermission('catalog.manage')
  set(
    @CurrentSession() s: PosSession,
    @Param('productId') id: string,
    @Body() body: unknown,
  ) {
    return this.bundles.setItems(
      s.tenantId,
      idOf(id),
      parse(BundleItemsInput, body),
    );
  }
}
