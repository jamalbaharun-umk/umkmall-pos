// Every POS table is exported here. A new table: add `.enableRLS()` and a tenantId column
// (test/db.e2e-spec.ts fails on a pos table without RLS).
export * from './tenants';
export * from './catalog';
export * from './staff';
export * from './stock';
export * from './purchasing';
export * from './purchase-payments';
export * from './sales';
export * from './reports';
export * from './members';
export * from './receivables';
export * from './shift-cash';
export * from './store-cash';
export * from './expenses';
export * from './voids';
export * from './holds';
export * from './payment-sync';
export * from './store';
export * from './agent';
export * from './audit';
export * from './recipes';
export * from './guides';
export * from './production';
export * from './helper';
export * from './cash-corrections';
export * from './assistant';
export * from './restaurant';
