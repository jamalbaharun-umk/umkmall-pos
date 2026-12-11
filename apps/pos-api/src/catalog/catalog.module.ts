import { Module } from '@nestjs/common';
import { loadEnv } from '../config';
import { CategoriesController, ProductsController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { ImportService } from './import.service';
import { BundlesService } from './bundles.service';
import {
  BundleItemsController,
  OptionGroupsController,
  ProductOptionGroupsController,
} from './options.controller';
import { OptionsService } from './options.service';
import { VariantGroupsController } from './variants.controller';
import { VariantsService } from './variants.service';
import { RecipesModule } from '../recipes/recipes.controller';
import { StockModule } from '../stock/stock.module';
import { createObjectStorage, OBJECT_STORAGE } from './storage';

@Module({
  imports: [StockModule, RecipesModule],
  controllers: [
    CategoriesController,
    ProductsController,
    VariantGroupsController,
    OptionGroupsController,
    ProductOptionGroupsController,
    BundleItemsController,
  ],
  providers: [
    CatalogService,
    ImportService,
    VariantsService,
    OptionsService,
    BundlesService,
    {
      provide: OBJECT_STORAGE,
      useFactory: () => createObjectStorage(loadEnv()),
    },
  ],
  exports: [CatalogService, OptionsService, BundlesService],
})
export class CatalogModule {}
