-- Undoes migration.sql in this folder. Restore the previous code first.
-- Anything done to these bills since (payments, edits) is kept.

BEGIN;

INSERT INTO "Order" SELECT * FROM archive.claim_orders;
INSERT INTO "OrderItem" SELECT * FROM archive.claim_order_items;

UPDATE "Receiving" r SET "orderId" = a."orderId", "invoiceId" = NULL
FROM archive.claim_order_receivings a WHERE r.id = a.id;

DELETE FROM "InvoiceLine" l USING archive.claim_order_invoices a WHERE l."invoiceId" = a.id;

UPDATE "Invoice" i
SET "orderId" = a."orderId", "claimedById" = a."claimedById", "billRef" = NULL, "createdById" = NULL, "aiExtracted" = NULL
FROM archive.claim_order_invoices a WHERE i.id = a.id;

DROP TABLE archive.claim_order_receivings, archive.claim_order_invoices, archive.claim_order_items, archive.claim_orders;

COMMIT;
