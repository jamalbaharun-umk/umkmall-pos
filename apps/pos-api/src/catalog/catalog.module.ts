import { Module } from '@nestjs/common';
import { loadEnv } from '../config';
import { CategoriesController, ProductsController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { ImportService } from './import.service';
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
  ],
  providers: [
    CatalogService,
    ImportService,
    VariantsService,
    {
      provide: OBJECT_STORAGE,
      useFactory: () => createObjectStorage(loadEnv()),
    },
  ],
  exports: [CatalogService],
})
export class CatalogModule {}
