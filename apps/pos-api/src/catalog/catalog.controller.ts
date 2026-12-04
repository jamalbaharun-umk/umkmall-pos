import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { fieldError, validate } from '../common/validation';
import { ListQuery } from '../common/paging';
import { AgentRoute, CurrentSession, HelperRoute } from '../tenancy/decorators';
import { hasPermission, RequirePermission } from '../staff/require-permission';
import type { PosSession } from '../tenancy/session';
import {
  AgentProductCreate,
  CategoryInput,
  parse,
  ProductCreate,
  ImportInput,
  QuickProductCreate,
  ProductQuery,
  ProductUpdate,
  Uuid,
} from './catalog.schemas';
import { CatalogService } from './catalog.service';
import { ImportService } from './import.service';

// A malformed id can never name a row of this store: 404, same as another store's id.
const idOf = (raw: string) => {
  const r = Uuid.safeParse(raw);
  return r.success ? r.data : '00000000-0000-0000-0000-000000000000';
};

@Controller('catalog/categories')
export class CategoriesController {
  constructor(private readonly catalog: CatalogService) {}

  @AgentRoute()
  @Get()
  async list(@CurrentSession() s: PosSession, @Query() query: unknown) {
    // Design 71: the Kategori screen and the pickers read one page; without `page` the whole list (UMKMall's agent).
    const q = validate(ListQuery, query);
    if (q.page)
      return this.catalog.pageCategories(s.tenantId, { ...q, page: q.page });
    return { data: await this.catalog.listCategories(s.tenantId) };
  }

  @Get(':id')
  get(@CurrentSession() s: PosSession, @Param('id') id: string) {
    return this.catalog.getCategory(s.tenantId, idOf(id));
  }

  @AgentRoute()
  @Post()
  @RequirePermission('catalog.manage')
  create(@CurrentSession() s: PosSession, @Body() body: unknown) {
    return this.catalog.createCategory(
      s.tenantId,
      parse(CategoryInput, body).name,
      s,
    );
  }

  @Patch(':id')
  @RequirePermission('catalog.manage')
  update(
    @CurrentSession() s: PosSession,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.catalog.updateCategory(
      s.tenantId,
      idOf(id),
      parse(CategoryInput, body).name,
    );
  }

  @Delete(':id')
  @RequirePermission('catalog.manage')
  @HttpCode(204)
  async remove(@CurrentSession() s: PosSession, @Param('id') id: string) {
    await this.catalog.deleteCategory(s.tenantId, idOf(id));
  }
}

/** Photos UMKMall's agent may add to one product (the owner can add more in the POS). */
export const AGENT_MAX_IMAGES = 10;

/** Cost price is margin data: only actors who manage the catalog, read reports or buy stock see it. */
/** Who may see a product's cost (and so which products have none). */
const seesCost = (s: PosSession) =>
  (['catalog.manage', 'reports.view', 'purchasing.manage'] as const).some((k) =>
    hasPermission(s, k),
  );

function withoutCost<T extends Record<string, unknown>>(s: PosSession, p: T) {
  if (seesCost(s)) return p;
  const rest: Record<string, unknown> = { ...p };
  delete rest.costPrice;
  delete rest.costMissingCount;
  return rest;
}

@Controller('catalog/products')
export class ProductsController {
  constructor(
    private readonly catalog: CatalogService,
    private readonly imports: ImportService,
  ) {}

  @AgentRoute()
  @HelperRoute()
  @Get()
  async list(@CurrentSession() s: PosSession, @Query() query: unknown) {
    const q = parse(ProductQuery, query);
    // PR 88 review: the cost filter would tell an actor who may not see costs which products have none.
    if (!seesCost(s)) q.cost = undefined;
    const page = await this.catalog.listProducts(s.tenantId, q);
    // Without cost visibility neither a product's cost nor how many lack one (UMK-2130).
    return withoutCost(s, {
      ...page,
      data: page.data.map((p) => withoutCost(s, p)),
    });
  }

