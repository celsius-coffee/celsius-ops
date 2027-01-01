-- Bulk payment files for supplier bills (Maybank2u Biz).
--
-- APPLIED to production 2 Jan 2027 (owner's go), before the code in the same
-- pull request was deployed. It had to come first: the code reads the new "Supplier" and "Invoice" columns
-- wherever it loads a supplier or a bill.
-- Additive: three empty columns and one new table. The code running today is unaffected.
-- Undo: undo.sql beside this file, after the code is reverted.

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE "Supplier" ADD COLUMN "registrationNumber" text, ADD COLUMN "paymentHold" text;
ALTER TABLE "Invoice" ADD COLUMN "paymentHold" text;

CREATE TABLE "PaymentFile" (
  "id"            text NOT NULL,
  "company"       text NOT NULL,
  "payDate"       date NOT NULL,
  "reference"     text NOT NULL,
  "total"         numeric(12,2) NOT NULL,
  "lines"         jsonb NOT NULL,
  "csv"           text NOT NULL,
  "createdById"   text NOT NULL,
  "createdAt"     timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "cancelledAt"   timestamptz(3),
  "cancelledById" text,
  CONSTRAINT "PaymentFile_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PaymentFile_company_reference_key" ON "PaymentFile" ("company", "reference");
CREATE INDEX "PaymentFile_createdAt_idx" ON "PaymentFile" ("createdAt");

-- Server-side access only: RLS on, no policies. The files hold bank account numbers.
ALTER TABLE "PaymentFile" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "PaymentFile" FROM anon, authenticated;

-- Registration numbers as printed on each supplier's own invoices or statements,
-- for the suppliers paid into a Maybank account (read 1 Jan 2027).
UPDATE "Supplier" s SET "registrationNumber" = r.reg
FROM (VALUES
  ('ddeff090-b407-48df-b467-8a309650c0b1', '202203208254'), -- JS Breadserie Enterprise
  ('0116e576-42ad-4901-bde5-c741c2ce8230', '202603112092'), -- Carrie Coffee Roastery
  ('e05a1e3f-8b2e-4d1b-bdf7-c12283d25eb2', '200501007541'), -- PTS Food Distribution
  ('029aeb76-0c62-4f14-9385-0cc90006d12f', '201201021096'), -- Global Coffee Resources
  ('7dfa7611-dae7-42ae-bcde-e26bf0bd3d1f', '197701001015'), -- BGS Trading
  ('0e6c2ae2-7e8c-4a66-87de-30fd78aa33e7', '199801001312'), -- Rich Products (Malaysia)
  ('297a2c91-fd18-44c3-b029-a839c7867e97', '202501044910'), -- Feast Market Place
  ('1ed0b19a-1f25-488b-b79c-cb13a00de346', '202001004331'), -- Beard Brothers Meats
  ('796a567f-4b5e-4ee1-a200-289a2512415d', '003158063-X'),  -- NYC Treats Resources (old number, all they print)
  ('de1b7bdf-366f-472b-8303-df8b18a581c5', 'TR0214664-U'),  -- Milk & Moka Marketing (old number, all they print)
  ('6c2d87d5-68bd-4e43-8602-fa3c1612d2c0', '1217747-D')     -- Ultra Green Supplies (old number, all they print)
) AS r(supplier_id, reg)
WHERE s."id" = r.supplier_id;

-- The two suppliers that must not be paid from a file yet.
UPDATE "Supplier" SET "paymentHold" = 'Their RM4,352.90 credit has to come off the December bills first'
  WHERE "id" = '2c3eb47d-1bbe-44e9-8048-636c3af85d89'; -- Unique Paper (owner, 31 Dec 2026)
UPDATE "Supplier" SET "paymentHold" = 'The bank account here (RHB) is not the one on their paperwork (Hong Leong). Confirm by phone'
  WHERE "id" = '16574fb6-d877-438e-86c8-3b6243f31769'; -- Pastry World

DO $$ BEGIN
  IF (SELECT count(*) FROM "Supplier" WHERE "registrationNumber" IS NOT NULL) <> 11
     OR (SELECT count(*) FROM "Supplier" WHERE "paymentHold" IS NOT NULL) <> 2 THEN
    RAISE EXCEPTION 'Expected 11 registration numbers and 2 holds. Nothing changed.';
  END IF;
END $$;

COMMIT;
