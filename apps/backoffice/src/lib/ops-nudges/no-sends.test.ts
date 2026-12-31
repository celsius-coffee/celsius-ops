import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Owner, 31 Dec 2026: "remove staff reminders. no need anymore for ops". The ops
// checks record what they find and must not message anyone again by accident.
describe("ops checks", () => {
  for (const file of ["index.ts", "../ops-pulse/ledger.ts"]) {
    it(`${file} has no way to message staff`, () => {
      const src = readFileSync(resolve(__dirname, file), "utf8");
      expect(src).not.toMatch(/ops-pulse\/sender|\.\/sender|lib\/whatsapp|ops-push/);
    });
  }
});
