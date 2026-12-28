-- Old payment requests and staff claims lose their stand-in order.
--
-- Since 28 Dec 2026 a request or claim is a bill on its own. The older ones
-- (1,592 on that day) still sit behind an "Order" row that was never an order.
-- This moves their number, claimant, items and deliveries onto the bill, and
-- puts the order rows away in the "archive" schema.
--
-- APPLIED to production (kqdcdhpnyuwrxqhbuyfl) 29 Dec 2026, 01:17 MYT, on Ammar's go.
-- Read back after: 1,592 orders moved, 1,590 bills, 2,036 lines, 1,033 deliveries linked; bill statuses, amounts and numbers unchanged.
-- Copy kept at supabase/migrations/117_claims_without_orders.sql.
--
-- Changes data. Apply BEFORE the code that goes
-- with it (that code no longer reads the old kind); today's code reads both.
--
-- No amount, status, payment, invoice number, photo or note on any bill changes.
-- Two of the orders never had a bill (PC-CC001-0025, PC-CC001-0075): they are
-- archived too, and a delivery linked to one keeps its goods and loses the link.
--
-- It stops, changing nothing, if any count is not what it should be.
--
-- Undo: restore the previous code first, then run undo.sql in this folder.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

CREATE SCHEMA IF NOT EXISTS archive;
REVOKE ALL ON SCHEMA archive FROM PUBLIC;

LOCK TABLE "Order", "Invoice", "Receiving" IN SHARE ROW EXCLUSIVE MODE;

-- 1. Copies of everything about to change.
CREATE TABLE archive.claim_orders AS
  SELECT * FROM "Order" WHERE "orderType" IN ('PAY_AND_CLAIM', 'PAYMENT_REQUEST');
CREATE TABLE archive.claim_order_items AS
  SELECT i.* FROM "OrderItem" i JOIN archive.claim_orders o ON o.id = i."orderId";
CREATE TABLE archive.claim_order_invoices AS
  SELECT i.id, i."orderId", i."claimedById" FROM "Invoice" i JOIN archive.claim_orders o ON o.id = i."orderId";
CREATE TABLE archive.claim_order_receivings AS
  SELECT r.id, r."orderId" FROM "Receiving" r JOIN archive.claim_orders o ON o.id = r."orderId";

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM archive.claim_order_invoices GROUP BY "orderId" HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'A request or claim has more than one bill. Nothing changed.';
  END IF;
  IF EXISTS (SELECT 1 FROM "Invoice" i JOIN archive.claim_order_invoices a ON a.id = i.id WHERE i."billRef" IS NOT NULL) THEN
    RAISE EXCEPTION 'A bill already has its own reference. Nothing changed.';
  END IF;
  IF EXISTS (SELECT 1 FROM archive.claim_orders WHERE status IN ('DRAFT', 'PENDING_APPROVAL')) THEN
    RAISE EXCEPTION 'A request or claim still waits for approval. Approve or reject it first. Nothing changed.';
  END IF;
END $$;

-- 2. The items become the bill's lines.
INSERT INTO "InvoiceLine" ("id", "invoiceId", "lineNo", "description", "productId", "productPackageId", "quantity", "unitPrice", "amount", "createdAt")
SELECT i.id, a.id, row_number() OVER (PARTITION BY a.id ORDER BY p.name, i.id),
       p.name || coalesce(' (' || nullif(btrim(i.notes), '') || ')', ''),
       i."productId", i."productPackageId", i.quantity, i."unitPrice", i."totalPrice", o."createdAt"
FROM archive.claim_order_items i
JOIN archive.claim_orders o ON o.id = i."orderId"
JOIN archive.claim_order_invoices a ON a."orderId" = o.id
JOIN "Product" p ON p.id = i."productId";

-- 3. The bill takes the number, the people and what the receipt reader found.
UPDATE "Invoice" i
SET "billRef"     = o."orderNumber",
    "createdById" = coalesce(i."createdById", o."createdById"),
    "claimedById" = coalesce(i."claimedById", o."claimedById"),
    "aiExtracted" = CASE WHEN o.notes LIKE '{"userNotes"%' THEN nullif(o.notes::jsonb -> 'aiExtracted', 'null'::jsonb) END,
    "orderId"     = NULL
FROM archive.claim_order_invoices a
JOIN archive.claim_orders o ON o.id = a."orderId"
WHERE i.id = a.id;

-- 4. Deliveries point at the bill.
UPDATE "Receiving" r
SET "invoiceId" = a.id, "orderId" = NULL
FROM archive.claim_order_receivings ar
LEFT JOIN archive.claim_order_invoices a ON a."orderId" = ar."orderId"
WHERE r.id = ar.id;

-- 5. Nothing points at them now.
DELETE FROM "Order" o USING archive.claim_orders a WHERE o.id = a.id;

DO $$
DECLARE
  v_bills integer; v_lines integer; v_items integer;
BEGIN
  SELECT count(*) INTO v_bills FROM "Invoice" i JOIN archive.claim_order_invoices a ON a.id = i.id
    JOIN archive.claim_orders o ON o.id = a."orderId" AND o."orderNumber" = i."billRef" WHERE i."orderId" IS NULL;
  IF v_bills <> (SELECT count(*) FROM archive.claim_order_invoices) THEN
    RAISE EXCEPTION 'Only % bills were converted. Nothing changed.', v_bills;
  END IF;
  SELECT count(*) INTO v_lines FROM "InvoiceLine" l JOIN archive.claim_order_items i ON i.id = l.id;
  SELECT count(*) INTO v_items FROM archive.claim_order_items i JOIN archive.claim_order_invoices a ON a."orderId" = i."orderId";
  IF v_lines <> v_items THEN
    RAISE EXCEPTION '% of % items became bill lines. Nothing changed.', v_lines, v_items;
  END IF;
  IF EXISTS (SELECT 1 FROM "Order" WHERE "orderType" <> 'PURCHASE_ORDER') THEN
    RAISE EXCEPTION 'An order that is not a purchase order is left. Nothing changed.';
  END IF;
END $$;

COMMIT;