  @AgentRoute()
  @Post()
  @RequirePermission('catalog.manage')
  create(@CurrentSession() s: PosSession, @Body() body: unknown) {
    // UMKMall's agent creates with one base price only (AgentProductCreate); it never edits a product afterwards.
    return this.catalog.createProduct(
      s.tenantId,
      s.kind === 'agent'
        ? parse(AgentProductCreate, body)
        : parse(ProductCreate, body),
      { actor: s },
    );
  }

  /** UMK-2129: the file's rows with their errors, nothing saved. */
  @Post('import/preview')
  @HttpCode(200)
  @RequirePermission('catalog.manage')
  previewImport(@CurrentSession() s: PosSession, @Body() body: unknown) {
    return this.imports.preview(s.tenantId, parse(ImportInput, body).csv);
  }

  /** UMK-2129: saves the rows that pass; answers how many were made and which rows were not. */
  @Post('import')
  @RequirePermission('catalog.manage')
  runImport(@CurrentSession() s: PosSession, @Body() body: unknown) {
    return this.imports.import(
      s.tenantId,
      s.actorId,
      parse(ImportInput, body).csv,
    );
  }

  /** UMK-2130: "Produk cepat" from the till (name and price, cost optional); not an agent route. */
  @Post('quick')
  @RequirePermission('catalog.manage')
  createQuick(@CurrentSession() s: PosSession, @Body() body: unknown) {
    return this.catalog.createQuickProduct(
      s.tenantId,
      parse(QuickProductCreate, body),
    );
  }

  @AgentRoute()
  @Get(':id')
  async get(@CurrentSession() s: PosSession, @Param('id') id: string) {
    return withoutCost(s, await this.catalog.getProduct(s.tenantId, idOf(id)));
  }

  @Patch(':id')
  @RequirePermission('catalog.manage')
  update(
    @CurrentSession() s: PosSession,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.catalog.updateProduct(
      s.tenantId,
      idOf(id),
      parse(ProductUpdate, body),
    );
  }

  @Delete(':id')
  @RequirePermission('catalog.manage')
  @HttpCode(204)
  async remove(@CurrentSession() s: PosSession, @Param('id') id: string) {
    await this.catalog.deleteProduct(s.tenantId, idOf(id));
  }

  // UMKMall's agent may ADD a photo (append only): it never deletes or replaces one, and never edits the product.
  @AgentRoute()
  @Post(':id/images')
  @RequirePermission('catalog.manage')
  // Multer stops at 2 MB + 1 byte; the service refuses anything over 2 MB with 422.
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 2 * 1024 * 1024 + 1, files: 1 },
    }),
  )
  async addImage(
    @CurrentSession() s: PosSession,
    @Param('id') id: string,
    @UploadedFile() file: { buffer: Buffer } | undefined,
  ) {
    // UMKMall's agent may add photos up to a cap per product, so a looping agent cannot fill the storage.
    // shortcut: counted before the insert, so two agent uploads at once can pass the cap by one; lock if it matters.
    if (s.kind === 'agent') {
      const p = await this.catalog.getProduct(s.tenantId, idOf(id));
      if ((p.images as unknown[]).length >= AGENT_MAX_IMAGES)
        throw fieldError(
          'file',
          `Produk ini sudah punya ${AGENT_MAX_IMAGES} foto; agent tidak bisa menambah lagi`,
        );
    }
    return this.catalog.addImage(s.tenantId, idOf(id), file, s);
  }

  @HelperRoute()
  @Get(':id/images/:imageId')
  async getImage(
    @CurrentSession() s: PosSession,
    @Param('id') id: string,
    @Param('imageId') imageId: string,
    @Res() res: Response,
  ) {
    const image = await this.catalog.getImage(
      s.tenantId,
      idOf(id),
      idOf(imageId),
    );
    res
      .set({
        'Content-Type': image.contentType,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=300',
      })
      .send(image.body);
  }

  @Delete(':id/images/:imageId')
  @RequirePermission('catalog.manage')
  @HttpCode(204)
  async removeImage(
    @CurrentSession() s: PosSession,
    @Param('id') id: string,
    @Param('imageId') imageId: string,
  ) {
    await this.catalog.deleteImage(s.tenantId, idOf(id), idOf(imageId));
  }
}
