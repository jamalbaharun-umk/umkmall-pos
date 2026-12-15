import { AgentModule } from './agent/agent.module';
import { OAuthModule } from './oauth/oauth.module';
import { AnalyticsModule } from './analytics/analytics';
import { AssistantModule } from './assistant/assistant.controller';
import { CreditPurchasesModule } from './assistant/purchases.controller';
import { AssistantAutoModule } from './assistant/auto/auto.controller';
import { AuditModule } from './audit/audit.controller';
import { Module } from '@nestjs/common';
import { VoidPins } from './void/void-pin';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ErrorFilter } from './common/error.filter';
import { CatalogModule } from './catalog/catalog.module';
import { AuthController } from './auth/auth.controller';
import { DbModule } from './db/db.module';
import { StaffModule } from './staff/staff.module';
import { StockModule } from './stock/stock.module';
import { SuppliersModule } from './suppliers/suppliers.controller';
import { PurchasingModule } from './purchasing/purchasing.controller';
import { StockOpnameModule } from './stock-opname/stock-opname.controller';
import { SalesModule } from './sales/sales.module';
import { ReportsModule } from './reports/reports.controller';
import { ReportExportModule } from './reports/export/export.controller';
import { ShiftsModule } from './shifts/shifts.module';
import { HoldsModule } from './holds/holds.controller';
import { MembersModule } from './members/members.controller';
import { VouchersModule } from './vouchers/vouchers.controller';
import { PaymentMethodsModule } from './payment-methods/payment-methods.controller';
import { ReceivablesModule } from './receivables/receivables.controller';
import { StoreCashModule } from './store-cash/store-cash.controller';
import { CashCorrectionsModule } from './cash-corrections/cash-corrections.controller';
import { ExpensesModule } from './expenses/expenses.controller';
import { PurgeModule } from './purge/purge.controller';
import { SummariesModule } from './summaries/summaries.controller';
import { InsightsModule } from './insights/insights.controller';
import { RestockModule } from './restock/restock.controller';
import { ProposalsModule } from './proposals/proposals.controller';
import { BenchmarkModule } from './benchmark/benchmark.controller';
import { CatalogOnlineModule } from './catalog-online/catalog-online.controller';
import { FinancingModule } from './financing/financing.controller';
import { BuyerSourcesModule } from './buyer-sources/buyer-sources.controller';
import { RestaurantModule } from './restaurant/restaurant.controller';
import { KitchenModule } from './kitchen/kitchen.controller';
import { PromoResultsModule } from './promo-results/promo-results.controller';
import { StorefrontModule } from './storefront/storefront.controller';
import { StoreModule } from './store/store.controller';
import { VoidModule } from './void/void.controller';
import { PaymentsModule } from './payments-client/payments.module';
import { RecipesModule } from './recipes/recipes.controller';
import { OnboardingModule } from './onboarding/onboarding.controller';
import { GuidesModule } from './guides/guides.controller';
import { ProductionModule } from './production/production.controller';
import { HelperModule } from './helper/helper.controller';
import { BusinessHealthModule } from './business-health/business-health.controller';
import { HealthController } from './health/health.controller';
import { SessionGuard } from './tenancy/session.guard';
import { TenancyController } from './tenancy/tenancy.controller';

@Module({
  imports: [
    DbModule,
    AnalyticsModule,
    CatalogModule,
    StaffModule,
    AgentModule,
    OAuthModule,
    StockModule,
    SuppliersModule,
    PurchasingModule,
    StockOpnameModule,
    ShiftsModule,
    SalesModule,
    ReportsModule,
    ReportExportModule,
    MembersModule,
    HoldsModule,
    VouchersModule,
    PaymentMethodsModule,
    ReceivablesModule,
    StoreCashModule,
    CashCorrectionsModule,
    ExpensesModule,
    BusinessHealthModule,
    PurgeModule,
    StoreModule,
    SummariesModule,
    InsightsModule,
    RestockModule,
    ProposalsModule,
    BenchmarkModule,
    FinancingModule,
    CatalogOnlineModule,
    BuyerSourcesModule,
    RestaurantModule,
    KitchenModule,
    PromoResultsModule,
    StorefrontModule,
    VoidModule,
    PaymentsModule,
    AuditModule,
    RecipesModule,
    OnboardingModule,
    GuidesModule,
    ProductionModule,
    HelperModule,
    AssistantModule,
    CreditPurchasesModule,
    AssistantAutoModule,
  ],
  controllers: [HealthController, TenancyController, AuthController],
  providers: [
    { provide: APP_GUARD, useClass: SessionGuard },
    { provide: APP_FILTER, useClass: ErrorFilter },
    // UMK-2121: /tenant/me tells the owner's shell whether the owner PIN exists.
    VoidPins,
  ],
})
export class AppModule {}
