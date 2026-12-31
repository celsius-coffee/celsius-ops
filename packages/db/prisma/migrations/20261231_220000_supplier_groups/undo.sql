BEGIN;
DROP TABLE "SupplierOutbox";
DROP TABLE "SupplierGroupMessage";
ALTER TABLE "Supplier" DROP COLUMN "waGroupJid", DROP COLUMN "waGroupName";
COMMIT;
