import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import path from "node:path";

const dir = path.dirname(fileURLToPath(import.meta.url));

// Root config for the repo-wide `npx vitest run` that CI's `test` job uses.
// Backoffice modules import via the `@/` tsconfig alias; without it resolved
// here, any backoffice test whose import chain touches `@/…` fails to even
// load (first hit: par-calc.test.ts → par-calc.ts → `@/lib/prisma`, #714).
// apps/backoffice/vitest.config.ts declares the same alias but only applies
// when vitest runs from inside that app — vitest does not auto-apply nested
// configs to a root run. apps/order uses `@/` too, so the alias follows the
// importing file: order files get apps/order/src, everything else backoffice.
const backofficeSrc = path.resolve(dir, "apps/backoffice/src");
const orderSrc = path.resolve(dir, "apps/order/src");

export default defineConfig({
  plugins: [
    {
      name: "at-alias-per-app",
      enforce: "pre",
      resolveId(id, importer) {
        if (!id.startsWith("@/")) return null;
        const root = importer?.startsWith(orderSrc + path.sep) ? orderSrc : backofficeSrc;
        return this.resolve(path.join(root, id.slice(2)), importer, { skipSelf: true });
      },
    },
  ],
});
