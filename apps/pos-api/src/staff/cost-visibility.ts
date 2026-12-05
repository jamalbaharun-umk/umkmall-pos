import type { PosSession } from '../tenancy/session';
import { hasPermission } from './require-permission';

/**
 * Cost price is margin data: only actors who manage the catalog, read reports or buy stock see a product's cost
 * (its `costPrice`, which products have none, and the unit cost of its stock batches).
 */
export const seesProductCost = (s: PosSession): boolean =>
  (['catalog.manage', 'reports.view', 'purchasing.manage'] as const).some((k) =>
    hasPermission(s, k),
  );
