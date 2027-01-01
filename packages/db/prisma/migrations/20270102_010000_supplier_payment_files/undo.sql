BEGIN;
DROP TABLE "PaymentFile";
ALTER TABLE "Supplier" DROP COLUMN "registrationNumber", DROP COLUMN "paymentHold";
ALTER TABLE "Invoice" DROP COLUMN "paymentHold";
COMMIT;
