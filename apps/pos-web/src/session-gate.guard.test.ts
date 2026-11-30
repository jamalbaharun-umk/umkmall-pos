import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guard for UMK-2141 (item 5): every page route has a loader or a beforeLoad. A screen without one that only reads the
 * shell's `Me` showed an expired session as "Anda tidak punya izin" (/mulai, /catalog/products/impor) or an endless
 * skeleton (/pengaturan/panduan): only `api()` sends a signed-out visitor to sign in. Such a screen takes
 * `loader: () => requireSession()` (lib/session-gate.ts). Server routes (`.ts`) and `-` files are not pages.
 */
const ROUTES = join(__dirname, "routes");

function pages(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return pages(p);
    return /\.tsx$/.test(n) && !n.startsWith("-") && n !== "__root.tsx"
      ? [p]
      : [];
  });
}

describe("session gate", () => {
  it("every page route loads through pos-api or requireSession, so an expired session goes to sign-in", () => {
    const missing = pages(ROUTES)
      .filter((p) => readFileSync(p, "utf8").includes("createFileRoute("))
      .filter((p) => !/\n\s+(loader|beforeLoad):/.test(readFileSync(p, "utf8")))
      .map((p) => relative(ROUTES, p));
    expect(missing).toEqual([]);
  });
});
