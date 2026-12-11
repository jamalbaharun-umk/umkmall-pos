import { Module } from '@nestjs/common';
import { RecipesModule } from '../recipes/recipes.controller';
import { StockModule } from '../stock/stock.module';
import { VoidPins } from '../void/void-pin';
import { SalesController } from './sales.controller';
import { SalesService } from './sales.service';

@Module({
  imports: [StockModule, RecipesModule],
  controllers: [SalesController],
  providers: [SalesService, VoidPins],
  exports: [SalesService],
})
export class SalesModule {}
