import { createServerFn } from "@tanstack/react-start";
import { api } from "./api.server";

/**
 * UMK-2141 (item 5): the loader of a screen that reads nothing from pos-api on its own (it works from the shell's
 * `Me`). Without it an expired session reached such a screen as "Anda tidak punya izin" or an empty page, because
 * only `api()` sends a signed-out visitor to the sign-in page: it refreshes an owner's session once, and a refused
 * refresh, no session at all, or an ended cashier or helper session redirects. Any other answer is left to the screen.
 */
export const requireSession = createServerFn().handler(async () => {
  await api("/tenant/me");
  return null;
});
