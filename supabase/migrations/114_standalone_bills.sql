-- Bills that stand on their own.
--
-- Until now every payment request and staff claim also created an "Order" row
-- (PAY_AND_CLAIM / PAYMENT_REQUEST) only to hold the bill's items, number and
-- claimant. New ones are an "Invoice" with its own reference and its own lines,
-- linked straight to the delivery it came with.
--
-- APPLIED to production (kqdcdhpnyuwrxqhbuyfl) 28 Dec 2026, 20:48 MYT, on Ammar's
-- go, in one transaction, before the code. Verified after: columns, table, keys
-- and RLS in place, no existing row filled in or changed.
-- Copy kept at supabase/migrations/114_standalone_bills.sql (applied-history trail).
--
-- Additive: three nullable columns on "Invoice", one on "Receiving", one new
-- table. No existing row is changed or moved.
--
-- Undo (first restore the previous code; bills created meanwhile would lose
-- their reference and lines):
--   BEGIN;
--   ALTER TABLE "Receiving" DROP COLUMN "invoiceId";
--   DROP TABLE "InvoiceLine";
--   ALTER TABLE "Invoice" DROP CONSTRAINT "Invoice_claimedById_fkey";
--   ALTER TABLE "Invoice" DROP COLUMN "createdById", DROP COLUMN "aiExtracted", DROP COLUMN "billRef";
--   COMMIT;

BEGIN;

ALTER TABLE "Invoice" ADD COLUMN "billRef" text;
ALTER TABLE "Invoice" ADD COLUMN "createdById" text;
ALTER TABLE "Invoice" ADD COLUMN "aiExtracted" jsonb;
ALTER TABLE "Receiving" ADD COLUMN "invoiceId" text;

CREATE TABLE "InvoiceLine" (
  "id"               text NOT NULL,
  "invoiceId"        text NOT NULL,
  "lineNo"           integer NOT NULL,
  "description"      text NOT NULL,
  "productId"        text,
  "productPackageId" text,
  "quantity"         numeric(65, 30) NOT NULL,
  "unitPrice"        numeric(65, 30) NOT NULL,
  "amount"           numeric(65, 30) NOT NULL,
  "createdAt"        timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InvoiceLine_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "InvoiceLine_invoiceId_lineNo_key" ON "InvoiceLine" ("invoiceId", "lineNo");
CREATE INDEX "InvoiceLine_productId_idx" ON "InvoiceLine" ("productId");
CREATE UNIQUE INDEX "Invoice_billRef_key" ON "Invoice" ("billRef");
CREATE INDEX "Receiving_invoiceId_idx" ON "Receiving" ("invoiceId");

ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_claimedById_fkey"
  FOREIGN KEY ("claimedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_createdById_fkey"
  FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_invoiceId_fkey"
  FOREIGN KEY ("invoiceId") REFERENCES "Invoice" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_productPackageId_fkey"
  FOREIGN KEY ("productPackageId") REFERENCES "ProductPackage" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Receiving" ADD CONSTRAINT "Receiving_invoiceId_fkey"
  FOREIGN KEY ("invoiceId") REFERENCES "Invoice" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Server-side access only, like "Order" and "Invoice": RLS on, no policies.
ALTER TABLE "InvoiceLine" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "InvoiceLine" FROM anon, authenticated;

COMMIT;
