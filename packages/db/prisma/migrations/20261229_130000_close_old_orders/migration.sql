-- Close old purchase orders that were paid but never marked as received.
--
-- On 28 Dec 2026, 360 orders older than 30 days (345 "awaiting delivery", 15
-- "short delivered") had every bill paid. Nobody recorded the delivery, so they
-- look as if goods are still on the way. The reorder list skips any item with an
-- open order, so those items are never suggested again.
--
-- APPLIED to production (kqdcdhpnyuwrxqhbuyfl) 29 Dec 2026, 01:18 MYT, on Ammar's go.
-- Read back after: 363 orders closed (three more had qualified since 28 Dec), 55 older ones left open.
-- Copy kept at supabase/migrations/118_close_old_orders.sql.
--
-- Changes data. Independent of the code.
--
-- Orders with an unpaid bill stay open: a person has to look at them. No stock,
-- bill or delivery changes; the missing deliveries are not made up.
--
-- Undo:
--   BEGIN;
--   UPDATE "Order" o SET status = a.status, notes = a.notes, "updatedAt" = a."updatedAt"
--     FROM archive.closed_old_orders a WHERE o.id = a.id;
--   DROP TABLE archive.closed_old_orders;
--   COMMIT;

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE SCHEMA IF NOT EXISTS archive;
REVOKE ALL ON SCHEMA archive FROM PUBLIC;

CREATE TABLE archive.closed_old_orders AS
  SELECT o.id, o."orderNumber", o.status, o.notes, o."updatedAt"
  FROM "Order" o
  WHERE o."orderType" = 'PURCHASE_ORDER'
    AND o.status IN ('AWAITING_DELIVERY', 'PARTIALLY_RECEIVED')
    AND o."createdAt" < TIMESTAMP '2026-11-28'
    AND EXISTS (SELECT 1 FROM "Invoice" i WHERE i."orderId" = o.id)
    AND NOT EXISTS (SELECT 1 FROM "Invoice" i WHERE i."orderId" = o.id AND i.status <> 'PAID');

UPDATE "Order" o
SET status = 'COMPLETED',
    notes = concat_ws(' ', nullif(btrim(o.notes), ''),
      CASE a.status WHEN 'PARTIALLY_RECEIVED'
        THEN '[Closed in the Dec 2026 clean-up: paid, delivered short.]'
        ELSE '[Closed in the Dec 2026 clean-up: paid, delivery never recorded.]' END),
    "updatedAt" = now()
FROM archive.closed_old_orders a
WHERE o.id = a.id;

COMMIT;
