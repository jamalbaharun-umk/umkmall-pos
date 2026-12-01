import type { NestExpressApplication } from '@nestjs/platform-express';
import { json, urlencoded } from 'express';

/** A product photo sent to the MCP server as base64 (2 MB image ≈ 2.7 MB of text, plus the JSON-RPC envelope). */
export const MCP_BODY_LIMIT = '3mb';
/** UMK-2129: the product import's CSV text (1 600 000 characters, a6-16; mostly 1 byte each, plus JSON escapes). Kept
 * near that size: the body is parsed before the session guard. */
export const IMPORT_BODY_LIMIT = '4mb';

/**
 * Body parsing, set once here for the app and its tests (create the app with `bodyParser: false`): Nest's defaults
 * (JSON and urlencoded, 100 kB) everywhere, and a larger JSON limit on `/mcp` only, for `add_product_photo`.
 */
export function configureBody(app: NestExpressApplication): void {
  app.use('/mcp', json({ limit: MCP_BODY_LIMIT }));
  // UMK-2129: a 2,000-row CSV import (a6-16) (the routes cap the text at IMPORT_MAX_CHARS).
  app.use('/catalog/products/import', json({ limit: IMPORT_BODY_LIMIT }));
  app.use(json({ limit: '100kb' }));
  app.use(urlencoded({ extended: true, limit: '100kb' }));
}
